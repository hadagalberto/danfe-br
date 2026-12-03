/**
 * Decodificação de todos os Code 128 de uma página de PDF, de forma
 * independente do renderizador: o PDF é rasterizado pelo `pdfjs-dist` com
 * `@napi-rs/canvas` e lido pelo `@zxing/library` (Apache-2.0) em faixas
 * horizontais sobrepostas — sem usar as caixas de leiaute de `src/`.
 *
 * O leitor do `@zxing/library` não tolera outras marcas na mesma linha (a
 * moldura do quadro, por exemplo), ao contrário de um leitor manual que se
 * aponta para o símbolo. Por isso cada faixa é segmentada em regiões escuras
 * separadas por brancos de mais de 0,25 cm — mais que o maior espaço interno
 * do símbolo (4 módulos de no máximo 0,06 cm = 0,24 cm) e menos que a zona de
 * silêncio de 10 módulos (ISO/IEC 15417) dos símbolos impressos no DANFE A4,
 * cujo módulo passa de 0,026 cm (≥ 0,26 cm de silêncio). Um símbolo com
 * silêncio insuficiente continua grudado na moldura e não é lido. Cada região com
 * pelo menos 3 cm é decodificada isoladamente, com margem branca.
 */
import { createCanvas } from '@napi-rs/canvas';
import { abrePdf } from './raster';
import { decodificaCode128 } from './decodificadores';

/**
 * Rasteriza a página `numero` a `dpi` e devolve o conjunto de textos Code 128
 * encontrados na fração superior `fracaoAltura` da folha (os códigos de
 * barras do DANFE ficam no cabeçalho — MOC 7.0 Anexo II §3.9).
 */
export async function code128NaPagina(
  pdf: Uint8Array,
  numero = 1,
  dpi = 300,
  fracaoAltura = 0.45,
): Promise<Set<string>> {
  const documento = await abrePdf(pdf);
  const pagina = await documento.getPage(numero);
  const viewport = pagina.getViewport({ scale: dpi / 72 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const contexto = canvas.getContext('2d');
  contexto.fillStyle = '#ffffff';
  contexto.fillRect(0, 0, canvas.width, canvas.height);
  await pagina.render({ canvasContext: contexto as never, viewport }).promise;
  const largura = canvas.width;
  const alturaUtil = Math.floor(canvas.height * fracaoAltura);
  const rgba = contexto.getImageData(0, 0, largura, alturaUtil).data;
  const cinza = new Uint8ClampedArray(largura * alturaUtil);
  for (let i = 0, p = 0; p < cinza.length; i += 4, p++) {
    cinza[p] = Math.round(0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!);
  }
  canvas.width = 0;
  canvas.height = 0;

  const encontrados = new Set<string>();
  const pxPorCm = dpi / 2.54;
  const faixa = Math.round(0.5 * pxPorCm);
  const passo = Math.round(0.25 * pxPorCm);
  const intervaloMinimo = Math.round(0.25 * pxPorCm);
  const larguraMinima = Math.round(3 * pxPorCm);
  const margem = Math.round(0.5 * pxPorCm);
  for (let topo = 0; topo + faixa <= alturaUtil; topo += passo) {
    for (const [inicio, fim] of regioesEscuras(cinza, largura, topo, faixa, intervaloMinimo)) {
      if (fim - inicio < larguraMinima) continue;
      const larguraRecorte = fim - inicio + 2 * margem;
      const dados = new Uint8ClampedArray(larguraRecorte * faixa).fill(255);
      for (let y = 0; y < faixa; y++) {
        const origem = (topo + y) * largura;
        dados.set(cinza.subarray(origem + inicio, origem + fim), y * larguraRecorte + margem);
      }
      try {
        encontrados.add(decodificaCode128({ dados, largura: larguraRecorte, altura: faixa }));
      } catch {
        // Região sem código legível.
      }
    }
  }
  return encontrados;
}

/**
 * Colunas onde mais da metade dos pixels da faixa é escura (barras ocupam a
 * altura toda; texto não), agrupadas quando separadas por menos de
 * `intervaloMinimo` pixels.
 */
function regioesEscuras(
  cinza: Uint8ClampedArray,
  largura: number,
  topo: number,
  faixa: number,
  intervaloMinimo: number,
): [number, number][] {
  const regioes: [number, number][] = [];
  let inicio = -1;
  let ultimaEscura = -1;
  for (let x = 0; x < largura; x++) {
    let escuros = 0;
    for (let y = topo; y < topo + faixa; y++) if (cinza[y * largura + x]! < 128) escuros++;
    if (escuros * 2 <= faixa) continue;
    if (inicio >= 0 && x - ultimaEscura > intervaloMinimo) {
      regioes.push([inicio, ultimaEscura + 1]);
      inicio = -1;
    }
    if (inicio < 0) inicio = x;
    ultimaEscura = x;
  }
  if (inicio >= 0) regioes.push([inicio, ultimaEscura + 1]);
  return regioes;
}
