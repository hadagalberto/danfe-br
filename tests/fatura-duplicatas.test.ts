/**
 * Quadro Fatura/Duplicatas (MOC 7.0 Anexo II §3.1.6 e §3.3.2): todas as
 * duplicatas devem ser impressas por inteiro — nunca truncadas com "…".
 *
 * Valores esperados: literais deste arquivo e o XML do fixture (lido com
 * expressão regular), nunca a saída do renderizador.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { textoSimples } from './helpers/raster';
import { problemasGeometricos } from './helpers/geometria';

const XML_DUPLICATAS = readFileSync(resolve('tests/fixtures/nfe-duplicatas.xml'), 'utf8');

/** 12 duplicatas: nDup, dVenc (XML), vDup (XML) e as formas pt-BR esperadas. */
const DOZE = [
  ['001', '2027-01-15', '1234.56', '15/01/2027', '1.234,56'],
  ['002', '2027-02-15', '987.65', '15/02/2027', '987,65'],
  ['003', '2027-03-15', '10500.00', '15/03/2027', '10.500,00'],
  ['004', '2027-04-15', '0.99', '15/04/2027', '0,99'],
  ['005', '2027-05-15', '2222.22', '15/05/2027', '2.222,22'],
  ['006', '2027-06-15', '3333.33', '15/06/2027', '3.333,33'],
  ['007', '2027-07-15', '4444.44', '15/07/2027', '4.444,44'],
  ['008', '2027-08-15', '5555.55', '15/08/2027', '5.555,55'],
  ['009', '2027-09-15', '6666.66', '15/09/2027', '6.666,66'],
  ['010', '2027-10-15', '7777.77', '15/10/2027', '7.777,77'],
  ['011', '2027-11-15', '8888.88', '15/11/2027', '8.888,88'],
  ['012', '2027-12-15', '123456.78', '15/12/2027', '123.456,78'],
] as const;

function xmlComDozeDuplicatas(): string {
  const dups = DOZE.map(
    ([nDup, dVenc, vDup]) =>
      `<dup><nDup>${nDup}</nDup><dVenc>${dVenc}</dVenc><vDup>${vDup}</vDup></dup>`,
  ).join('');
  return XML_DUPLICATAS.replace(/<dup>[\s\S]*<\/dup>/, dups);
}

async function textoDoDocumento(xml: string, layout: 'retrato' | 'paisagem') {
  const pdf = await renderDanfe(parseNFe(xml), { layout });
  return { pdf, texto: (await textoSimples(pdf)).join('\n') };
}

for (const layout of ['retrato', 'paisagem'] as const) {
  describe(`Fatura/Duplicatas — ${layout}`, () => {
    it('imprime as 12 duplicatas por inteiro, sem reticências', async () => {
      const xml = xmlComDozeDuplicatas();
      expect(xml.match(/<dup>/g)).toHaveLength(12);
      const { pdf, texto } = await textoDoDocumento(xml, layout);
      for (const [nDup, , , data, valor] of DOZE) {
        expect(texto, `nDup ${nDup}`).toContain(nDup);
        expect(texto, `vencimento de ${nDup}`).toContain(data);
        expect(texto, `valor de ${nDup}`).toContain(valor);
      }
      expect(texto).not.toContain('…');
      // O quadro e a continuação não podem colidir com outros textos/linhas.
      const problemas = await problemasGeometricos(pdf);
      expect(problemas.sobrepostos).toEqual([]);
      expect(problemas.cruzamentos).toEqual([]);
    });

    it('nfe-duplicatas.xml: a terceira duplicata aparece completa', async () => {
      const terceira = [...XML_DUPLICATAS.matchAll(/<dup>([\s\S]*?)<\/dup>/g)][2]![1]!;
      const nDup = /<nDup>(.*?)<\/nDup>/.exec(terceira)![1]!;
      const dVenc = /<dVenc>(.*?)<\/dVenc>/.exec(terceira)![1]!;
      const vDup = /<vDup>(.*?)<\/vDup>/.exec(terceira)![1]!;
      // Literais esperados para o fixture: 003, 2027-02-20, 1666.66.
      expect([nDup, dVenc, vDup]).toEqual(['003', '2027-02-20', '1666.66']);
      const { texto } = await textoDoDocumento(XML_DUPLICATAS, layout);
      expect(texto).toContain('003');
      expect(texto).toContain('20/02/2027');
      expect(texto).toContain('1.666,66');
      expect(texto).not.toContain('…');
    });
  });
}
