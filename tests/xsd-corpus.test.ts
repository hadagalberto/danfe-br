/**
 * Revisão independente, achado 2 — o corpus e a fábrica `danfe-br/fixtures`
 * devem gerar XML **válido no XSD oficial** vendado em `schemas/`.
 *
 * Oráculo: os XSDs publicados pela SEFAZ (PL 009q — NT 2025.001 v1.00 para a
 * NF-e/NFC-e; PL 010b — NT 2025.002-RTC v1.30 para os grupos IS/IBS/CBS;
 * pacotes de eventos v1.00). Motor: libxml2 via `xmllint-wasm`, já usado no
 * exemplo do README. O corpus versionado é idêntico à saída do gerador
 * (tests/corpus.test.ts, "regeneração determinística"), então validar os
 * arquivos valida o gerador; a saída padrão da fábrica é validada à parte.
 *
 * Controles negativos garantem que o validador realmente rejeita XML fora do
 * leiaute (um teste que sempre passa não prova nada).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  itemSintetico,
  montaNFe,
  montaNFeProc,
  nfeProcToXml,
  nfeToXml,
  protNFeSintetico,
} from '../src/fixtures/factory';
import { detectaEsquemaXsd } from '../src/validate/xsd';
import {
  extraiNFe,
  validaLoteXsd,
  XSD_NFE_RTC,
  type DocumentoXsd,
  type ErroXsd,
} from './helpers/xsd-libxml';

const DIR_FIXTURES = join(import.meta.dirname, 'fixtures');

/** Documento com grupos da Reforma Tributária (só existem no PL_010b). */
function ehRtc(xml: string): boolean {
  return /<(IBSCBS|IS|IBSCBSTot|ISTot)>/.test(xml);
}

/**
 * Agrupa os documentos por XSD aplicável e valida cada lote. NF-e com grupos
 * RTC: o PL_010b só publica `nfe_v4.00.xsd`, então o `<NFe>` é extraído do
 * `nfeProc` e validado nele.
 */
async function validaPorEsquema(documentos: readonly DocumentoXsd[]): Promise<ErroXsd[]> {
  const lotes = new Map<string, DocumentoXsd[]>();
  for (const doc of documentos) {
    let arquivo: string;
    let conteudo = doc.conteudo;
    if (ehRtc(doc.conteudo)) {
      arquivo = XSD_NFE_RTC;
      conteudo = extraiNFe(doc.conteudo);
    } else {
      const esquema = detectaEsquemaXsd(doc.conteudo);
      if (!esquema) throw new Error(`${doc.nome}: raiz sem XSD conhecido`);
      arquivo = esquema.arquivo;
    }
    const lote = lotes.get(arquivo) ?? [];
    lote.push({ nome: doc.nome, conteudo });
    lotes.set(arquivo, lote);
  }
  const erros: ErroXsd[] = [];
  for (const [arquivo, lote] of lotes) erros.push(...(await validaLoteXsd(lote, arquivo)));
  return erros;
}

function resumo(erros: readonly ErroXsd[]): string[] {
  return erros.map((e) => `${e.documento}:${e.linha ?? '?'} ${e.mensagem}`);
}

function lerFixture(nome: string): DocumentoXsd {
  return { nome, conteudo: readFileSync(join(DIR_FIXTURES, nome), 'utf8') };
}

/**
 * Única exceção nomeada. O fixture de CNPJ alfanumérico (NT 2025.001) tem
 * letras no CNPJ do emitente e, portanto, na chave de acesso. Nenhum XSD
 * vendado as aceita: `TCnpj` é `[0-9]{14}` no tiposBasico_v4.00.xsd do
 * PL 009q e do PL 010b, e `Id`/`chNFe` exigem `[0-9]{44}`. O fixture existe
 * para testar o renderizador e o validador estrutural com a regra da RFB
 * (DV por ASCII−48), não o XSD. Ele só pode falhar nesses três padrões —
 * qualquer outro erro de esquema nele continua reprovando o teste.
 */
const EXCECOES: Record<string, { motivo: string; padroesAceitos: RegExp }> = {
  'nfe-cnpj-alfanumerico.xml': {
    motivo: 'CNPJ alfanumérico: nenhum XSD vendado aceita letras em TCnpj/chave',
    padroesAceitos:
      /\[facet 'pattern'\] The value '[0-9A-Za-z]+' is not accepted by the pattern '(\[0-9\]\{14\}|NFe\[0-9\]\{44\}|\[0-9\]\{44\})'/,
  },
};

function semExcecoes(erros: readonly ErroXsd[]): ErroXsd[] {
  const porArquivo = new Map<string, ErroXsd[]>();
  for (const e of erros) {
    // libxml2 fecha cada documento inválido com "<arquivo> fails to validate"
    // (sem localização); ele acompanha os erros do próprio arquivo.
    const resumoFinal = /^(\S+) fails to validate/.exec(e.mensagem);
    const doc = e.documento === '?' && resumoFinal ? resumoFinal[1]! : e.documento;
    porArquivo.set(doc, [...(porArquivo.get(doc) ?? []), e]);
  }
  const restantes: ErroXsd[] = [];
  for (const [doc, lista] of porArquivo) {
    const excecao = EXCECOES[doc];
    const detalhes = lista.filter((e) => !e.mensagem.includes('fails to validate'));
    if (excecao && detalhes.every((e) => excecao.padroesAceitos.test(e.mensagem))) continue;
    restantes.push(...lista);
  }
  return restantes;
}

