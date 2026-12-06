/**
 * Item 10 do plano de melhorias de 2026-12 — codificação de entrada e glifos.
 *
 * Entrada: bytes ISO-8859-1/windows-1252 declarados no `<?xml ...?>` devem ser
 * decodificados pelo que declaram (antes viravam "Ind�stria" sem erro);
 * UTF-8 inválido e codificações desconhecidas lançam `ParseError`.
 *
 * Saída: caractere sem glifo na fonte embutida é impresso com um substituto
 * documentado e avisado uma única vez por `opcoes.onAviso`.
 *
 * Valores esperados são literais escritos aqui (nome do emitente da fixture,
 * bytes de windows-1252 da tabela da Microsoft) ou o `characterSet` que o
 * fontkit lê dos arquivos .ttf de assets/fonts.
 */
import fontkit from '@pdf-lib/fontkit';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseEventoNFe } from '../src/parse/evento';
import { parseNFe } from '../src/parse/nfe';
import { ParseError } from '../src/parse/xml';
import { renderDanfeNfce } from '../src/render/danfe-nfce';
import { renderDanfe } from '../src/render/danfe-retrato';
import { temGlifo, type AvisoRenderizacao } from '../src/render/glifos';
import { textoSimples } from './helpers/raster';

const NOME_EMITENTE = 'Indústria Vale Verde Ltda';
const XML = readFileSync(resolve('tests/fixtures/nfe-cst-00.xml'), 'utf8');
const DECLARACAO = /^<\?xml[^>]*\?>/;

function comDeclaracao(xml: string, encoding: string): string {
  expect(xml).toMatch(DECLARACAO);
  return xml.replace(DECLARACAO, `<?xml version="1.0" encoding="${encoding}"?>`);
}

describe('decodificação dos bytes do XML', () => {
  it('fixture: o emitente tem "ú" (U+00FA)', () => {
    expect(XML).toContain(`<xNome>${NOME_EMITENTE}</xNome>`);
  });

  it('ISO-8859-1 declarado: acentos preservados', () => {
    const bytes = Buffer.from(comDeclaracao(XML, 'ISO-8859-1'), 'latin1');
    expect(bytes.includes(0xfa)).toBe(true); // "ú" em um byte
    expect(parseNFe(bytes).nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
  });

  it('UTF-8 com BOM: mesmo nome', () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(XML, 'utf8')]);
    expect(parseNFe(bytes).nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
  });

  it('UTF-8 sem declaração de encoding (padrão do XML)', () => {
    const bytes = Buffer.from(XML.replace(DECLARACAO, '<?xml version="1.0"?>'), 'utf8');
    expect(parseNFe(bytes).nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
  });

  it('declarado UTF-8 com byte 0xFA isolado: ParseError', () => {
    const bytes = Buffer.from(comDeclaracao(XML, 'UTF-8'), 'latin1');
    expect(() => parseNFe(bytes)).toThrow(ParseError);
    expect(() => parseNFe(bytes)).toThrow(/UTF-8/);
  });

  it('windows-1252: 0x93/0x94 são aspas tipográficas e 0x80 é o euro', () => {
    // Tabela cp1252 (Microsoft): 0x80 = U+20AC, 0x93 = U+201C, 0x94 = U+201D.
    const texto = comDeclaracao(XML, 'windows-1252').replace(
      /<natOp>[^<]*<\/natOp>/,
      '<natOp>VENDA \u0093PROMO\u0094 \u0080 10</natOp>',
    );
    expect(texto).toContain('<natOp>VENDA \u0093PROMO');
    const bytes = Buffer.from(texto, 'latin1');
    const proc = parseNFe(bytes);
    expect(proc.nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
    expect(proc.nfe.ide.natOp).toBe('VENDA “PROMO” € 10');
  });

  it('"ISO-8859-1" de ERP com bytes 0x80–0x9F: lidos como windows-1252 (Encoding Standard)', () => {
    // WHATWG Encoding Standard, tabela de rótulos: "iso-8859-1" → windows-1252.
    // 0x96 = U+2013 (en dash), 0x93/0x94 = U+201C/U+201D.
    const texto = comDeclaracao(XML, 'ISO-8859-1').replace(
      /<natOp>[^<]*<\/natOp>/,
      '<natOp>VENDA \u0096 \u0093PROMO\u0094</natOp>',
    );
    expect(texto).toContain('<natOp>VENDA \u0096');
    const proc = parseNFe(Buffer.from(texto, 'latin1'));
    expect(proc.nfe.ide.natOp).toBe('VENDA – “PROMO”');
    expect(proc.nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
  });

  it('codificação não suportada: ParseError com o nome declarado', () => {
    const bytes = Buffer.from(comDeclaracao(XML, 'Shift_JIS'), 'latin1');
    expect(() => parseNFe(bytes)).toThrow(ParseError);
    expect(() => parseNFe(bytes)).toThrow(/Shift_JIS/);
  });

  it('BOM UTF-16: ParseError', () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(XML, 'utf16le')]);
    expect(() => parseNFe(bytes)).toThrow(ParseError);
    expect(() => parseNFe(bytes)).toThrow(/UTF-16/);
  });

  it('parseEventoNFe também aceita bytes ISO-8859-1', () => {
    const xml = readFileSync(resolve('tests/fixtures/evento-cancelamento.xml'), 'utf8');
    const bytes = Buffer.from(comDeclaracao(xml, 'ISO-8859-1'), 'latin1');
    const det = parseEventoNFe(bytes).evento.infEvento.detEvento;
    expect('xJust' in det && det.xJust).toBe('Erro na emissão: valores divergentes do pedido.');
  });

  it('string continua aceita sem alteração', () => {
    expect(parseNFe(XML).nfe.emit.xNome).toBe('Indústria Vale Verde Ltda');
  });
});

