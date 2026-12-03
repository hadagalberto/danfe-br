/**
 * Verificações geométricas independentes do renderizador.
 *
 * Usam apenas o `pdfjs-dist` (operator list + text content), que não
 * compartilha código com o `pdf-lib` usado em `src/`. Servem de oráculo
 * para defeitos de leiaute que as imagens douradas não detectam porque são
 * geradas pelo próprio renderizador:
 *
 * - `textosSobrepostos`: dois textos que se intersectam em mais de 1 pt na
 *   horizontal e em mais de 30% da altura do menor na vertical;
 * - `textoRiscadoPorLinha`: uma linha horizontal traçada estritamente entre
 *   `baseline + 0,3 pt` e `baseline + 0,75 × altura` do texto (atravessa o
 *   corpo dos glifos);
 * - `textoCruzaLinhaVertical`: uma linha vertical mais de 1,5 pt para dentro
 *   da extensão horizontal do texto e cobrindo o seu meio vertical.
 *
 * Coordenadas: espaço do usuário do PDF (pontos, y cresce para cima).
 * Textos com rotação fora de múltiplos de 90° (marca d'água a 35°) são
 * ignorados: são decorativos e, por definição, passam por cima de tudo.
 */
import { OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { abrePdf } from './raster';

type Matriz = [number, number, number, number, number, number];

export interface Segmento {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ItemTexto {
  str: string;
  /** Retângulo ocupado (base → base + altura), já considerando a rotação. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Ordenada da linha de base (somente texto horizontal). */
  baseline: number;
  altura: number;
  /** 0 = horizontal; 90/180/270 = vertical/invertido. */
  rotacao: number;
}

export interface GeometriaPagina {
  horizontais: Segmento[];
  verticais: Segmento[];
  textos: ItemTexto[];
}

export interface Achado {
  pagina: number;
  textos: string[];
  detalhe?: string;
}

const LIMITE_LINHA_PT = 0.3;

function multiplica(m: Matriz, n: Matriz): Matriz {
  // Resultado = n × m (aplica n depois de m), como no operador `cm`.
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

function aplica(m: Matriz, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Extrai os segmentos efetivamente traçados (stroke) da página. */
async function segmentosTracados(pagina: PDFPageProxy): Promise<Segmento[]> {
  const lista = await pagina.getOperatorList();
  const segmentos: Segmento[] = [];
  let ctm: Matriz = [1, 0, 0, 1, 0, 0];
  const pilha: Matriz[] = [];
  let pendentes: Segmento[] = [];
  const tracos = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke]);
  const tracosFechados = new Set<number>([OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const preenchimentos = new Set<number>([OPS.fill, OPS.eoFill, OPS.endPath]);

  for (let i = 0; i < lista.fnArray.length; i++) {
    const fn = lista.fnArray[i]!;
    const args = lista.argsArray[i] as unknown[];
    if (fn === OPS.save) {
      pilha.push(ctm);
    } else if (fn === OPS.restore) {
      ctm = pilha.pop() ?? [1, 0, 0, 1, 0, 0];
    } else if (fn === OPS.transform) {
      ctm = multiplica(ctm, args as Matriz);
    } else if (fn === OPS.constructPath) {
      const operacoes = args[0] as number[];
      const coords = args[1] as number[];
      let k = 0;
      let atual: [number, number] = [0, 0];
      let inicio: [number, number] = [0, 0];
      for (const op of operacoes) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = coords.slice(k, k + 4) as [number, number, number, number];
          k += 4;
          const cantos = [
            aplica(ctm, x, y),
            aplica(ctm, x + w, y),
            aplica(ctm, x + w, y + h),
            aplica(ctm, x, y + h),
          ];
          for (let c = 0; c < 4; c++) {
            const a = cantos[c]!;
            const b = cantos[(c + 1) % 4]!;
            pendentes.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
          }
          atual = aplica(ctm, x, y);
          inicio = atual;
        } else if (op === OPS.moveTo) {
          atual = aplica(ctm, coords[k]!, coords[k + 1]!);
          inicio = atual;
          k += 2;
        } else if (op === OPS.lineTo) {
          const proximo = aplica(ctm, coords[k]!, coords[k + 1]!);
          pendentes.push({ x1: atual[0], y1: atual[1], x2: proximo[0], y2: proximo[1] });
          atual = proximo;
          k += 2;
        } else if (op === OPS.curveTo) {
          atual = aplica(ctm, coords[k + 4]!, coords[k + 5]!);
          k += 6;
        } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
          atual = aplica(ctm, coords[k + 2]!, coords[k + 3]!);
          k += 4;
        } else if (op === OPS.closePath) {
          pendentes.push({ x1: atual[0], y1: atual[1], x2: inicio[0], y2: inicio[1] });
          atual = inicio;
        }
      }
    } else if (tracos.has(fn) || tracosFechados.has(fn)) {
      segmentos.push(...pendentes);
      pendentes = [];
    } else if (preenchimentos.has(fn)) {
      // Áreas apenas preenchidas (barras do Code 128) não são "linhas".
      pendentes = [];
    }
  }
  return segmentos;
}

function normalizaRotacao(transform: number[]): number | undefined {
  const angulo = (Math.atan2(transform[1]!, transform[0]!) * 180) / Math.PI;
  const arredondado = Math.round(angulo / 90) * 90;
  if (Math.abs(angulo - arredondado) > 0.5) return undefined;
  return ((arredondado % 360) + 360) % 360;
}

/** Textos (exceto marca d'água inclinada) com seus retângulos. */
async function textos(pagina: PDFPageProxy): Promise<ItemTexto[]> {
  const conteudo = await pagina.getTextContent();
  const resultado: ItemTexto[] = [];
  for (const item of conteudo.items) {
    if (!('str' in item) || item.str.trim().length === 0) continue;
    const t = item.transform as number[];
    const rotacao = normalizaRotacao(t);
    if (rotacao === undefined) continue;
    const tamanho = Math.hypot(t[0]!, t[1]!);
    const x = t[4]!;
    const y = t[5]!;
    const largura = item.width;
    let x0: number;
    let x1: number;
    let y0: number;
    let y1: number;
    if (rotacao === 0) {
      [x0, x1, y0, y1] = [x, x + largura, y, y + tamanho];
    } else if (rotacao === 90) {
      // Texto subindo: o "alto" dos glifos aponta para −x.
      const comprimento = item.height > 0 && largura < 0.01 ? item.height : largura;
      [x0, x1, y0, y1] = [x - tamanho, x, y, y + comprimento];
    } else if (rotacao === 270) {
      const comprimento = item.height > 0 && largura < 0.01 ? item.height : largura;
      [x0, x1, y0, y1] = [x, x + tamanho, y - comprimento, y];
    } else {
      [x0, x1, y0, y1] = [x - largura, x, y - tamanho, y];
    }
    resultado.push({ str: item.str, x0, x1, y0, y1, baseline: y, altura: tamanho, rotacao });
  }
  return resultado;
}

export async function geometriaPagina(pagina: PDFPageProxy): Promise<GeometriaPagina> {
  const segmentos = await segmentosTracados(pagina);
  const horizontais: Segmento[] = [];
  const verticais: Segmento[] = [];
  for (const s of segmentos) {
    const largura = Math.abs(s.x2 - s.x1);
    const altura = Math.abs(s.y2 - s.y1);
    if (altura < LIMITE_LINHA_PT && largura >= LIMITE_LINHA_PT) horizontais.push(s);
    else if (largura < LIMITE_LINHA_PT && altura >= LIMITE_LINHA_PT) verticais.push(s);
  }
  return { horizontais, verticais, textos: await textos(pagina) };
}

async function porPagina(
  pdf: Uint8Array,
  analisa: (geometria: GeometriaPagina) => Omit<Achado, 'pagina'>[],
): Promise<Achado[]> {
  const documento = await abrePdf(pdf);
  const achados: Achado[] = [];
  for (let numero = 1; numero <= documento.numPages; numero++) {
    const geometria = await geometriaPagina(await documento.getPage(numero));
    for (const achado of analisa(geometria)) achados.push({ pagina: numero, ...achado });
  }
  return achados;
}

function sobreposicao(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

/** Pares de textos que se sobrepõem (> 1 pt na horizontal e > 30% da altura do menor). */
export function sobrepostosNaPagina(geometria: GeometriaPagina): Omit<Achado, 'pagina'>[] {
  const achados: Omit<Achado, 'pagina'>[] = [];
  const itens = geometria.textos;
  for (let i = 0; i < itens.length; i++) {
    for (let j = i + 1; j < itens.length; j++) {
      const a = itens[i]!;
      const b = itens[j]!;
      const horizontal = sobreposicao(a.x0, a.x1, b.x0, b.x1);
      const vertical = sobreposicao(a.y0, a.y1, b.y0, b.y1);
      const alturaA = a.rotacao % 180 === 0 ? a.y1 - a.y0 : a.x1 - a.x0;
      const alturaB = b.rotacao % 180 === 0 ? b.y1 - b.y0 : b.x1 - b.x0;
      const limiteVertical = 0.3 * Math.min(alturaA, alturaB);
      if (horizontal > 1 && vertical > limiteVertical) {
        achados.push({ textos: [a.str, b.str] });
      }
    }
  }
  return achados;
}

/** Textos horizontais cujo corpo de glifos é atravessado por uma linha horizontal. */
export function riscadosNaPagina(geometria: GeometriaPagina): Omit<Achado, 'pagina'>[] {
  const achados: Omit<Achado, 'pagina'>[] = [];
  for (const item of geometria.textos) {
    if (item.rotacao !== 0) continue;
    const linha = geometria.horizontais.find((s) => {
      const y = (s.y1 + s.y2) / 2;
      const xMin = Math.min(s.x1, s.x2);
      const xMax = Math.max(s.x1, s.x2);
      return (
        y > item.baseline + 0.3 &&
        y < item.baseline + 0.75 * item.altura &&
        sobreposicao(xMin, xMax, item.x0, item.x1) > 1
      );
    });
    if (linha) {
      achados.push({ textos: [item.str], detalhe: `linha y=${linha.y1.toFixed(2)}` });
    }
  }
  return achados;
}

/** Textos horizontais atravessados por uma linha vertical. */
export function cruzamentosVerticaisNaPagina(geometria: GeometriaPagina): Omit<Achado, 'pagina'>[] {
  const achados: Omit<Achado, 'pagina'>[] = [];
  for (const item of geometria.textos) {
    if (item.rotacao !== 0) continue;
    const meio = item.baseline + item.altura / 2;
    const linha = geometria.verticais.find((s) => {
      const x = (s.x1 + s.x2) / 2;
      const yMin = Math.min(s.y1, s.y2);
      const yMax = Math.max(s.y1, s.y2);
      return x > item.x0 + 1.5 && x < item.x1 - 1.5 && yMin <= meio && yMax >= meio;
    });
    if (linha) {
      achados.push({ textos: [item.str], detalhe: `linha x=${linha.x1.toFixed(2)}` });
    }
  }
  return achados;
}

export function textosSobrepostos(pdf: Uint8Array): Promise<Achado[]> {
  return porPagina(pdf, sobrepostosNaPagina);
}

export function textoRiscadoPorLinha(pdf: Uint8Array): Promise<Achado[]> {
  return porPagina(pdf, riscadosNaPagina);
}

export function textoCruzaLinhaVertical(pdf: Uint8Array): Promise<Achado[]> {
  return porPagina(pdf, cruzamentosVerticaisNaPagina);
}

/** As três verificações de uma vez (usado pelo gerador de goldens). */
export async function problemasGeometricos(pdf: Uint8Array): Promise<{
  sobrepostos: Achado[];
  riscados: Achado[];
  cruzamentos: Achado[];
}> {
  const documento = await abrePdf(pdf);
  const sobrepostos: Achado[] = [];
  const riscados: Achado[] = [];
  const cruzamentos: Achado[] = [];
  for (let numero = 1; numero <= documento.numPages; numero++) {
    const geometria = await geometriaPagina(await documento.getPage(numero));
    for (const a of sobrepostosNaPagina(geometria)) sobrepostos.push({ pagina: numero, ...a });
    for (const a of riscadosNaPagina(geometria)) riscados.push({ pagina: numero, ...a });
    for (const a of cruzamentosVerticaisNaPagina(geometria)) {
      cruzamentos.push({ pagina: numero, ...a });
    }
  }
  return { sobrepostos, riscados, cruzamentos };
}
