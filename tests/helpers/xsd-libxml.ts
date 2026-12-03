/**
 * Validação XSD real (libxml2 compilado para WebAssembly, `xmllint-wasm`)
 * contra os esquemas oficiais vendados em `schemas/`. Usado pelos testes que
 * exigem que o corpus e a fábrica gerem XML válido no leiaute oficial.
 *
 * O oráculo é o XSD publicado pela SEFAZ (ver schemas/README.md); o motor é o
 * libxml2 — o mesmo do `xmllint` e do `lxml`, usado na revisão independente.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { validateXML } from 'xmllint-wasm';

export const DIR_RAIZ_REPO = join(import.meta.dirname, '..', '..');

/** XSD de entrada da NF-e com os grupos da Reforma Tributária (PL_010b). */
export const XSD_NFE_RTC = 'schemas/PL_010b_NT2025_002_v1.30_RTC/nfe_v4.00.xsd';

export interface DocumentoXsd {
  /** Nome usado nas mensagens de erro (deve ser único no lote). */
  nome: string;
  conteudo: string;
}

export interface ErroXsd {
  documento: string;
  linha: number | undefined;
  mensagem: string;
}

const cachePasta = new Map<string, { fileName: string; contents: string }[]>();

function xsdsDaPasta(pasta: string): { fileName: string; contents: string }[] {
  let lista = cachePasta.get(pasta);
  if (!lista) {
    lista = readdirSync(pasta)
      .filter((nome) => nome.endsWith('.xsd'))
      .sort()
      .map((nome) => ({ fileName: nome, contents: readFileSync(join(pasta, nome), 'utf8') }));
    cachePasta.set(pasta, lista);
  }
  return lista;
}

/**
 * Valida um lote de documentos contra um XSD (caminho relativo à raiz do
 * repositório). Devolve a lista de erros (vazia = todos válidos).
 */
export async function validaLoteXsd(
  documentos: readonly DocumentoXsd[],
  arquivoXsd: string,
): Promise<ErroXsd[]> {
  if (documentos.length === 0) return [];
  const caminho = join(DIR_RAIZ_REPO, arquivoXsd);
  const pasta = dirname(caminho);
  const principal = caminho.slice(pasta.length + 1);
  const preload = xsdsDaPasta(pasta);
  const { valid, errors, rawOutput } = await validateXML({
    xml: documentos.map((d) => ({ fileName: d.nome, contents: d.conteudo })),
    schema: preload.find((p) => p.fileName === principal) ?? {
      fileName: principal,
      contents: readFileSync(caminho, 'utf8'),
    },
    preload,
  });
  const erros = errors.map((e) => ({
    documento: e.loc?.fileName ?? '?',
    linha: e.loc?.lineNumber,
    mensagem: e.message,
  }));
  if (!valid && erros.length === 0) {
    erros.push({ documento: '?', linha: undefined, mensagem: rawOutput.slice(0, 500) });
  }
  return erros;
}

/**
 * Extrai o elemento `<NFe>` de um `nfeProc` (o PL_010b só publica
 * `nfe_v4.00.xsd`, sem `procNFe`). Mantém a declaração de namespace.
 */
export function extraiNFe(xml: string): string {
  const inicio = xml.indexOf('<NFe ');
  const fim = xml.indexOf('</NFe>');
  if (inicio < 0 || fim < 0) throw new Error('XML sem elemento <NFe>');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${xml.slice(inicio, fim + '</NFe>'.length)}`;
}
