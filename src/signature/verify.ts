/**
 * Verificacao da assinatura XMLDSig do `infNFe` (perfil NF-e).
 *
 * O documento autorizado contem, como irmao do `infNFe`, um elemento
 * `Signature` (namespace `http://www.w3.org/2000/09/xmldsig#`) com:
 * - `SignedInfo` contendo `CanonicalizationMethod` (C14N 1.0 sem
 *   comentarios), `SignatureMethod` (rsa-sha1) e `Reference` ao `Id` do
 *   `infNFe`, com `DigestMethod` sha1 e `DigestValue`;
 * - `SignatureValue` — a assinatura RSA-SHA1 do `SignedInfo` canonico;
 * - `KeyInfo/X509Data/X509Certificate` — o certificado do emissor.
 *
 * Fluxo verificado (XML Signature Core, W3C Recommendation 12/04/2002,
 * https://www.w3.org/TR/2002/REC-xmldsig-core-20020412 — consultado em
 * 20/11/2026; perfil NF-e conforme o MOC, padrões de assinatura digital):
 * 1. localizar `Signature`/`SignedInfo`/`Reference`/`X509Certificate`;
 * 2. validar algoritmos declarados (C14N inclusiva, SHA-1, RSA-SHA1);
 * 3. resolver a referencia interna (`#Id`) e conferir o `DigestValue` sobre
 *    a forma canonica do `infNFe` (com transform enveloped-signature, que
 *    e inofensiva porque o `Signature` esta fora do subconjunto);
 * 4. verificar `SignatureValue` com a chave publica extraida do X.509 sobre
 *    o `SignedInfo` canonico.
 *
 * A funcao **reporta, nunca lanca** para assinaturas invalidas: qualquer
 * falha vira uma entrada em `erros` e `valido: false`.
 */
import { decodeBase64, encodeBase64 } from './base64';
import { verificaXmlBemFormado } from '../parse/xml';
import { canonicalizaElemento } from './c14n';
import { verificaRsaSha1Pkcs1v15 } from './rsa';
import { sha1 } from './sha1';
import { lerXml, textoDe, type DocumentoXml, type NoElemento } from './xml-reader';
import { bitsModulo, extraiChavePublicaRsa } from './x509';

/** Namespace XMLDSig (W3C XML Signature Core). */
export const URI_XMLDSIG = 'http://www.w3.org/2000/09/xmldsig#';

/** URN do algoritmo RSA-SHA1 do XMLDSig. */
export const ALG_RSA_SHA1 = `${URI_XMLDSIG}rsa-sha1`;
/** URN do algoritmo de digest SHA-1 do XMLDSig. */
export const ALG_SHA1 = `${URI_XMLDSIG}sha1`;
/** URN da C14N 1.0 sem comentarios (perfil NF-e). */
export const ALG_C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ALG_ENVELOPED = `${URI_XMLDSIG}enveloped-signature`;
const URI_NFE = 'http://www.portalfiscal.inf.br/nfe';

function filhos(base: NoElemento, local?: string): NoElemento[] {
  return base.filhos.filter(
    (no): no is NoElemento => no.tipo === 'elemento' && (local === undefined || no.local === local),
  );
}

function filhoUnico(base: NoElemento, local: string, uri = URI_XMLDSIG): NoElemento | undefined {
  const candidatos = filhos(base, local);
  return candidatos.length === 1 && candidatos[0]?.uri === uri ? candidatos[0] : undefined;
}

function atributo(no: NoElemento, local: string): string | undefined {
  return no.atributos.find((a) => a.local === local && a.uri === undefined)?.valor;
}

function idUnico(no: NoElemento, id: string, alvo: NoElemento): boolean {
  if (no !== alvo && no.atributos.some((a) => ['Id', 'id'].includes(a.local) && a.valor === id)) {
    return false;
  }
  return filhos(no).every((filho) => idUnico(filho, id, alvo));
}

