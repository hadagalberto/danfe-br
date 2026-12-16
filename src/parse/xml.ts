/**
 * Infraestrutura de parsing: parser XML puro (fast-xml-parser — dependência
 * permitida pela SPEC: “um parser XML puro em JS”) e helpers de normalização
 * tipados.
 *
 * Decisões de parsing (documentadas para auditoria):
 * - `parseTagValue: false` — todos os valores chegam como `string` e são
 *   convertidos explicitamente por `num`/`int`; nenhum número é “adivinhado”.
 * - atributos preservados com prefixo `@_`.
 * - elementos repetidos (det, dup, vol, autXML, ...) são normalizados para
 *   array por `arr()`.
 * - CDATA (usado no `qrCode` da NFC-e) é entregue como texto comum.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  // Documentos fiscais usam o namespace padrão, mas o leiaute admite
  // prefixos (`<nfe:nfeProc xmlns:nfe=...>`). O parser normaliza os nomes.
  removeNSPrefix: true,
});

/** Número de ponto flutuante estrito no formato TDec do leiaute (ex.: `1234.56`). */
const RE_DECIMAL = /^-?\d{1,15}(\.\d{1,10})?$/;
const RE_INTEIRO = /^\d{1,16}$/;

export type XNode = Record<string, unknown>;

export const LIMITE_XML = 16 * 1024 * 1024;

export function limitaXml(entrada: string | Uint8Array): void {
  if (entrada.length > LIMITE_XML) {
    throw new ParseError('XML excede o limite de 16 MiB em bytes ou 16 Mi unidades UTF-16.', 'xml');
  }
}

