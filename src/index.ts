/**
 * danfe-br — parser, validador e renderizador de DANFE/DANFE NFC-e.
 *
 * Marco 1 (modelo + parser + validação):
 * - `parseNFe(xml)` — `nfeProc`/`NFe` → modelo tipado (`NFeProc`);
 * - `parseEventoNFe(xml)` — `procEventoNFe`/`procEventoCancNFe`/`procCCeNFe`
 *   → modelo tipado de evento (cancelamento e CC-e);
 * - `validateNFe(model)` — chave de acesso (DV módulo 11 + consistência),
 *   CNPJ/CPF (numérico e alfanumérico), recomputação de totais e protocolo;
 * - tipos do modelo em `./model`;
 * - fábrica de fixtures em `danfe-br/fixtures`.
 *
 * Marco 2 (códigos de barras + assinatura):
 * - `encodeCode128(texto)` — Code 128 com Code C e fallback em Code B;
 * - `encodeQrCode(dados, opcoes)` — QR Code modo byte, versões 1–40, EC M;
 * - `verificaAssinaturaNFe(xml)` — verificação XMLDSig do `infNFe` (C14N,
 *   SHA-1, RSA-SHA1, X.509), que reporta falhas sem lançar.
 */
import type * as RenderRetrato from './render/danfe-retrato';
import type * as RenderPaisagem from './render/danfe-paisagem';
import type * as RenderNfce from './render/danfe-nfce';
import type * as RenderEvento from './render/evento';

export { parseNFe } from './parse/nfe';
export { parseEventoNFe, eventosDeLote } from './parse/evento';
export { ParseError } from './parse/xml';
export type { EntradaXml } from './parse/codificacao';
export { validateNFe, type ResultadoValidacaoNFe } from './validate/validate';
export type { ProblemaValidacao, SeveridadeValidacao } from './model/comum';
export type { SituacaoProtocolo } from './validate/protocolo';
export { analisaProtocolo, CSTAT_AUTORIZADO, CSTAT_DENEGADO } from './validate/protocolo';
export {
  chaveAcessoValida,
  digitoVerificadorChave,
  digitoVerificadorModulo11,
  montaChaveDeAcesso,
  formatoChaveAcessoValido,
} from './validate/chave';
export { cnpjValido, cpfValido } from './validate/documentos';
export { validaChaveNFe, chaveEsperada, aammDeDhEmi } from './validate/chave';
export { validaDocumentos, calculaDvCnpj, calculaDvCpf } from './validate/documentos';

// Hook opcional de validação XSD (SPEC — sem libxml nativo no núcleo)
export { ESQUEMAS_XSD, detectaEsquemaXsd, validaXsd, validaNFeComXsd } from './validate/xsd';
export type {
  EsquemaXsd,
  RaizDocumentoXsd,
  ProblemaValidadorXsd,
  ResultadoValidadorXsd,
  ValidadorXsd,
  ResultadoValidacaoXsd,
  ResultadoValidacaoComXsd,
} from './validate/xsd';
export {
  validaTotais,
  validaItens,
  TOLERANCIA_ITEM_CENTAVOS,
  TOLERANCIA_VNF_CENTAVOS,
} from './validate/totais';
export type {
  NFe,
  NFeProc,
  ProtNFe,
  Ide,
  Emit,
  Dest,
  Det,
  Prod,
  Imposto,
  Icms,
  Total,
  Transp,
  Cobr,
  Pag,
  InfAdic,
  InfRespTec,
  InfNFeSupl,
} from './model/nfe';
export type { ProcEventoNFe, DetEventoCancelamento, DetEventoCce } from './model/evento';
export { TP_EVENTO_CANCELAMENTO, TP_EVENTO_CCE } from './model/evento';
export { CODIGOS_UF } from './model/comum';

