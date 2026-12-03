/**
 * Decodificação dos bytes de um XML fiscal.
 *
 * O leiaute da NF-e exige UTF-8, mas exportações de ERPs e anexos de e-mail
 * frequentemente declaram `encoding="ISO-8859-1"`. Ler esses bytes como UTF-8
 * troca cada acento por U+FFFD ("Ind�stria") sem nenhum erro. Por isso, quando
 * recebe bytes, o parser decide a codificação como manda o XML 1.0 (§4.3.3 e
 * Apêndice F):
 *
 * 1. BOM UTF-8 (EF BB BF) ⇒ UTF-8;
 * 2. BOM UTF-16 ⇒ erro (não suportado);
 * 3. pseudo-atributo `encoding` da declaração `<?xml ...?>`;
 * 4. sem declaração de codificação ⇒ UTF-8 (padrão do XML).
 *
 * São aceitos UTF-8 (decodificação estrita: byte inválido é erro),
 * ISO-8859-1 e windows-1252. Qualquer outra codificação lança `ParseError`
 * citando o nome declarado.
 */
import { ParseError } from './xml';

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

/** ISO-8859-1 exato: cada byte é o code point de mesmo valor. */
function decodificaLatin1(bytes: Uint8Array): string {
  // O rótulo "iso-8859-1" do TextDecoder (WHATWG) decodifica como
  // windows-1252; aqui a conversão é literal, byte a byte.
  let texto = '';
  const BLOCO = 0x2000;
  for (let i = 0; i < bytes.length; i += BLOCO) {
    texto += String.fromCharCode(...bytes.subarray(i, i + BLOCO));
  }
  return texto;
}

/**
 * Converte a entrada dos parsers em texto. Strings passam sem alteração.
 *
 * @throws ParseError para BOM UTF-16, codificação não suportada ou UTF-8 inválido.
 */
export function decodificaXml(entrada: EntradaXml): string {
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
  if (ROTULOS_LATIN1.has(rotulo)) return decodificaLatin1(bytes);
  if (ROTULOS_WINDOWS1252.has(rotulo)) return new TextDecoder('windows-1252').decode(bytes);
  throw new ParseError(
    `Codificação "${declarada}" não suportada: use UTF-8, ISO-8859-1 ou windows-1252.`,
    'encoding',
  );
}
