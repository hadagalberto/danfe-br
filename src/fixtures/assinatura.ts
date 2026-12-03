/**
 * Assinatura XMLDSig **sintética** da fábrica de fixtures.
 *
 * O XSD oficial exige `ds:Signature` em `NFe` (tipo `TNFe`) e em `evento`
 * (tipo `TEvento`), então um XML sem assinatura não é válido no esquema.
 * Esta assinatura segue o padrão do MOC 7.0 (Anexo I, "Padrão de
 * Assinatura Digital"): XMLDSig enveloped, `Reference` ao `Id` do grupo
 * assinado, transformações enveloped + C14N 20010315, digest SHA-1 e
 * assinatura RSA-SHA1 (PKCS#1 v1.5), com o certificado em `X509Certificate`.
 *
 * **A chave e o certificado são de teste e públicos** (os mesmos de
 * `tests/fixtures/signature/`, autoassinados, CN "danfe-br test signer"):
 * a assinatura é criptograficamente válida, mas não tem valor jurídico — não
 * é ICP-Brasil e qualquer um pode reproduzi-la. Serve apenas para que os
 * fixtures passem no XSD e exercitem `verificaAssinaturaNFe`.
 *
 * Tudo em TypeScript puro (sem `node:crypto`), para o subpath
 * `danfe-br/fixtures` continuar funcionando no navegador.
 */
import { encodeBase64 } from '../signature/base64';
import { canonicalizaElemento } from '../signature/c14n';
import { bigintParaBytes, bytesParaBigInt, modPow } from '../signature/rsa';
import { sha1 } from '../signature/sha1';
import { atributo, lerXml, procuraElemento } from '../signature/xml-reader';

const MODULO_HEX =
  'b1a734cc4b98868ebf0e285d18d005d4f6f5d3c1528b982b499e417c0f1329ed' +
  'c341e0645e242cc505bfe0527b80ab855c5e9d5769613af88b489a3df86940cf' +
  '4ab2d9828cefb716dcb17bd54d996cdb58a7feb21125ef99ca52ca9a1045edc1' +
  '6a2be9fa7f721d0927f5eb4dca27e2fd5bd30ae94bc8442e447bfe3f36264e56' +
  'e4eebe8193f8546e3729866dc4c679e71c57601d603cea297428e6d63273d949' +
  '766f797b2ee06ad431ce384b1feeca490c4cc9826dc398480ea4fb5579678ac9' +
  'bb1d78c4912ceca9ec1df07e87ad7e08a147f78f05c22190ce572dfbd58ae068' +
  'f5efc46ee51478743aab6583c9a4166b9ef2e1386a8fd0165e7ba15d00c4af97';

const EXPOENTE_PRIVADO_HEX =
  '18acfff16c82a81605c5a2a7a3bda941b677d8ccde79534e97f02a6a5ff1aa7e' +
  '4303d076407947daa9fcc7dccd18c73a43e5447792c4959b5645645f3d34e972' +
  'a18e8c15cd1bb2d3b31dd7f47dcdd4c7f6dd86cc1703acef30a2255016f88f98' +
  'b0f59e8f53ca76ec01a7efe223353d1b31f8f3680a45abeabd4a77bb31fb4a20' +
  '1e54ba4bbb303edf8f4a2ef43d80334cedf3db2a736af5d83261edf4f04872ba' +
  '1c921e09d84fcea9b0e13c0fed0209c9b3265ca66228d4714ef5a19d12a38eae' +
  'fa7666788008948153582bde773d8b18841e05a584af3019b0d03c048eff3d35' +
  '4f56f0e70c37b1b506917413c22310c9bbc3d937d4f0df1f0942dda411dee3d9';