describe('CLI com arquivo ISO-8859-1', () => {
  mkdirSync('.tmp', { recursive: true });
  const temporario = mkdtempSync(resolve('.tmp/danfe-latin1-'));
  afterAll(() => rmSync(temporario, { recursive: true, force: true }));

  it('--json traz o emitente correto e sai com 0', () => {
    const entrada = join(temporario, 'latin1.xml');
    writeFileSync(entrada, Buffer.from(comDeclaracao(XML, 'ISO-8859-1'), 'latin1'));
    const resultado = spawnSync(
      process.execPath,
      [resolve('dist/cli.js'), entrada, '--json', '-o', join(temporario, 'saida.pdf')],
      { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024 },
    );
    expect(resultado.stderr).not.toContain('�');
    expect(resultado.status).toBe(0);
    const json = JSON.parse(resultado.stdout) as { arquivos: { emitente: string }[] };
    expect(json.arquivos[0]!.emitente).toBe('Indústria Vale Verde Ltda');
  });
});

describe('glifos fora da fonte embutida', () => {
  it('a tabela de cobertura é o cmap das duas fontes (lido pelo fontkit)', () => {
    for (const arquivo of ['DANFESans-Regular.ttf', 'DANFESans-Bold.ttf']) {
      const fonte = fontkit.create(readFileSync(resolve('assets/fonts', arquivo)));
      const cmap = new Set(fonte.characterSet);
      for (let codigo = 0; codigo <= 0x2fff; codigo++) {
        if (codigo >= 0xd800 && codigo <= 0xdfff) continue;
        const caractere = String.fromCodePoint(codigo);
        expect(temGlifo(caractere), `${arquivo} U+${codigo.toString(16)}`).toBe(cmap.has(codigo));
      }
    }
  });

  function comXProd(xProd: string): string {
    const xml = XML.replace(/<xProd>[^<]*<\/xProd>/, `<xProd>${xProd}</xProd>`);
    expect(xml).toContain(`<xProd>${xProd}</xProd>`);
    return xml;
  }

  for (const layout of ['retrato', 'paisagem'] as const) {
    it(`${layout}: "≥" avisado uma vez e impresso como ">="`, async () => {
      const avisos: AvisoRenderizacao[] = [];
      const pdf = await renderDanfe(parseNFe(comXProd('Ração ≥ 5kg')), {
        layout,
        onAviso: (aviso) => avisos.push(aviso),
      });
      expect(avisos).toHaveLength(1);
      expect(avisos[0]!.caractere).toBe('≥');
      expect(avisos[0]!.codigo).toBe('GLIFO_SUBSTITUIDO');
      expect(avisos[0]!.substituto).toBe('>=');
      const texto = (await textoSimples(pdf)).join('\n');
      expect(texto).toContain('Ração >= 5kg');
    });
  }

  it('texto misto: cada caractere sem glifo avisado uma vez, na ordem', async () => {
    // Hand-derivation from the cmap above: "ç", "ã", "€" and "—" (U+2014) have
    // glyphs; "≥", "“", "”", "✓", "中" and "文" do not.
    const xProd = 'Ração ≥ 5kg € “aspas” — travessão ✓ 中文 ≥';
    const avisos: string[] = [];
    const pdf = await renderDanfe(parseNFe(comXProd(xProd)), {
      onAviso: (aviso) => avisos.push(aviso.caractere),
    });
    expect(avisos).toEqual(['≥', '“', '”', '✓', '中', '文']);
    const texto = (await textoSimples(pdf)).join('\n');
    expect(texto).toContain('€ "aspas" — travessão v ??');
  });

  it('sem onAviso a renderização segue normalmente', async () => {
    const pdf = await renderDanfe(parseNFe(comXProd('Ração ≥ 5kg')));
    expect((await textoSimples(pdf)).join('\n')).toContain('Ração >= 5kg');
  });

  it('NFC-e: "≥" avisado uma vez', async () => {
    const nfce = readFileSync(resolve('tests/fixtures/nfce-anonima.xml'), 'utf8').replace(
      /<xProd>([^<]*)<\/xProd>/,
      '<xProd>$1 ≥ 5kg</xProd>',
    );
    expect(nfce).toContain(' ≥ 5kg</xProd>');
    const avisos: string[] = [];
    await renderDanfeNfce(parseNFe(nfce), { onAviso: (aviso) => avisos.push(aviso.caractere) });
    expect(avisos).toEqual(['≥']);
  });
});
