/**
 * Folhas adicionais do DANFE (MOC 7.0 Anexo II §3.5): cada folha adicional
 * repete o cabeçalho e usa a área restante "exclusivamente" para os demais
 * itens e as demais informações complementares.
 *
 * Contagem de folhas derivada à mão (retrato, todos os itens dos fixtures
 * têm uma linha de conteúdo e no máximo uma linha de FCP → 0,5 cm cada):
 *
 *   primeira folha: quadro 6,77 − cabeçalho 0,55 = 6,22 cm → 12 itens
 *   folha adicional: quadro de 8,58 a 25,91 cm = 17,33 − 0,55 = 16,78 cm
 *                    → 33 itens (33 × 0,5 = 16,5 ≤ 16,78 < 17,0)
 *
 *    20 itens = 12 + 8                 → 2 folhas
 *    60 itens = 12 + 33 + 15           → 3 folhas
 *    95 itens = 12 + 33 + 33 + 17      → 4 folhas
 *   120 itens = 12 + 33 + 33 + 33 + 9  → 5 folhas
 *
 * Os códigos esperados em cada folha vêm do XML (expressão regular).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { problemasGeometricos } from './helpers/geometria';
import { textoSimples } from './helpers/raster';

const ler = (arquivo: string) => readFileSync(resolve('tests/fixtures', arquivo), 'utf8');
const codigos = (xml: string) => [...xml.matchAll(/<cProd>([^<]+)<\/cProd>/g)].map((m) => m[1]!);
const semEspacos = (texto: string) => texto.replace(/\s+/g, '');

/** Itens por folha conforme a derivação do cabeçalho deste arquivo. */
function distribuicao(total: number): number[] {
  const folhas = [Math.min(12, total)];
  for (let restante = total - 12; restante > 0; restante -= 33) {
    folhas.push(Math.min(33, restante));
  }
  return folhas;
}

const CASOS = [
  ['nfe-muitos-itens-20.xml', 20, [12, 8]],
  ['nfe-muitos-itens-60.xml', 60, [12, 33, 15]],
  ['nfe-muitos-itens-95.xml', 95, [12, 33, 33, 17]],
  ['nfe-muitos-itens-120.xml', 120, [12, 33, 33, 33, 9]],
] as const;

/** Quadros que não podem aparecer numa folha adicional (MOC §3.5). */
const SO_NA_PRIMEIRA = [
  'DESTINATÁRIO/REMETENTE',
  'FATURA/DUPLICATAS',
  'CÁLCULODOIMPOSTO',
  'TRANSPORTADOR/VOLUMESTRANSPORTADOS',
  'CÁLCULODOISSQN',
];

describe('folhas adicionais — retrato (contagem derivada à mão)', () => {
  it('a derivação do cabeçalho confere com a tabela de casos', () => {
    for (const [, total, esperado] of CASOS) expect(distribuicao(total)).toEqual(esperado);
  });

  for (const [arquivo, total, porFolha] of CASOS) {
    it(`${arquivo}: ${porFolha.length} folhas com ${porFolha.join(' + ')} itens`, async () => {
      const xml = ler(arquivo);
      const lista = codigos(xml);
      expect(lista).toHaveLength(total);
      const pdf = await renderDanfe(parseNFe(xml));
      const paginas = await textoSimples(pdf);
      expect(paginas).toHaveLength(porFolha.length);

      let inicio = 0;
      paginas.forEach((pagina, indice) => {
        const esperados = lista.slice(inicio, inicio + porFolha[indice]!);
        for (const codigo of esperados)
          expect(pagina, `${codigo} na folha ${indice + 1}`).toContain(codigo);
        for (const codigo of lista.filter((c) => !esperados.includes(c))) {
          expect(pagina, `${codigo} fora da folha ${indice + 1}`).not.toContain(codigo);
        }
        inicio += porFolha[indice]!;
        const compacto = semEspacos(pagina);
        const folha = `${String(indice + 1).padStart(2, '0')}/${String(paginas.length).padStart(2, '0')}`;
        expect(compacto).toContain(`FOLHA${folha}`);
        if (indice > 0) {
          expect(compacto).toContain(`CONTINUAÇÃO—FOLHA${folha}`);
          for (const quadro of SO_NA_PRIMEIRA) expect(compacto, quadro).not.toContain(quadro);
        }
      });

      const problemas = await problemasGeometricos(pdf);
      expect(problemas.sobrepostos).toEqual([]);
      expect(problemas.riscados).toEqual([]);
      expect(problemas.cruzamentos).toEqual([]);
    });
  }
});

describe('folhas adicionais — paisagem', () => {
  for (const arquivo of ['nfe-muitos-itens-20.xml', 'nfe-muitos-itens-60.xml']) {
    it(`${arquivo}: cada item uma única vez, em ordem; folhas adicionais só com itens`, async () => {
      const xml = ler(arquivo);
      const lista = codigos(xml);
      const pdf = await renderDanfe(parseNFe(xml), { layout: 'paisagem' });
      const paginas = await textoSimples(pdf);
      expect(paginas.length).toBeGreaterThan(1);

      const vistos = paginas.flatMap((pagina) =>
        lista
          .filter((codigo) => pagina.includes(codigo))
          .sort((a, b) => pagina.indexOf(a) - pagina.indexOf(b)),
      );
      expect(vistos).toEqual(lista);

      paginas.forEach((pagina, indice) => {
        const compacto = semEspacos(pagina);
        const folha = `${String(indice + 1).padStart(2, '0')}/${String(paginas.length).padStart(2, '0')}`;
        expect(compacto).toContain(`FOLHA${folha}`);
        if (indice > 0) {
          expect(compacto).toContain(`CONTINUAÇÃO—FOLHA${folha}`);
          for (const quadro of SO_NA_PRIMEIRA) expect(compacto, quadro).not.toContain(quadro);
        }
      });

      const problemas = await problemasGeometricos(pdf);
      expect(problemas.sobrepostos).toEqual([]);
      expect(problemas.riscados).toEqual([]);
      expect(problemas.cruzamentos).toEqual([]);
    });
  }
});