const CERTIFICADO_BASE64 =
  'MIID2zCCAsOgAwIBAgIUHFqDkWkae2rjlNoP3GDGPpTncZ0wDQYJKoZIhvcNAQELBQAwfDELMAkG' +
  'A1UEBhMCQlIxEjAQBgNVBAgMCVNhbyBQYXVsbzESMBAGA1UEBwwJU2FvIFBhdWxvMRYwFAYDVQQK' +
  'DA1kYW5mZS1iciB0ZXN0MQ4wDAYDVQQLDAVUZXN0czEdMBsGA1UEAwwUZGFuZmUtYnIgdGVzdCBz' +
  'aWduZXIwIBcNMjYxMTIwMTUyNTE1WhgPMjEyNjEwMjcxNTI1MTVaMHwxCzAJBgNVBAYTAkJSMRIw' +
  'EAYDVQQIDAlTYW8gUGF1bG8xEjAQBgNVBAcMCVNhbyBQYXVsbzEWMBQGA1UECgwNZGFuZmUtYnIg' +
  'dGVzdDEOMAwGA1UECwwFVGVzdHMxHTAbBgNVBAMMFGRhbmZlLWJyIHRlc3Qgc2lnbmVyMIIBIjAN' +
  'BgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsac0zEuYho6/DihdGNAF1Pb108FSi5grSZ5BfA8T' +
  'Ke3DQeBkXiQsxQW/4FJ7gKuFXF6dV2lhOviLSJo9+GlAz0qy2YKM77cW3LF71U2ZbNtYp/6yESXv' +
  'mcpSypoQRe3Baivp+n9yHQkn9etNyifi/VvTCulLyEQuRHv+PzYmTlbk7r6Bk/hUbjcphm3Exnnn' +
  'HFdgHWA86il0KObWMnPZSXZveXsu4GrUMc44Sx/uykkMTMmCbcOYSA6k+1V5Z4rJux14xJEs7Kns' +
  'HfB+h61+CKFH948FwiGQzlct+9WK4Gj178Ru5RR4dDqrZYPJpBZrnvLhOGqP0BZee6FdAMSvlwID' +
  'AQABo1MwUTAdBgNVHQ4EFgQUriVhTeTttIp4D/+trfuVCgDhkI8wHwYDVR0jBBgwFoAUriVhTeTt' +
  'tIp4D/+trfuVCgDhkI8wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAIiy+I4dk' +
  'tgayputkZvkRQAvweyp2fyosQpLD6ijRZCdIMtjd/WQyWF6hlsJe8mXclewrinR5gjr4Ks+01lMo' +
  'B545DoS5mvTu+bkEJeB1XFPwTdegxtHKyMBXuwt1wKwghZ3cMgI52suqcfSDaGivvS7fzYP064d2' +
  'X+He3RONsyjHEQd1UrGKxlNMDIU1pOn28aAMdkWA0MCtANF5SAAy/K2PuvKkqZMwkX0Uh6qdFr3F' +
  'UFho+lpAw/deQSZ54vUcpfoNKc/8P8vUKkXaWaBAEuofRyLMbli1kp6KOVUqRwvNricqfdk+oeNw' +
  'spqEpm+fOgOgvVNFX1B6pioTkifv3A==';

const URI_DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const ALG_C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';

/** DigestInfo DER do SHA-1 (RFC 8017, §9.2, nota 1). */
const PREFIXO_DIGESTINFO_SHA1 = [
  0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14,
];

let chave: { n: bigint; d: bigint; k: number } | undefined;

function chavePrivada(): { n: bigint; d: bigint; k: number } {
  chave ??= {
    n: BigInt(`0x${MODULO_HEX}`),
    d: BigInt(`0x${EXPOENTE_PRIVADO_HEX}`),
    k: MODULO_HEX.length / 2,
  };
  return chave;
}

/** Hex dos parâmetros embutidos — exportado só para o teste que os confere com key.pem. */
export const PARAMETROS_CHAVE_TESTE = Object.freeze({
  moduloHex: MODULO_HEX,
  expoentePrivadoHex: EXPOENTE_PRIVADO_HEX,
  certificadoBase64: CERTIFICADO_BASE64,
});

const utf8 = new TextEncoder();

