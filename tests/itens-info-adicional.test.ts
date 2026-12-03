/**
 * Informações adicionais do produto (MOC 7.0 Anexo II §3.1.7): `infAdProd`
 * e os campos de FCP são impressos abaixo do item, por inteiro, sem cruzar
 * as linhas das colunas e sem colidir com o item seguinte.
 *
 * Valores esperados: o texto literal injetado no XML e o próprio XML do
 * fixture; a geometria vem do pdfjs (tests/helpers/geometria.ts).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { problemasGeometricos } from './helpers/geometria';
import { textoSimples } from './helpers/raster';

const ler = (arquivo: string) => readFileSync(resolve('tests/fixtures', arquivo), 'utf8');

/**
 * 500 caracteres (o máximo do schema para infAdProd): "LOTE-001 " … até
 * completar, com um marcador no fim para provar que nada foi cortado.
 */
const INF_AD_PROD = (() => {
  const palavras: string[] = [];
  for (let i = 1; palavras.join(' ').length < 480; i++) {
    palavras.push(`LOTE-${String(i).padStart(3, '0')}`);
  }
  const base = palavras.join(' ');
  return `${base} ${'Z'.repeat(500 - base.length - 7)} FIM42`;
})();

function comInfAdProd(xml: string): string {
  // infAdProd é o último filho de <det> (leiaute 4.00, grupo V01).
  return xml.replace('</det>', `<infAdProd>${INF_AD_PROD}</infAdProd></det>`);
}

const semEspacos = (texto: string) => texto.replace(/\s+/g, '');

for (const layout of ['retrato', 'paisagem'] as const) {
  describe(`infAdProd/FCP abaixo do item — ${layout}`, () => {
    it('500 caracteres de infAdProd aparecem inteiros, sem colisões', async () => {
      expect(INF_AD_PROD).toHaveLength(500);
      const xml = comInfAdProd(ler('nfe-cst-00.xml'));
      const pdf = await renderDanfe(parseNFe(xml), { layout });
      const texto = (await textoSimples(pdf)).join('\n');
      expect(semEspacos(texto)).toContain(semEspacos(INF_AD_PROD));
      expect(texto).not.toContain('…');
      const problemas = await problemasGeometricos(pdf);
      expect(problemas.sobrepostos).toEqual([]);
      expect(problemas.riscados).toEqual([]);
      expect(problemas.cruzamentos).toEqual([]);
    });

    it('nfe-cst-10.xml: FCP e FCP ST do item completos', async () => {
      const xml = ler('nfe-cst-10.xml');
      // Literais do fixture (lidos do XML): vFCP 20.00 e vFCPST presentes.
      expect(xml).toContain('<vFCP>20.00</vFCP>');
      const vFcpSt = /<vFCPST>([\d.]+)<\/vFCPST>/.exec(xml)?.[1];
      expect(vFcpSt).toBeDefined();
      const pdf = await renderDanfe(parseNFe(xml), { layout });
      const texto = (await textoSimples(pdf)).join('\n');
      expect(texto).toContain('valor 20,00');
      expect(texto).toContain(`valor ${vFcpSt!.replace('.', ',')}`);
      expect(texto).not.toContain('…');
    });

    for (const arquivo of ['nfe-cst-00.xml', 'nfe-transporte.xml', 'nfe-muitos-itens-20.xml']) {
      it(`${arquivo}: nenhuma informação do item cruza linha vertical`, async () => {
        const pdf = await renderDanfe(parseNFe(ler(arquivo)), { layout });
        expect((await problemasGeometricos(pdf)).cruzamentos).toEqual([]);
      });
    }
  });
}