/** Detalhes da verificacao — preenchidos ate onde o documento permitir. */
export interface DetalhesAssinatura {
  /** URI da `Reference` (ex.: `#NFe3526...`). */
  uriReferencia?: string;
  /** Valor do atributo `Id` do elemento alvo da referencia. */
  idAlvo?: string;
  /** `DigestValue` declarado em Base64. */
  digestDeclarado?: string;
  /** SHA-1 da forma canonica do alvo, em Base64. */
  digestCalculado?: string;
  /** Os dois digests conferem? */
  digestValido?: boolean;
  /** URN do `SignatureMethod` declarado. */
  metodoAssinatura?: string;
  /** RSA-SHA1 do `SignedInfo` valido? */
  assinaturaValida?: boolean;
  /** Certificado X.509 encontrado e processado. */
  certificado: {
    presente: boolean;
    /** Bits do modulo RSA (ex.: 2048). */
    bitsModulo?: number;
  };
}

/** Resultado da verificacao — nunca lanca. */
export interface ResultadoVerificacaoAssinatura {
  valido: boolean;
  /** Lista de problemas encontrados (vazia quando `valido`). */
  erros: string[];
  detalhes: DetalhesAssinatura;
}

function resultados(erros: string[], detalhes: DetalhesAssinatura): ResultadoVerificacaoAssinatura {
  return { valido: erros.length === 0, erros, detalhes };
}