const CORPUS = readdirSync(DIR_FIXTURES)
  .filter((f) => f.endsWith('.xml'))
  .sort()
  .map(lerFixture);

describe('XSD oficial — corpus gerado (tests/fixtures/*.xml)', () => {
  it('o corpus não está vazio', () => {
    expect(CORPUS.length).toBeGreaterThan(40);
  });

  it('todo fixture gerado é válido no XSD vendado (exceto a exceção nomeada)', async () => {
    expect(resumo(semExcecoes(await validaPorEsquema(CORPUS)))).toEqual([]);
  }, 60_000);

  it('a exceção do CNPJ alfanumérico falha só nos padrões numéricos de CNPJ/chave', async () => {
    const erros = await validaPorEsquema(CORPUS.filter((d) => d.nome in EXCECOES));
    // Os três padrões: CNPJ do emitente, Id do infNFe e chNFe do protocolo.
    expect(erros.filter((e) => e.mensagem.includes('[facet')).length).toBe(3);
    expect(semExcecoes(erros)).toEqual([]);
  });
});

describe('XSD oficial — fábrica danfe-br/fixtures (saída padrão)', () => {
  const nfe = montaNFe({
    seed: 'xsd:fabrica',
    itens: [
      itemSintetico({
        seed: 'xsd:fabrica:1',
        icms: { grupo: 'ICMS00', orig: 0, cst: '00', modBC: 3, vBC: 0, pICMS: 18, vICMS: 0 },
      }),
      itemSintetico({
        seed: 'xsd:fabrica:2',
        icms: { grupo: 'ICMS00', orig: 0, cst: '00', modBC: 3, vBC: 0, pICMS: 12, vICMS: 0 },
      }),
    ],
  });

  it('montaNFeProc + nfeProcToXml gera nfeProc válido', async () => {
    const xml = nfeProcToXml(montaNFeProc(nfe, protNFeSintetico(nfe)));
    expect(resumo(await validaPorEsquema([{ nome: 'fabrica-proc.xml', conteudo: xml }]))).toEqual(
      [],
    );
  });

  it('nfeToXml gera NFe raiz válida', async () => {
    const xml = nfeToXml(nfe);
    expect(resumo(await validaPorEsquema([{ nome: 'fabrica-nfe.xml', conteudo: xml }]))).toEqual(
      [],
    );
  });
});

describe('XSD oficial — controles do validador', () => {
  const base = lerFixture('nfe-cst-00.xml');

  it('rejeita verProc acima de 20 caracteres (TVerProc: maxLength 20)', async () => {
    const mutado = base.conteudo.replace(
      /<verProc>[^<]*<\/verProc>/,
      '<verProc>versao-muito-longa-1234567</verProc>',
    );
    expect(mutado).not.toBe(base.conteudo);
    const erros = await validaPorEsquema([{ nome: 'mutado.xml', conteudo: mutado }]);
    expect(erros.some((e) => e.mensagem.includes('verProc'))).toBe(true);
  });

  it('rejeita NF-e sem a assinatura obrigatória (ds:Signature)', async () => {
    const mutado = base.conteudo.replace(/<Signature[\s\S]*<\/Signature>/, '');
    expect(mutado).not.toBe(base.conteudo);
    const erros = await validaPorEsquema([{ nome: 'sem-assinatura.xml', conteudo: mutado }]);
    expect(erros.length).toBeGreaterThan(0);
  });

  it('rejeita pICMSInter fora da enumeração (4.00, 7.00, 12.00)', async () => {
    const difal = lerFixture('nfe-difal.xml');
    const mutado = difal.conteudo.replace(
      /<pICMSInter>[^<]*<\/pICMSInter>/,
      '<pICMSInter>5.00</pICMSInter>',
    );
    expect(mutado).not.toBe(difal.conteudo);
    const erros = await validaPorEsquema([{ nome: 'difal-mutado.xml', conteudo: mutado }]);
    expect(erros.some((e) => e.mensagem.includes('pICMSInter'))).toBe(true);
  });

  it('aceita a NF-e de terceiros sped-da-nfe.xml (controle positivo externo)', async () => {
    // Arquivo de exemplo do projeto sped-da (nfephp-org), fora do nosso
    // gerador — prova que o validador aceita uma NF-e real no leiaute PL 009q.
    const externo = {
      nome: 'sped-da-nfe.xml',
      conteudo: readFileSync(join(DIR_FIXTURES, 'externos', 'sped-da-nfe.xml'), 'utf8'),
    };
    expect(resumo(await validaPorEsquema([externo]))).toEqual([]);
  });
});
