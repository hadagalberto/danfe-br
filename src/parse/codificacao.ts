/**
 * Decodificação dos bytes de um XML fiscal.
 *
 * O leiaute da NF-e exige UTF-8, mas exportações de ERPs e anexos de e-mail
 * frequentemente declaram `encoding="ISO-8859-1"`. Ler esses bytes como UTF-8
 * troca cada acento por U+FFFD sem nenhum erro. Por isso, quando
 * recebe bytes, o parser decide a codificação como manda o XML 1.0 (§4.3.3 e
 * Apêndice F):
 *
 * 1. BOM UTF-8 (EF BB BF) ⇒ UTF-8;
 * 2. BOM UTF-16 ⇒ erro (não suportado);
 * 3. pseudo-atributo `encoding` da declaração `<?xml ...?>`;
 * 4. sem declaração de codificação ⇒ UTF-8 (padrão do XML).
 *
 * São aceitos UTF-8 (decodificação estrita: byte inválido é erro),
 * ISO-8859-1 e windows-1252 (ambos pelo decodificador windows-1252, como no
 * Encoding Standard). Qualquer outra codificação lança `ParseError` citando o
 * nome declarado.
 */
import { limitaXml, ParseError } from './xml';

/** Entrada aceita pelos parsers: texto já decodificado ou os bytes do arquivo. */
export type EntradaXml = string | Uint8Array;

const ROTULOS_UTF8 = new Set(['utf-8', 'utf8']);
const ROTULOS_LATIN1 = new Set(['iso-8859-1', 'iso8859-1', 'iso_8859-1', 'latin1', 'l1']);
const ROTULOS_WINDOWS1252 = new Set(['windows-1252', 'cp1252', 'x-cp1252']);

/** Lê o `encoding` da declaração XML, se houver (só ASCII é relevante aqui). */
function codificacaoDeclarada(bytes: Uint8Array): string | undefined {
  let inicio = '';
  const limite = Math.min(bytes.length, 256);
  for (let i = 0; i < limite; i++) inicio += String.fromCharCode(bytes[i]!);
  const declaracao = /^<\?xml\s[^>]*?\bencoding\s*=\s*(["'])([A-Za-z][A-Za-z0-9._-]*)\1/.exec(
    inicio,
  );
  return declaracao?.[2];
}

function decodificaUtf8(bytes: Uint8Array, rotulo: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new ParseError(
      `XML declarado como ${rotulo} contém bytes que não são UTF-8 válido ` +
        '(o arquivo provavelmente está em ISO-8859-1 sem declarar a codificação).',
      'encoding',
    );
  }
}

/**
 * Code points de 0x80–0x9F em windows-1252 (WHATWG `index-windows-1252.txt`).
 * Os demais bytes valem o code point de mesmo número. A tabela é explícita
 * porque o `TextDecoder('windows-1252')` do Node 20 decodifica essa faixa
 * como ISO-8859-1.
 */
const WINDOWS1252_80_9F = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152,
  0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122,
  0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
] as const;

function decodificaWindows1252(bytes: Uint8Array): string {
  const codigos = new Uint16Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;
    codigos[i] = byte >= 0x80 && byte <= 0x9f ? WINDOWS1252_80_9F[byte - 0x80]! : byte;
  }
  let texto = '';
  const BLOCO = 0x2000;
  for (let i = 0; i < codigos.length; i += BLOCO) {
    texto += String.fromCharCode(...codigos.subarray(i, i + BLOCO));
  }
  return texto;
}

/**
 * Converte a entrada dos parsers em texto. Strings passam sem alteração.
 *
 * @throws ParseError para BOM UTF-16, codificação não suportada ou UTF-8 inválido.
 */
export function decodificaXml(entrada: EntradaXml): string {
  limitaXml(entrada);
  if (typeof entrada === 'string') return entrada;
  const bytes = entrada;

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return decodificaUtf8(bytes.subarray(3), 'UTF-8 (BOM)');
  }
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    throw new ParseError(
      'Codificação UTF-16 não suportada: a NF-e deve estar em UTF-8.',
      'encoding',
    );
  }

  const declarada = codificacaoDeclarada(bytes);
  if (declarada === undefined) return decodificaUtf8(bytes, 'UTF-8 (padrão do XML)');
  const rotulo = declarada.toLowerCase();
  if (ROTULOS_UTF8.has(rotulo)) return decodificaUtf8(bytes, declarada);
  // Encoding Standard (WHATWG): o rótulo "iso-8859-1" decodifica como
  // windows-1252 — 0xA0–0xFF são idênticos, e 0x80–0x9F (controles C1, que
  // não aparecem em texto real) viram € “ ” – — etc. É o que exportações
  // "ISO-8859-1" de ERPs Windows realmente contêm.
  if (ROTULOS_LATIN1.has(rotulo) || ROTULOS_WINDOWS1252.has(rotulo)) {
    return decodificaWindows1252(bytes);
  }
  throw new ParseError(
    `Codificação "${declarada}" não suportada: use UTF-8, ISO-8859-1 ou windows-1252.`,
    'encoding',
  );
}