function mensagem(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * Verifica a assinatura XMLDSig contida em `xml`.
 *
 * @param xml documento `NFe`/`nfeProc` com o elemento `Signature`.
 * @returns relatorio com `valido`, `erros` e os detalhes de cada etapa.
 */
export function verificaAssinaturaNFe(xml: string): ResultadoVerificacaoAssinatura {
  const erros: string[] = [];
  const detalhes: DetalhesAssinatura = { certificado: { presente: false } };

  let documento: DocumentoXml;
  try {
    verificaXmlBemFormado(xml);
    documento = lerXml(xml);
  } catch (erro) {
    return resultados([`XML mal formado: ${mensagem(erro)}`], detalhes);
  }

  try {
    const raiz = documento.raiz;
    const nfe =
      raiz.uri === URI_NFE
        ? raiz.local === 'nfeProc'
          ? filhoUnico(raiz, 'NFe', URI_NFE)
          : raiz.local === 'NFe'
            ? raiz
            : undefined
        : undefined;
    const assinatura = nfe && filhoUnico(nfe, 'Signature');
    const alvo = nfe && filhoUnico(nfe, 'infNFe', URI_NFE);
    if (!assinatura || !alvo) {
      return resultados(['Esperado um infNFe e um Signature (XMLDSig) na mesma NFe.'], detalhes);
    }

    const signedInfo = filhoUnico(assinatura, 'SignedInfo');
    const signatureValueNo = filhoUnico(assinatura, 'SignatureValue');
    const keyInfo = filhoUnico(assinatura, 'KeyInfo');
    const x509Data = keyInfo && filhoUnico(keyInfo, 'X509Data');
    const x509No = x509Data && filhoUnico(x509Data, 'X509Certificate');
    if (!signedInfo) erros.push('SignedInfo ausente.');
    if (!signatureValueNo) erros.push('SignatureValue ausente.');
    if (!x509No) erros.push('X509Certificate ausente.');

    verificaAlgoritmos(signedInfo, erros);

    if (x509No && signatureValueNo && signedInfo) {
      verificaAssinaturaValue(x509No, signatureValueNo, signedInfo, detalhes, erros);
    }
    if (signedInfo) {
      verificaReferencia(raiz, alvo, signedInfo, detalhes, erros);
    }
  } catch (erro) {
    erros.push(`Falha na verificacao: ${mensagem(erro)}`);
  }

  return resultados(erros, detalhes);
}

/** Confere os URNs de algoritmos declarados no `SignedInfo`. */
function verificaAlgoritmos(signedInfo: NoElemento | undefined, erros: string[]): void {
  if (!signedInfo) return;

  const c14n = filhoUnico(signedInfo, 'CanonicalizationMethod');
  const algoritmoC14n = c14n ? atributo(c14n, 'Algorithm') : undefined;
  if (algoritmoC14n !== ALG_C14N) {
    erros.push(
      `CanonicalizationMethod nao suportado: ${algoritmoC14n ?? 'ausente'} ` +
        `(esperado C14N 1.0 sem comentarios, ${ALG_C14N}).`,
    );
  }

  const metodo = filhoUnico(signedInfo, 'SignatureMethod');
  const algoritmoAssinatura = metodo ? atributo(metodo, 'Algorithm') : undefined;
  if (algoritmoAssinatura !== ALG_RSA_SHA1) {
    erros.push(
      `SignatureMethod nao suportado: ${algoritmoAssinatura ?? 'ausente'} ` +
        `(esperado ${ALG_RSA_SHA1}).`,
    );
  }
}

/** Verifica `SignatureValue` com a chave publica do certificado X.509. */
function verificaAssinaturaValue(
  x509No: NoElemento,
  signatureValueNo: NoElemento,
  signedInfo: NoElemento,
  detalhes: DetalhesAssinatura,
  erros: string[],
): void {
  detalhes.certificado.presente = true;
  try {
    const certificado = textoDe(x509No);
    if (certificado.length > 96 * 1024) throw new Error('X509Certificate excede 96 Ki caracteres.');
    const certificadoDer = decodeBase64(certificado);
    const chave = extraiChavePublicaRsa(certificadoDer);
    detalhes.certificado.bitsModulo = bitsModulo(chave);

    const valorAssinatura = textoDe(signatureValueNo);
    if (valorAssinatura.length > 4 * 1024)
      throw new Error('SignatureValue excede 4 Ki caracteres.');
    const assinatura = decodeBase64(valorAssinatura);
    const canonico = canonicalizaElemento(signedInfo);
    const resumo = sha1(new TextEncoder().encode(canonico));
    detalhes.assinaturaValida = verificaRsaSha1Pkcs1v15(assinatura, resumo, chave);
    if (!detalhes.assinaturaValida) {
      erros.push('SignatureValue invalido: RSA-SHA1 do SignedInfo nao confere.');
    }
  } catch (erro) {
    erros.push(`Falha ao verificar SignatureValue: ${mensagem(erro)}`);
  }
}

/** Confere o digest da `Reference` contra a forma canonica do elemento alvo. */
function verificaReferencia(
  raiz: NoElemento,
  alvo: NoElemento,
  signedInfo: NoElemento,
  detalhes: DetalhesAssinatura,
  erros: string[],
): void {
  const reference = filhoUnico(signedInfo, 'Reference');
  if (!reference) {
    erros.push('Reference ausente no SignedInfo.');
    return;
  }

  detalhes.uriReferencia = atributo(reference, 'URI');
  const transforms = filhoUnico(reference, 'Transforms');
  const etapas = transforms ? filhos(transforms) : [];
  if (
    etapas.length !== 2 ||
    !etapas.every(
      (etapa, i) =>
        etapa.local === 'Transform' &&
        etapa.uri === URI_XMLDSIG &&
        filhos(etapa).length === 0 &&
        atributo(etapa, 'Algorithm') === (i === 0 ? ALG_ENVELOPED : ALG_C14N),
    )
  ) {
    erros.push(
      'Transforms fora do perfil NF-e: esperados enveloped-signature e C14N 1.0, nessa ordem.',
    );
  }
  const digestMethod = filhoUnico(reference, 'DigestMethod');
  const algoritmoDigest = digestMethod ? atributo(digestMethod, 'Algorithm') : undefined;
  if (algoritmoDigest !== ALG_SHA1) {
    erros.push(
      `DigestMethod nao suportado: ${algoritmoDigest ?? 'ausente'} (esperado ${ALG_SHA1}).`,
    );
  }

  const digestValueNo = filhoUnico(reference, 'DigestValue');
  if (!digestValueNo) {
    erros.push('DigestValue ausente na Reference.');
    return;
  }

  try {
    detalhes.digestDeclarado = textoDe(digestValueNo).replace(/\s+/g, '');
    const id = atributo(alvo, 'Id');
    if (!id?.startsWith('NFe') || detalhes.uriReferencia !== `#${id}` || !idUnico(raiz, id, alvo)) {
      erros.push(`Referencia nao resolvida: ${detalhes.uriReferencia ?? 'URI ausente'}.`);
      return;
    }
    detalhes.idAlvo = id;

    // A transformação enveloped retira somente a Signature que a contém.
    // Ela é irmã do alvo, portanto o subconjunto de infNFe fica intacto.
    const canonico = canonicalizaElemento(alvo);
    detalhes.digestCalculado = encodeBase64(sha1(new TextEncoder().encode(canonico)));
    detalhes.digestValido = detalhes.digestCalculado === detalhes.digestDeclarado;
    if (!detalhes.digestValido) {
      erros.push('DigestValue da Reference nao confere: conteudo do infNFe alterado.');
    }
  } catch (erro) {
    erros.push(`Falha ao verificar DigestValue: ${mensagem(erro)}`);
  }
}
