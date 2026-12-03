/**
 * Autoteste dos oráculos geométricos de `tests/helpers/geometria.ts`.
 *
 * Os PDFs abaixo são montados à mão, com coordenadas literais, para que cada
 * verificação tenha um caso positivo e um negativo conhecidos de antemão.
 * Calibração contra o renderizador ainda sem correções (registrada em
 * docs/IMPROVEMENTS-2026-12.md): retrato `nfe-cst-00.xml` → 0 sobreposições,
 * 0 riscados, 1 cruzamento vertical ("FCP: alíq 2,00% valor 20,00");
 * `nfe-transporte.xml` → 1 cruzamento; `nfe-muitos-itens-20.xml` → 3
 * cruzamentos e o par ("P441031855268", "CONTINUAÇÃO — FOLHA 02/02");
 * paisagem `nfe-cst-00.xml` → 26 textos riscados e 4 pares sobrepostos.
 */
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  textoCruzaLinhaVertical,
  textoRiscadoPorLinha,
  textosSobrepostos,
} from './helpers/geometria';
import { incorporaFontes } from '../src/render/font';

async function pdfDeTeste(desenha: (pagina: PDFPage, fonte: PDFFont) => void): Promise<Uint8Array> {
  const documento = await PDFDocument.create();
  // Fonte embutida (evita o aviso do pdf.js sobre fontes padrão não incorporadas).
  const fonte = (await incorporaFontes(documento)).regular;
  const pagina = documento.addPage([300, 200]);
  desenha(pagina, fonte);
  return documento.save();
}

describe('oráculos geométricos (pdfjs-dist)', () => {
  it('detecta dois textos sobrepostos e ignora textos lado a lado', async () => {
    const sobreposto = await pdfDeTeste((pagina, fonte) => {
      pagina.drawText('PRIMEIRO TEXTO', { x: 20, y: 100, size: 10, font: fonte });
      pagina.drawText('SEGUNDO', { x: 40, y: 103, size: 10, font: fonte });
    });
    const achados = await textosSobrepostos(sobreposto);
    expect(achados).toHaveLength(1);
    expect(achados[0]!.textos).toEqual(['PRIMEIRO TEXTO', 'SEGUNDO']);

    const separado = await pdfDeTeste((pagina, fonte) => {
      pagina.drawText('PRIMEIRO TEXTO', { x: 20, y: 100, size: 10, font: fonte });
      // 10 pt abaixo: as faixas [100, 110] e [88, 98] não se tocam.
      pagina.drawText('SEGUNDO', { x: 40, y: 88, size: 10, font: fonte });
    });
    expect(await textosSobrepostos(separado)).toEqual([]);
  });

  it('usa o retângulo girado dos títulos verticais', async () => {
    const pdf = await pdfDeTeste((pagina, fonte) => {
      // Texto a 90° ocupa x ∈ [x − tamanho, x] e sobe a partir de y.
      pagina.drawText('TITULO VERTICAL A', {
        x: 50,
        y: 20,
        size: 5,
        font: fonte,
        rotate: degrees(90),
      });
      pagina.drawText('TITULO VERTICAL B', {
        x: 50,
        y: 40,
        size: 5,
        font: fonte,
        rotate: degrees(90),
      });
      pagina.drawText('TITULO VERTICAL C', {
        x: 80,
        y: 20,
        size: 5,
        font: fonte,
        rotate: degrees(90),
      });
    });
    const achados = await textosSobrepostos(pdf);
    expect(achados.map((a) => a.textos)).toEqual([['TITULO VERTICAL A', 'TITULO VERTICAL B']]);
  });

  it('ignora a marca d’água inclinada', async () => {
    const pdf = await pdfDeTeste((pagina, fonte) => {
      pagina.drawText('CAMPO', { x: 60, y: 100, size: 10, font: fonte });
      pagina.drawText('MARCA DAGUA', { x: 40, y: 90, size: 30, font: fonte, rotate: degrees(35) });
    });
    expect(await textosSobrepostos(pdf)).toEqual([]);
  });

  it('detecta linha horizontal (borda de retângulo) passando pelo corpo dos glifos', async () => {
    const riscado = await pdfDeTeste((pagina, fonte) => {
      // Borda superior do retângulo em y = 104: entre 100,3 e 107,5.
      pagina.drawRectangle({
        x: 10,
        y: 80,
        width: 200,
        height: 24,
        borderColor: rgb(0, 0, 0),
        borderWidth: 0.5,
      });
      pagina.drawText('VALOR RISCADO', { x: 20, y: 100, size: 10, font: fonte });
    });
    const achados = await textoRiscadoPorLinha(riscado);
    expect(achados.map((a) => a.textos[0])).toEqual(['VALOR RISCADO']);

    const dentro = await pdfDeTeste((pagina, fonte) => {
      // Base 2 pt acima da borda inferior e topo 12 pt abaixo da superior.
      pagina.drawRectangle({
        x: 10,
        y: 98,
        width: 200,
        height: 24,
        borderColor: rgb(0, 0, 0),
        borderWidth: 0.5,
      });
      pagina.drawText('VALOR DENTRO', { x: 20, y: 100, size: 10, font: fonte });
    });
    expect(await textoRiscadoPorLinha(dentro)).toEqual([]);
  });

  it('não confunde barras preenchidas (Code 128) com linhas', async () => {
    const pdf = await pdfDeTeste((pagina, fonte) => {
      pagina.drawRectangle({ x: 30, y: 90, width: 0.2, height: 30, color: rgb(0, 0, 0) });
      pagina.drawText('TEXTO', { x: 20, y: 100, size: 10, font: fonte });
    });
    expect(await textoCruzaLinhaVertical(pdf)).toEqual([]);
  });

  it('detecta linha vertical atravessando um texto', async () => {
    const pdf = await pdfDeTeste((pagina, fonte) => {
      pagina.drawText('TEXTO LONGO CRUZADO', { x: 20, y: 100, size: 10, font: fonte });
      pagina.drawLine({ start: { x: 60, y: 80 }, end: { x: 60, y: 130 }, thickness: 0.35 });
      // Linha no limite esquerdo (menos de 1,5 pt para dentro): não conta.
      pagina.drawText('ENCOSTADO', { x: 151, y: 60, size: 10, font: fonte });
      pagina.drawLine({ start: { x: 152, y: 50 }, end: { x: 152, y: 80 }, thickness: 0.35 });
    });
    const achados = await textoCruzaLinhaVertical(pdf);
    expect(achados.map((a) => a.textos[0])).toEqual(['TEXTO LONGO CRUZADO']);
  });
});
