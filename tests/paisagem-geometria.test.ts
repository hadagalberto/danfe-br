/**
 * Modelo paisagem (MOC 7.0 Anexo II §3.8.2 e Anexo III.04): nenhum texto
 * sobreposto a outro, riscado por linha horizontal ou cruzado por linha
 * vertical, e nenhum texto truncado com reticências.
 *
 * Oráculos independentes do renderizador: a geometria vem do `pdfjs-dist`
 * (tests/helpers/geometria.ts) e as medidas de caixa são literais copiados
 * da tabela do §3.8.2 (cm: altura, largura, posição X, posição Y).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import {
  CALCULO_IMPOSTO_PAISAGEM,
  DESTINATARIO_PAISAGEM,
  FATURA_PAISAGEM,
  TITULOS_PAISAGEM,
} from '../src/render/layout-paisagem';
import { problemasGeometricos } from './helpers/geometria';
import { textoSimples } from './helpers/raster';

const FIXTURES = [
  'nfe-cst-00.xml',
  'nfe-transporte.xml',
  'nfe-duplicatas.xml',
  'nfe-muitos-itens-20.xml',
] as const;

describe('MOC §3.8.2 — medidas tabeladas do modelo paisagem', () => {
  // Literais da tabela do §3.8.2 (Altura, Largura, Posição X, Posição Y).
  it.each([
    ['título FATURA/DUPLICATAS', TITULOS_PAISAGEM.fatura, [0.64, 0.51, 2.41, 6.77]],
    ['FATURA (Y02)', FATURA_PAISAGEM.conteudo, [0.64, 26.54, 2.92, 6.77]],
    ['título CÁLCULO DO IMPOSTO', TITULOS_PAISAGEM.calculoImposto, [1.28, 0.51, 2.41, 7.41]],
    ['BASE DE CÁLCULO DO ICMS (W03)', CALCULO_IMPOSTO_PAISAGEM.baseIcms, [0.64, 5.33, 2.92, 7.41]],
    ['BAIRRO/DISTRITO (E09)', DESTINATARIO_PAISAGEM.bairro, [0.64, 5.84, 15.37, 5.49]],
  ] as const)('%s', (_nome, caixa, [altura, largura, x, y]) => {
    expect([caixa.altura, caixa.largura, caixa.x, caixa.y]).toEqual([altura, largura, x, y]);
  });
});

describe('DANFE paisagem — geometria do texto', () => {
  for (const arquivo of FIXTURES) {
    it(`${arquivo}: sem sobreposição, sem texto riscado ou cruzado, sem "…"`, async () => {
      const xml = readFileSync(resolve('tests/fixtures', arquivo), 'utf8');
      const pdf = await renderDanfe(parseNFe(xml), { layout: 'paisagem' });
      const problemas = await problemasGeometricos(pdf);
      expect(problemas.sobrepostos).toEqual([]);
      expect(problemas.riscados).toEqual([]);
      expect(problemas.cruzamentos).toEqual([]);
      for (const pagina of await textoSimples(pdf)) expect(pagina).not.toContain('…');
    });
  }

  it('títulos verticais completos (MOC: "Linha: Invisível", texto integral)', async () => {
    const xml = readFileSync(resolve('tests/fixtures/nfe-transporte.xml'), 'utf8');
    const texto = (
      await textoSimples(await renderDanfe(parseNFe(xml), { layout: 'paisagem' }))
    )[0]!.replace(/\s+/g, '');
    for (const titulo of [
      'DESTINATÁRIO/REMETENTE',
      'FATURA/DUPLICATAS',
      'CÁLCULODOIMPOSTO',
      'TRANSPORTADOR/VOLUMESTRANSPORTADOS',
      'DADOSDOSPRODUTOS/SERVIÇOS',
      'CÁLCULODOISSQN',
      'DADOSADICIONAIS',
    ]) {
      expect(texto, titulo).toContain(titulo);
    }
  });
});
