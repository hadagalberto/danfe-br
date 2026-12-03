/**
 * Cobertura de glifos da fonte embutida e substituição documentada.
 *
 * "DANFE Sans" (assets/fonts/) é um subconjunto da Liberation Sans. Um
 * caractere sem glifo seria desenhado como `.notdef` — ou seja, sumiria do
 * PDF sem aviso. O leiaute da NF-e restringe o texto ao Latin-1, mas XMLs
 * reais trazem aspas tipográficas, "≥", símbolos e até CJK. Para não esconder
 * dado silenciosamente, todo caractere fora da fonte é trocado por um
 * substituto previsível (tabela abaixo, depois decomposição NFD, depois "?")
 * e os renderizadores avisam o chamador via `opcoes.onAviso`.
 */

/**
 * Faixas de code points com glifo nas duas fontes (regular e negrito): é o
 * `cmap` de `assets/fonts/DANFESans-*.ttf`. `tests/codificacao.test.ts` confere
 * esta tabela contra o `characterSet` lido pelo fontkit.
 */
const FAIXAS_COM_GLIFO: readonly (readonly [number, number])[] = [
  [0x20, 0x7e],
  [0xa0, 0x17f],
  [0x2010, 0x2010],
  [0x2012, 0x2019],
  [0x2020, 0x2022],
  [0x2026, 0x2026],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
];

/** Substitutos explícitos (o restante passa por NFD e, por fim, vira "?"). */
const SUBSTITUTOS: Readonly<Record<string, string>> = {
  '‚': ',', // ‚ aspa baixa simples
  '‛': "'", // ‛
  '“': '"', // “
  '”': '"', // ”
  '„': '"', // „
  '‟': '"', // ‟
  '‑': '-', // hífen não separável
  '−': '-', // sinal de menos
  '′': "'", // ′ (pés, minutos)
  '″': '"', // ″ (polegadas, segundos)
  '≤': '<=', // ≤
  '≥': '>=', // ≥
  '≠': '<>', // ≠
  '≈': '~', // ≈
  '‰': '%o', // ‰
  '№': 'No', // №
  '→': '->', // →
  '←': '<-', // ←
  '✓': 'v', // ✓
  '✔': 'v', // ✔
  '✗': 'x', // ✗
  '✘': 'x', // ✘
};

/** O caractere (um code point) tem glifo na fonte embutida? */
export function temGlifo(caractere: string): boolean {
  const codigo = caractere.codePointAt(0);
  if (codigo === undefined) return false;
  return FAIXAS_COM_GLIFO.some(([de, ate]) => codigo >= de && codigo <= ate);
}

function ehEspaco(codigo: number): boolean {
  return (codigo >= 0x2000 && codigo <= 0x200a) || codigo === 0x202f || codigo === 0x205f;
}

function ehInvisivel(codigo: number): boolean {
  return (codigo >= 0x200b && codigo <= 0x200f) || codigo === 0x2060 || codigo === 0xfeff;
}

/**
 * Texto impresso no lugar de `caractere` quando ele não tem glifo; `undefined`
 * quando tem (é impresso como está). Controles C0/C1 e caracteres sem
 * substituto conhecido viram "?"; espaços tipográficos viram espaço; marcas
 * invisíveis (ZWSP, BOM…) são removidas.
 */
export function substitutoGlifo(caractere: string): string | undefined {
  if (temGlifo(caractere)) return undefined;
  const codigo = caractere.codePointAt(0) ?? 0x3f;
  if (ehEspaco(codigo)) return ' ';
  if (ehInvisivel(codigo)) return '';
  const explicito = SUBSTITUTOS[caractere];
  if (explicito !== undefined) return explicito;
  // Letras latinas acentuadas fora do subconjunto (ex.: "ș", "ǎ") perdem o
  // diacrítico, mas a letra base continua legível.
  const base = caractere.normalize('NFD').replace(/\p{M}/gu, '');
  if (base.length > 0 && base !== caractere && [...base].every(temGlifo)) return base;
  return '?';
}

/** Aviso emitido pelos renderizadores; hoje só para glifos substituídos. */
export interface AvisoRenderizacao {
  codigo: 'GLIFO_SUBSTITUIDO';
  /** O caractere original (um code point). */
  caractere: string;
  /** O que foi impresso no lugar ("" quando removido). */
  substituto: string;
  mensagem: string;
}

/** Callback opcional dos renderizadores para avisos não fatais. */
export type OnAviso = (aviso: AvisoRenderizacao) => void;

/**
 * Percorre todos os textos do documento e chama `onAviso` uma vez para cada
 * caractere distinto que será substituído na impressão. Quebras de linha e
 * tabulações (tratadas pelo quebrador de linhas) não geram aviso.
 */
export function avisaGlifosSubstituidos(documento: unknown, onAviso: OnAviso | undefined): void {
  if (!onAviso) return;
  const vistos = new Set<string>();
  const pilha: unknown[] = [documento];
  while (pilha.length > 0) {
    const valor = pilha.pop();
    if (typeof valor === 'string') {
      for (const caractere of valor) {
        if (caractere === '\n' || caractere === '\r' || caractere === '\t') continue;
        if (vistos.has(caractere)) continue;
        const substituto = substitutoGlifo(caractere);
        if (substituto === undefined) continue;
        vistos.add(caractere);
        const codigo = caractere.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
        onAviso({
          codigo: 'GLIFO_SUBSTITUIDO',
          caractere,
          substituto,
          mensagem: `Caractere U+${codigo} sem glifo na fonte do DANFE; impresso como ${JSON.stringify(substituto)}.`,
        });
      }
    } else if (valor !== null && typeof valor === 'object') {
      // Ordem do documento: o primeiro filho é o próximo a sair da pilha.
      pilha.push(...Object.values(valor).reverse());
    }
  }
}
