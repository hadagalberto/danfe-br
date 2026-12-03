/**
 * Cabeçalho e canhoto conforme o MOC 7.0 Anexo II:
 *
 * - §3.1.1 / quadro "RECEBEMOS DE...": as reticências dão lugar à razão
 *   social do emitente;
 * - §3.7.4 e modelo do §3.9: "0 - ENTRADA" / "1 - SAÍDA" com o dígito de
 *   `tpNF` numa caixa à direita;
 * - §3.8.1 / modelo do §3.9: chave de acesso em uma única linha, dentro do
 *   quadro (código de barras laser: X 12,79 cm, largura 8,00 cm; chave:
 *   Y 4,02 cm, altura 0,85 cm — literais da tabela do §3.8.1).
 *
 * Posições vêm do pdfjs; valores esperados, do XML do fixture.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { abrePdf, textoSimples } from './helpers/raster';

const PT_POR_CM = 72 / 2.54;
const ALTURA_A4_CM = 29.7;
const XML = readFileSync(resolve('tests/fixtures/nfe-cst-00.xml'), 'utf8');
const X_NOME_EMITENTE = /<emit>[\s\S]*?<xNome>([^<]+)<\/xNome>/.exec(XML)![1]!;
const CHAVE = /<infNFe[^>]*Id="NFe(\d{44})"/.exec(XML)![1]!;
const CHAVE_MASCARADA = CHAVE.replace(/(\d{4})(?=\d)/g, '$1 ');

interface Item {
  str: string;
  x: number;
  y: number;
  largura: number;
}

async function itensPagina(pdf: Uint8Array): Promise<Item[]> {
  const pagina = await (await abrePdf(pdf)).getPage(1);
  const conteudo = await pagina.getTextContent();
  return conteudo.items.flatMap((item) =>
    'str' in item && item.str.length > 0
      ? [{ str: item.str, x: item.transform[4], y: item.transform[5], largura: item.width }]
      : [],
  );
}

const semEspacos = (texto: string) => texto.replace(/\s+/g, '');

describe('canhoto — "RECEBEMOS DE..." com a razão social (MOC §3.1.1)', () => {
  it('fixture: emitente lido do XML', () => {
    expect(X_NOME_EMITENTE).toBe('Indústria Vale Verde Ltda');
  });

  for (const layout of ['retrato', 'paisagem'] as const) {
    it(`${layout}: o nome ocupa o lugar das reticências`, async () => {
      const texto = semEspacos(
        (await textoSimples(await renderDanfe(parseNFe(XML), { layout })))[0]!,
      );
      expect(texto).toContain(
        semEspacos(
          `RECEBEMOS DE ${X_NOME_EMITENTE} OS PRODUTOS/SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`,
        ),
      );
      expect(texto).not.toContain('RECEBEMOSDE...');
    });
  }
});

describe('tipo de operação — descrições e dígito de tpNF (MOC §3.7.4)', () => {
  for (const layout of ['retrato', 'paisagem'] as const) {
    for (const tpNF of [0, 1]) {
      it(`${layout}, tpNF ${tpNF}: dígito à direita, entre ENTRADA e SAÍDA`, async () => {
        const xml = XML.replace(/<tpNF>\d<\/tpNF>/, `<tpNF>${tpNF}</tpNF>`);
        expect(xml).toContain(`<tpNF>${tpNF}</tpNF>`);
        const itens = await itensPagina(await renderDanfe(parseNFe(xml), { layout }));
        const entrada = itens.find((item) => item.str === '0 - ENTRADA');
        const saida = itens.find((item) => item.str === '1 - SAÍDA');
        expect(entrada).toBeDefined();
        expect(saida).toBeDefined();
        const digito = itens.filter(
          (item) =>
            item.str === String(tpNF) &&
            item.x > entrada!.x + entrada!.largura &&
            item.y <= entrada!.y + 1 &&
            item.y >= saida!.y - 1,
        );
        expect(digito).toHaveLength(1);
        // Nenhum "X" marcando a opção (formato antigo da biblioteca).
        expect(itens.some((item) => /^[X-] [01]-/.test(item.str))).toBe(false);
      });
    }
  }
});

describe('chave de acesso em uma linha, dentro do quadro (MOC §3.8.1)', () => {
  it('retrato: a chave mascarada é um único item entre X 12,79 e 20,79 cm, Y 4,02–4,87 cm', async () => {
    const itens = await itensPagina(await renderDanfe(parseNFe(XML)));
    const chave = itens.filter((item) => item.str === CHAVE_MASCARADA);
    expect(chave).toHaveLength(1);
    const { x, y, largura } = chave[0]!;
    expect(x / PT_POR_CM).toBeGreaterThanOrEqual(12.79);
    expect((x + largura) / PT_POR_CM).toBeLessThanOrEqual(12.79 + 8.0);
    const linhaDeBaseCm = ALTURA_A4_CM - y / PT_POR_CM;
    expect(linhaDeBaseCm).toBeGreaterThan(4.02);
    expect(linhaDeBaseCm).toBeLessThan(4.02 + 0.85);
  });

  it('paisagem: a chave mascarada é um único item', async () => {
    const itens = await itensPagina(await renderDanfe(parseNFe(XML), { layout: 'paisagem' }));
    expect(itens.filter((item) => item.str === CHAVE_MASCARADA)).toHaveLength(1);
  });
});
