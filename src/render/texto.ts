/** Utilitários de medida, quebra e desenho de texto sobre o PDF. */
import {
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSqueeze,
  type PDFFont,
  type PDFPage,
  type Rotation,
} from 'pdf-lib';
import { substitutoGlifo } from './glifos';
import { PT_POR_CM, type Caixa } from './layout';

/** Proporção usada para converter o tamanho nominal em altura de ascendente. */
const ASCENTE = 0.85;

export type Alinhamento = 'esquerda' | 'centro' | 'direita';

export interface OpcoesTexto {
  fonte: PDFFont;
  tamanho: number;
  alinhamento?: Alinhamento;
  cor?: [number, number, number];
  opacidade?: number;
  /** Multiplicador da altura de linha (padrão 1,15). */
  entreLinhas?: number;
  centralizarVertical?: boolean;
  margemCm?: number;
  maxLinhas?: number;
  rotate?: Rotation;
  /**
   * Escala horizontal mínima (0–1) aceita para não truncar o texto. Quando a
   * quebra normal exigiria reticências, as linhas são comprimidas
   * horizontalmente (operador `Tz`) até esta fração da largura natural; a
   * altura do glifo — o tamanho mínimo da MOC §3.7 — não muda. A família
   * embarcada (métrica Arial) é mais larga que a Times exigida pela MOC
   * §3.7.1; 0,8 cobre essa diferença para rótulos e títulos.
   */
  comprimirAte?: number;
}

/**
 * Remove caracteres de controle e substitui glifos fora do subconjunto da
 * fonte pelo substituto documentado em `glifos.ts` (aspas tipográficas viram
 * aspas retas, "≥" vira ">=", letras com diacrítico fora da fonte perdem o
 * diacrítico, o resto vira "?"). Quebras de linha e tabulação são mantidas.
 */
export function sanitizarTexto(texto: string): string {
  let resultado = '';
  for (const caractere of texto.replace(/\r\n?/g, '\n')) {
    if (caractere === '\n' || caractere === '\t') {
      resultado += caractere;
    } else {
      resultado += substitutoGlifo(caractere) ?? caractere;
    }
  }
  return resultado;
}

export function larguraTexto(texto: string, fonte: PDFFont, tamanho: number): number {
  return fonte.widthOfTextAtSize(sanitizarTexto(texto), tamanho);
}

/**
 * Quebra o texto em linhas que caibam em `larguraMaxPt`.
 * Palavras maiores que a linha são cortadas; se o número de linhas exceder
 * `maxLinhas`, as excedentes são fundidas na última linha com reticências.
 */
export function quebrarLinhas(
  texto: string,
  fonte: PDFFont,
  tamanho: number,
  larguraMaxPt: number,
  maxLinhas = Number.POSITIVE_INFINITY,
): string[] {
  const linhas: string[] = [];
  for (const paragrafo of sanitizarTexto(texto).split('\n')) {
    const palavras = paragrafo
      .trim()
      .split(/\s+/)
      .filter((p) => p.length > 0);
    if (palavras.length === 0) {
      linhas.push('');
      continue;
    }
    let linha = '';
    for (const palavra of palavras) {
      const candidata = linha.length === 0 ? palavra : `${linha} ${palavra}`;
      if (larguraTexto(candidata, fonte, tamanho) <= larguraMaxPt) {
        linha = candidata;
        continue;
      }
      if (linha.length > 0) {
        linhas.push(linha);
        linha = '';
      }
      // Palavra individual maior que a coluna: corta por caracteres.
      let parte = '';
      for (const caractere of palavra) {
        if (larguraTexto(parte + caractere, fonte, tamanho) > larguraMaxPt && parte.length > 0) {
          linhas.push(parte);
          parte = '';
        }
        parte += caractere;
      }
      linha = parte;
    }
    if (linha.length > 0) linhas.push(linha);
  }

  if (linhas.length <= maxLinhas) return linhas;
  const mantidas = linhas.slice(0, Math.max(1, maxLinhas));
  let ultima = mantidas[mantidas.length - 1] ?? '';
  for (const extra of linhas.slice(mantidas.length)) {
    ultima = truncaComReticencias(`${ultima} ${extra}`.trim(), fonte, tamanho, larguraMaxPt);
  }
  mantidas[mantidas.length - 1] = ultima;
  return mantidas;
}

/**
 * Quebra gulosa só em espaços e logo após "/" (como o modelo do Anexo
 * III.04 faz com "DESTINATÁRIO/" + "REMETENTE"). Nunca corta palavras; uma
 * palavra mais longa que `larguraMaxPt` fica sozinha na linha.
 */