/** RSASSA-PKCS1-v1_5 com SHA-1 (RFC 8017, §8.2.1 e EMSA-PKCS1-v1_5, §9.2). */
function assinaRsaSha1(mensagem: Uint8Array): Uint8Array {
  const { n, d, k } = chavePrivada();
  const t = [...PREFIXO_DIGESTINFO_SHA1, ...sha1(mensagem)];
  const em = new Uint8Array(k);
  em[0] = 0x00;
  em[1] = 0x01;
  em.fill(0xff, 2, k - t.length - 1);
  em[k - t.length - 1] = 0x00;
  em.set(t, k - t.length);
  return bigintParaBytes(modPow(bytesParaBigInt(em), d, n), k);
}

function signedInfo(id: string, digest: string): string {
  return (
    `<SignedInfo xmlns="${URI_DSIG}">` +
    `<CanonicalizationMethod Algorithm="${ALG_C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${URI_DSIG}rsa-sha1"></SignatureMethod>` +
    `<Reference URI="#${id}">` +
    `<Transforms>` +
    `<Transform Algorithm="${URI_DSIG}enveloped-signature"></Transform>` +
    `<Transform Algorithm="${ALG_C14N}"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="${URI_DSIG}sha1"></DigestMethod>` +
    `<DigestValue>${digest}</DigestValue>` +
    `</Reference>` +
    `</SignedInfo>`
  );
}

/**
 * Assina o elemento `grupo` (ex.: `infNFe`, `infEvento`) do XML e insere o
 * `Signature` como último filho de `pai` (ex.: `NFe`, `evento`) — no caso da
 * NFC-e, depois do `infNFeSupl`, como manda a ordem do tipo `TNFe`.
 * Devolve o XML assinado e o `DigestValue` (base64), que o protocolo de
 * autorização repete em `digVal`.
 */
export function assinaXmlSintetico(
  xml: string,
  grupo: 'infNFe' | 'infEvento',
  pai: 'NFe' | 'evento',
): { xml: string; digestValue: string } {
  const doc = lerXml(xml);
  const alvo = procuraElemento(doc.raiz, grupo);
  if (!alvo) throw new Error(`XML sem ${grupo} para assinar`);
  const id = atributo(alvo, 'Id');
  if (!id) throw new Error(`${grupo} sem atributo Id`);

  // Digest do grupo canonicalizado no contexto do documento (C14N inclusivo
  // herda o xmlns do ancestral); a Signature ainda não existe, então a
  // transformação enveloped não remove nada.
  const digestValue = encodeBase64(sha1(utf8.encode(canonicalizaElemento(alvo))));

  // SignedInfo é emitido já na forma canônica (atributos em ordem, tags de
  // fechamento explícitas, sem espaços entre elementos), com o xmlns do dsig
  // que herda do `Signature` — os bytes assinados são exatamente estes.
  const si = signedInfo(id, digestValue);
  const siCanonico = canonicalizaElemento(lerXml(si).raiz);
  const assinatura = encodeBase64(assinaRsaSha1(utf8.encode(siCanonico)));

  const bloco =
    `<Signature xmlns="${URI_DSIG}">` +
    si.replace(` xmlns="${URI_DSIG}"`, '') +
    `<SignatureValue>${assinatura}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${CERTIFICADO_BASE64}</X509Certificate></X509Data></KeyInfo>` +
    `</Signature>`;

  const fim = xml.indexOf(`</${pai}>`);
  if (fim < 0) throw new Error(`XML sem </${pai}>`);
  const inicioLinha = xml.lastIndexOf('\n', fim - 1) + 1;
  const antes = xml.slice(inicioLinha, fim);
  // XML indentado (saída da fábrica): Signature numa linha própria, um nível
  // abaixo do pai. XML numa linha só: inserção direta antes do fechamento.
  const assinado = /^[ \t]*$/.test(antes)
    ? `${xml.slice(0, inicioLinha)}${antes}  ${bloco}\n${xml.slice(inicioLinha)}`
    : `${xml.slice(0, fim)}${bloco}${xml.slice(fim)}`;
  return { xml: assinado, digestValue };
}