// Marco 2 — códigos de barras (ISO/IEC 15417 e ISO/IEC 18004)
export { encodeCode128, ZONA_SILENCIO_CODE128 } from './barcode/code128';
export type { CodigoBarrasCode128 } from './barcode/code128';
export { encodeQrCode } from './qrcode/qrcode';
export type { OpcoesQrCode, QrCodeSimbolo } from './qrcode/qrcode';
export type { NivelCorrecao } from './qrcode/tabelas';

// Marco 2 — verificação da assinatura XMLDSig do infNFe
export {
  verificaAssinaturaNFe,
  URI_XMLDSIG,
  ALG_RSA_SHA1,
  ALG_SHA1,
  ALG_C14N,
} from './signature/verify';
export type { DetalhesAssinatura, ResultadoVerificacaoAssinatura } from './signature/verify';

// Utilitários de baixo nível (testes vetoriais e integrações avançadas)
export { canonicalizaElemento } from './signature/c14n';
export type { OpcoesC14n } from './signature/c14n';
export { sha1, SHA1_BYTES } from './signature/sha1';
export { encodeBase64, decodeBase64 } from './signature/base64';
export { verificaRsaSha1Pkcs1v15, modPow, bytesParaBigInt, bigintParaBytes } from './signature/rsa';
export type { ChaveRsaPublica } from './signature/rsa';
export { extraiChavePublicaRsa, certificadoPemParaDer, bitsModulo } from './signature/x509';
export {
  lerXml,
  procuraElemento,
  listaElementos,
  textoDe,
  atributo,
  ErroXml,
} from './signature/xml-reader';
export type {
  AtributoXml,
  DocumentoXml,
  NoElemento,
  NoTexto,
  NoPi,
  NoXml,
} from './signature/xml-reader';

// Marco 3 — renderização do DANFE retrato (MOC 7.0 — Anexo II)
//
// Os renderizadores são carregados sob demanda (`import()`): `pdf-lib` e
// `@pdf-lib/fontkit` (~1,4 MB minificados) só entram no bundle de quem usa
// um deles. Quem importa apenas o parser ou os validadores não os carrega.
// As assinaturas (e a documentação) são as das funções originais.
export const renderDanfe: typeof RenderRetrato.renderDanfe = async (...args) =>
  (await import('./render/danfe-retrato')).renderDanfe(...args);
export type { OpcoesRenderDanfe } from './render/danfe-retrato';
export type { AvisoRenderizacao, OnAviso } from './render/glifos';
export { FONTE_MINIMA, LAYOUT_RETRATO, PAGINA, PT_POR_CM, COLUNAS_PRODUTO } from './render/layout';
export type { Caixa, ColunaProduto } from './render/layout';

// Marco 4 — DANFE paisagem, NFC-e, ESC/POS e eventos
export const renderDanfePaisagem: typeof RenderPaisagem.renderDanfePaisagem = async (...args) =>
  (await import('./render/danfe-paisagem')).renderDanfePaisagem(...args);
export const renderDanfeNfce: typeof RenderNfce.renderDanfeNfce = async (...args) =>
  (await import('./render/danfe-nfce')).renderDanfeNfce(...args);
export type { OpcoesRenderDanfeNfce } from './render/danfe-nfce';
export { toEscPos, colunasPapel, codificaPc860 } from './render/escppos';
export type { OpcoesEscPos } from './render/escppos';
export const renderEvento: typeof RenderEvento.renderEvento = async (...args) =>
  (await import('./render/evento')).renderEvento(...args);
export type { OpcoesRenderEvento } from './render/evento';
export { conteudoNfce, nomePagamento } from './render/nfce-conteudo';
export type { ConteudoNfce, LinhaItemNfce } from './render/nfce-conteudo';
export {
  ALTURA_PAGINA_PAISAGEM_PT,
  LAYOUT_PAISAGEM,
  PAGINA_PAISAGEM,
  COLUNAS_PRODUTO_PAISAGEM,
} from './render/layout-paisagem';
export type { ColunaProdutoPaisagem } from './render/layout-paisagem';