// XML 1.0 §2.2. O modo Unicode distingue pares suplementares de surrogates isolados.
// eslint-disable-next-line no-control-regex -- tabulação, LF e CR são os únicos controles válidos no XML 1.0
const CARACTERE_XML_INVALIDO = /[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

export function codigoXmlValido(valor: number): boolean {
  return (
    valor === 9 ||
    valor === 10 ||
    valor === 13 ||
    (valor >= 0x20 && valor <= 0xd7ff) ||
    (valor >= 0xe000 && valor <= 0xfffd) ||
    (valor >= 0x10000 && valor <= 0x10ffff)
  );
}

/**
 * Faz o parse de um XML completo para a árvore de nós (raiz incluída).
 *
 * DTDs (inclusive inline) são rejeitados antes do parser: entidades definidas
 * em `<!DOCTYPE>` seriam expandidas (`processEntities: true`), permitindo
 * billion laughs e injeção de conteúdo em campos fiscais.
 */
export function verificaXmlBemFormado(xml: string): void {
  limitaXml(xml);
  if (CARACTERE_XML_INVALIDO.test(xml)) {
    throw new ParseError('XML malformado: caractere proibido no XML 1.0.', 'xml');
  }
  // Referências não são interpretadas em comentários, CDATA ou instruções de processamento.
  const marcas = /<!--|<!\[CDATA\[|<\?|<!DOCTYPE|&/g;
  const referencia = /(?:amp|lt|gt|apos|quot|#([0-9]+)|#x([0-9a-fA-F]+));/y;
  for (let marca = marcas.exec(xml); marca; marca = marcas.exec(xml)) {
    if (marca[0] === '<!DOCTYPE') {
      throw new ParseError(
        'Documento não reconhecido: DOCTYPE/DTD não é permitido em XML fiscal.',
        'doctype',
      );
    }
    if (marca[0] === '&') {
      referencia.lastIndex = marcas.lastIndex;
      const valor = referencia.exec(xml);
      if (
        !valor ||
        (valor[1] !== undefined && !codigoXmlValido(Number(valor[1]))) ||
        (valor[2] !== undefined && !codigoXmlValido(Number.parseInt(valor[2], 16)))
      ) {
        throw new ParseError(
          'XML malformado: referência de entidade ou caractere inválida.',
          'xml',
        );
      }
      marcas.lastIndex = referencia.lastIndex;
      continue;
    }
    const fim = marca[0] === '<!--' ? '-->' : marca[0] === '<?' ? '?>' : ']]>';
    const posicao = xml.indexOf(fim, marcas.lastIndex);
    if (posicao < 0) throw new ParseError('XML malformado: declaração sem fechamento.', 'xml');
    marcas.lastIndex = posicao + fim.length;
  }
  const status = XMLValidator.validate(xml);
  if (status !== true) {
    throw new ParseError(
      `Documento não reconhecido: XML malformado (${status.err.code}, linha ${status.err.line}).`,
      'xml',
    );
  }
}

export function parseXml(xml: string): XNode {
  verificaXmlBemFormado(xml);
  let arvore: XNode;
  try {
    arvore = PARSER.parse(xml) as XNode;
  } catch (erro) {
    throw new ParseError(
      erro instanceof Error ? erro.message : 'Não foi possível ler o XML.',
      'xml',
    );
  }
  // O validador da dependência aceita uma segunda raiz se for autocontida.
  const raizes = Object.keys(arvore).filter((nome) => !nome.startsWith('?'));
  if (raizes.length !== 1 || Array.isArray(arvore[raizes[0]!])) {
    throw new ParseError('XML malformado: esperado exatamente um elemento raiz.', 'xml');
  }
  return arvore;
}

/** Converte o valor de um elemento repetível em array (ausente ⇒ []). */
export function arr(v: unknown): unknown[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/** Nó objeto (grupo XML). Retorna `undefined` para texto/ausente/array. */
export function node(v: unknown): XNode | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) return undefined;
  return v as XNode;
}

/** Valor texto de um elemento folha (aceita `{'#text': ...}` quando há atributos). */
export function txt(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object' && !Array.isArray(v)) {
    const inner = (v as XNode)['#text'];
    if (typeof inner === 'string') return inner;
    if (typeof inner === 'number') return String(inner);
    return undefined;
  }
  return undefined;
}

/** Valor inteiro não negativo (códigos, quantidades inteiras). */
export function int(v: unknown): number | undefined {
  const s = txt(v);
  if (s === undefined || !RE_INTEIRO.test(s)) return undefined;
  const inteiro = Number(s);
  return Number.isSafeInteger(inteiro) ? inteiro : undefined;
}

/**
 * Valor decimal do leiaute (TDec_*), convertido para `number`.
 *
 * Texto presente em formato inválido (por exemplo `18,00` no lugar de
 * `18.00`) é um erro de parse — nunca deve virar `undefined` e, depois, 0 por
 * um `?? 0` no chamador: isso esconderia alíquotas e totais errados.
 */
export function num(v: unknown, campo?: string): number | undefined {
  const s = txt(v);
  if (s === undefined) return undefined;
  if (!RE_DECIMAL.test(s)) {
    const local = campo ? ` em ${campo}` : '';
    throw new ParseError(
      `Valor decimal inválido${local}: ${JSON.stringify(s.slice(0, 48))} — o leiaute exige ponto decimal (TDec).`,
      campo,
    );
  }
  return Number(s);
}

/** Booleano 0/1 do leiaute. */
export function bit(v: unknown): 0 | 1 | undefined {
  const n = int(v);
  if (n === 0 || n === 1) return n;
  return undefined;
}

/** Atributo `@_nome` de um nó. */
export function attr(n: XNode | undefined, nome: string): string | undefined {
  if (!n) return undefined;
  return txt(n[`@_${nome}`]);
}

/** Texto obrigatório com mensagem de erro contextual. */
export function requer<T>(valor: T | undefined, campo: string, contexto: string): T {
  if (valor === undefined) {
    throw new ParseError(`Campo obrigatório ausente: ${contexto}/${campo}`);
  }
  return valor;
}

/** Grupo XML obrigatório: falha com ParseError quando ausente ou não é objeto. */
export function requerNode(valor: unknown, campo: string, contexto: string): XNode {
  const n = node(valor);
  if (!n) {
    throw new ParseError(`Campo obrigatório ausente: ${contexto}/${campo}`);
  }
  return n;
}

/** Erro de parsing com contexto (tag/caminho). */
export class ParseError extends Error {
  readonly campo: string;
  constructor(mensagem: string, campo = '') {
    super(mensagem);
    this.name = 'ParseError';
    this.campo = campo;
  }
}
