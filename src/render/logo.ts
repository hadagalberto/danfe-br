import type { PDFDocument, PDFImage } from 'pdf-lib';

export const LIMITE_LOGO_BYTES = 16 * 1024 * 1024;
const LIMITE_LADO = 4096;

export async function embuteLogotipo(pdf: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  try {
    if (bytes.length > LIMITE_LOGO_BYTES) throw new Error('arquivo acima de 16 MiB');
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await pdf.embedJpg(bytes);
    // PNG (W3C PNG §11.2.2): largura e altura são os dois uint32 big-endian
    // no IHDR. Valide antes de o pdf-lib reservar buffers para os pixels.
    const cabecalho = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const largura = cabecalho.getUint32(16);
    const altura = cabecalho.getUint32(20);
    if (largura === 0 || altura === 0 || largura > LIMITE_LADO || altura > LIMITE_LADO) {
      throw new Error('dimensões PNG devem estar entre 1 e 4096 pixels por lado');
    }
    return await pdf.embedPng(bytes);
  } catch (erro) {
    throw new Error(`Logotipo inválido: ${erro instanceof Error ? erro.message : String(erro)}`, {
      cause: erro,
    });
  }
}
