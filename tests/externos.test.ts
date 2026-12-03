/**
 * Oráculo independente: XMLs de terceiros (nfephp-org/sped-da — ver
 * tests/fixtures/externos/README.md), não produzidos pela fábrica desta
 * biblioteca. Para cada arquivo, em retrato e paisagem:
 *
 * - o Code 128 decodificado pelo @zxing/library a partir de um raster de
 *   300 dpi (pdfjs + @napi-rs/canvas) é a chave do `infNFe/@Id`;
 * - todo `<cProd>` e todo `<nDup>` do XML aparecem no texto extraído;
 * - os oráculos geométricos (tests/helpers/geometria.ts) não acusam nada.
 *
 * Os valores esperados são lidos do XML com expressões regulares.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { code128NaPagina } from './helpers/barras-pagina';
import { problemasGeometricos } from './helpers/geometria';
import { textoSimples } from './helpers/raster';

const ARQUIVOS = [
  'sped-da-nfe.xml',
  'sped-da-nfe-rtc-completa.xml',
  'sped-da-nfe-rtc-regime-normal.xml',
] as const;

const todos = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'g'))].map((m) => m[1]!.trim());

for (const arquivo of ARQUIVOS) {
  const xml = readFileSync(resolve('tests/fixtures/externos', arquivo), 'utf8');
  const chave = /<infNFe[^>]*Id="NFe([0-9A-Z]{44})"/.exec(xml)![1]!;
  const codigos = todos(xml, 'cProd');
  const duplicatas = todos(xml, 'nDup');

  for (const layout of ['retrato', 'paisagem'] as const) {
    describe(`${arquivo} — ${layout}`, () => {
      it('código de barras = chave do XML; cProd e nDup impressos; geometria limpa', async () => {
        expect(codigos.length).toBeGreaterThan(0);
        const pdf = await renderDanfe(parseNFe(xml), { layout });
        expect(await code128NaPagina(pdf)).toEqual(new Set([chave]));

        const texto = (await textoSimples(pdf)).join('\n');
        for (const codigo of codigos) expect(texto, `cProd ${codigo}`).toContain(codigo);
        for (const nDup of duplicatas) expect(texto, `nDup ${nDup}`).toContain(nDup);
        expect(texto).not.toContain('…');

        const problemas = await problemasGeometricos(pdf);
        expect(problemas.sobrepostos).toEqual([]);
        expect(problemas.riscados).toEqual([]);
        expect(problemas.cruzamentos).toEqual([]);
      });
    });
  }
}