export function quebrarSemCortar(
  texto: string,
  fonte: PDFFont,
  tamanho: number,
  larguraMaxPt: number,
): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const [, separador = '', palavra = ''] of texto.matchAll(/(\s*)([^\s/]*\/?)/g)) {
    if (!palavra) continue;
    const juncao = separador ? ' ' : '';
    const candidato = atual ? `${atual}${juncao}${palavra}` : palavra;
    if (!atual || larguraTexto(candidato, fonte, tamanho) <= larguraMaxPt) {
      atual = candidato;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/** Trunca `texto` com "…" até caber em `larguraMaxPt`. */
export function truncaComReticencias(
  texto: string,
  fonte: PDFFont,
  tamanho: number,
  larguraMaxPt: number,
): string {
  if (larguraTexto(texto, fonte, tamanho) <= larguraMaxPt) return texto;
  let candidato = texto;
  while (candidato.length > 1 && larguraTexto(`${candidato}…`, fonte, tamanho) > larguraMaxPt) {
    candidato = candidato.slice(0, -1);
  }
  return `${candidato.trimEnd()}…`;
}

/**
 * Desenha texto dentro de uma caixa (coordenadas MOC: origem no topo à esquerda).
 * O textos são alinhados e centrados verticalmente conforme as opções.
 */
export function desenharTexto(
  pagina: PDFPage,
  caixa: Caixa,
  texto: string,
  alturaPaginaPt: number,
  opcoes: OpcoesTexto,
): string[] {
  const margemPt = (opcoes.margemCm ?? 0.05) * PT_POR_CM;
  const larguraUtilPt = Math.max(1, caixa.largura * PT_POR_CM - 2 * margemPt);
  const alturaLinhaPt = opcoes.tamanho * (opcoes.entreLinhas ?? 1.15);
  const alturaMaxLinhas = Math.max(
    1,
    Math.floor((caixa.altura * PT_POR_CM - 2 * margemPt) / alturaLinhaPt),
  );
  const limite = opcoes.maxLinhas ?? alturaMaxLinhas;
  let linhas = quebrarLinhas(texto, opcoes.fonte, opcoes.tamanho, larguraUtilPt, limite);
  const comprimirAte = opcoes.comprimirAte;
  if (comprimirAte !== undefined && comprimirAte > 0 && comprimirAte < 1) {
    const cabe = linhas.every(
      (linha) => larguraTexto(linha, opcoes.fonte, opcoes.tamanho) <= larguraUtilPt + 0.01,
    );
    const truncou = linhas.some((linha) => linha.endsWith('…')) && !texto.includes('…');
    if (!cabe || truncou) {
      // Menor compressão (passos de 5 %) que acomoda o texto sem cortar
      // palavras; se nenhuma servir, quebra comum na compressão máxima.
      let escolhidas: string[] | undefined;
      for (let escala = 1; escala >= comprimirAte - 1e-9 && !escolhidas; escala -= 0.05) {
        const larguraPt = larguraUtilPt / escala;
        const candidatas = texto
          .split('\n')
          .flatMap((paragrafo) =>
            quebrarSemCortar(paragrafo, opcoes.fonte, opcoes.tamanho, larguraPt),
          );
        const servem =
          candidatas.length <= limite &&
          candidatas.every(
            (linha) => larguraTexto(linha, opcoes.fonte, opcoes.tamanho) <= larguraPt + 0.01,
          );
        if (servem) escolhidas = candidatas;
      }
      linhas =
        escolhidas ??
        quebrarLinhas(texto, opcoes.fonte, opcoes.tamanho, larguraUtilPt / comprimirAte, limite);
    }
  }
  const blocoPt = linhas.length * alturaLinhaPt;
  const folgaVerticalPt = Math.max(0, caixa.altura * PT_POR_CM - blocoPt - 2 * margemPt);
  const deslocamentoTopoPt = opcoes.centralizarVertical ? folgaVerticalPt / 2 : 0;
  const topoPt = caixa.y * PT_POR_CM + margemPt + deslocamentoTopoPt;
  const [r, g, b] = opcoes.cor ?? [0, 0, 0];

  linhas.forEach((linha, indice) => {
    const larguraNatural = larguraTexto(linha, opcoes.fonte, opcoes.tamanho);
    const escala = larguraNatural > larguraUtilPt ? larguraUtilPt / larguraNatural : 1;
    const largura = larguraNatural * escala;
    let x = caixa.x * PT_POR_CM + margemPt;
    if (opcoes.alinhamento === 'centro') {
      x = (caixa.x + caixa.largura / 2) * PT_POR_CM - largura / 2;
    } else if (opcoes.alinhamento === 'direita') {
      x = (caixa.x + caixa.largura) * PT_POR_CM - margemPt - largura;
    }
    const y = alturaPaginaPt - topoPt - opcoes.tamanho * ASCENTE - indice * alturaLinhaPt;
    if (escala < 1) pagina.pushOperators(pushGraphicsState(), setCharacterSqueeze(escala * 100));
    pagina.drawText(linha, {
      x,
      y,
      size: opcoes.tamanho,
      font: opcoes.fonte,
      color: rgb(r, g, b),
      opacity: opcoes.opacidade,
      rotate: opcoes.rotate,
    });
    if (escala < 1) pagina.pushOperators(popGraphicsState());
  });
  return linhas;
}

/** Desenha um campo com rótulo (caixa alta, 6 pt) e valor (10 pt), MOC §3.7.3/§3.7.9. */
export function desenharCampo(
  pagina: PDFPage,
  caixa: Caixa,
  rotulo: string,
  valor: string,
  alturaPaginaPt: number,
  fontes: { regular: PDFFont; negrito: PDFFont },
  opcoes: { tamanhoValor?: number; valorNegrito?: boolean; alinhamento?: Alinhamento } = {},
): void {
  const alturaRotuloCm = 0.32;
  const fonteValor = opcoes.valorNegrito ? fontes.negrito : fontes.regular;
  const tamanhoValor = corpoQueCabe(
    valor,
    fonteValor,
    opcoes.tamanhoValor ?? 10,
    caixa.largura * PT_POR_CM - 2 * 0.04 * PT_POR_CM,
  );
  desenharTexto(
    pagina,
    { x: caixa.x, y: caixa.y, largura: caixa.largura, altura: alturaRotuloCm },
    rotulo.toUpperCase(),
    alturaPaginaPt,
    { fonte: fontes.negrito, tamanho: 6, margemCm: 0.04, maxLinhas: 1, comprimirAte: 0.8 },
  );
  // Faixa do valor: abaixo do rótulo, centrada. Nas caixas de 0,64 cm do
  // modelo paisagem (MOC §3.8.2) 10 pt não cabem abaixo de um rótulo de
  // 0,32 cm; o valor então se apoia no fundo da caixa — linha de base
  // 0,24 × corpo acima da borda inferior (a descendente não toca a linha) —
  // e sobe sobre a faixa livre à direita do rótulo, sem cruzar nenhuma borda.
  const margemValorCm = 0.04;
  const alturaLinhaValorCm = (tamanhoValor * 1.15) / PT_POR_CM;
  const cabeCentrado = caixa.altura - alturaRotuloCm >= alturaLinhaValorCm + 2 * margemValorCm;
  const faixaValor: Caixa = cabeCentrado
    ? {
        x: caixa.x,
        y: caixa.y + alturaRotuloCm,
        largura: caixa.largura,
        altura: caixa.altura - alturaRotuloCm,
      }
    : {
        x: caixa.x,
        y: caixa.y + caixa.altura - (tamanhoValor * (ASCENTE + 0.24)) / PT_POR_CM - margemValorCm,
        largura: caixa.largura,
        altura: alturaLinhaValorCm + 2 * margemValorCm,
      };
  desenharTexto(pagina, faixaValor, valor, alturaPaginaPt, {
    fonte: fonteValor,
    tamanho: tamanhoValor,
    alinhamento: opcoes.alinhamento ?? 'esquerda',
    centralizarVertical: cabeCentrado,
    margemCm: margemValorCm,
    maxLinhas: 1,
    comprimirAte: COMPRESSAO_MINIMA_VALOR,
  });
}

/**
 * Compressão horizontal mínima do conteúdo dos campos. A MOC §3.7 admite,
 * para os "demais campos", 10 pt "ou 17 CPP" (caracteres por polegada): a
 * 10 pt a fonte embarcada imprime cerca de 11 CPP em caixa alta, e 0,7 dessa
 * largura (≈ 15 CPP) continua dentro da densidade admitida.
 */
const COMPRESSAO_MINIMA_VALOR = 0.7;

/**
 * Maior corpo (de `tamanho` até 5 pt, em passos de 0,5 pt) em que `valor`
 * cabe em uma linha de `larguraPt` com a compressão mínima. A MOC §3.3.2
 * exige o conteúdo integral; reduzir o corpo é preferível a truncar.
 */
function corpoQueCabe(valor: string, fonte: PDFFont, tamanho: number, larguraPt: number): number {
  let corpo = tamanho;
  while (corpo > 5 && larguraTexto(valor, fonte, corpo) * COMPRESSAO_MINIMA_VALOR > larguraPt) {
    corpo -= 0.5;
  }
  return corpo;
}

/** Converte uma caixa CDP em caixa PDF (origem inferior-esquerda, em pontos). */
export function caixaPdf(
  caixa: Caixa,
  alturaPaginaPt: number,
): {
  x: number;
  y: number;
  largura: number;
  altura: number;
} {
  return {
    x: caixa.x * PT_POR_CM,
    y: alturaPaginaPt - (caixa.y + caixa.altura) * PT_POR_CM,
    largura: caixa.largura * PT_POR_CM,
    altura: caixa.altura * PT_POR_CM,
  };
}
