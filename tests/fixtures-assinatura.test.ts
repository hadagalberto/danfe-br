/**
 * Assinatura sintética da fábrica `danfe-br/fixtures` (revisão independente,
 * achado 2: o XSD exige `ds:Signature` em `NFe` e em `evento`).
 *
 * Oráculos independentes do código assinador (que é TypeScript puro):
 * - `node:crypto` lê `tests/fixtures/signature/key.pem` e confere que os
 *   parâmetros embutidos são os da chave de teste;
 * - `node:crypto` (`createVerify('RSA-SHA1')` com `cert.pem`) verifica a
 *   `SignatureValue` sobre o `SignedInfo` canônico, e `createHash('sha1')`
 *   confere o `DigestValue` sobre o grupo assinado canônico — o padrão do
 *   MOC 7.0 (Anexo I, assinatura digital: RSA-SHA1, C14N 20010315,
 *   enveloped).
 */
import { createHash, createPrivateKey, createVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assinaXmlSintetico, PARAMETROS_CHAVE_TESTE } from '../src/fixtures/assinatura';
import {
  eventoToXml,
  itemSintetico,
  montaEvento,
  montaNFe,
  montaNFeProc,
  nfeProcToXml,
  protNFeSintetico,
} from '../src/fixtures/factory';
import { TP_EVENTO_CANCELAMENTO } from '../src/model/evento';
import { canonicalizaElemento } from '../src/signature/c14n';
import { verificaAssinaturaNFe } from '../src/signature/verify';
import { lerXml, procuraElemento, textoDe } from '../src/signature/xml-reader';
import { CERT_PEM, certEmBase64, KEY_PEM } from './helpers/assinatura';

function hexDeBase64Url(valor: string): string {
  return Buffer.from(valor, 'base64url').toString('hex');
}

/** Confere digest e assinatura com node:crypto (implementação independente). */
function verificaComNodeCrypto(xml: string, grupo: string): void {
  const doc = lerXml(xml);
  const alvo = procuraElemento(doc.raiz, grupo)!;
  const digestEsperado = createHash('sha1')
    .update(Buffer.from(canonicalizaElemento(alvo), 'utf8'))
    .digest('base64');
  expect(textoDe(procuraElemento(doc.raiz, 'DigestValue')!)).toBe(digestEsperado);

  const signedInfo = procuraElemento(doc.raiz, 'SignedInfo')!;
  const verificador = createVerify('RSA-SHA1');
  verificador.update(Buffer.from(canonicalizaElemento(signedInfo), 'utf8'));
  const assinatura = textoDe(procuraElemento(doc.raiz, 'SignatureValue')!);
  expect(verificador.verify(CERT_PEM, assinatura, 'base64')).toBe(true);
}

describe('assinatura sintética da fábrica', () => {
  // Oráculo externo: os arquivos signxml-*.xml foram assinados pelo signxml
  // 5.4.0 (Python/lxml) com a mesma chave. RSA PKCS#1 v1.5 é determinística,
  // então reassinar o mesmo conteúdo tem de reproduzir os mesmos bytes.
  for (const nome of [
    'signxml-nfe-cst-00.xml',
    'signxml-nfe-duplicatas.xml',
    'signxml-nfce-anonima.xml',
    'signxml-sped-da-nfe-rtc-completa.xml',
  ]) {
    it(`reproduz DigestValue e SignatureValue do signxml — ${nome}`, () => {
      const assinado = readFileSync(
        join(import.meta.dirname, 'fixtures', 'signature', nome),
        'utf8',
      );
      const semAssinatura = assinado.replace(/<Signature[\s\S]*<\/Signature>\s*/, '');
      const nosso = assinaXmlSintetico(semAssinatura, 'infNFe', 'NFe').xml;
      const valor = (xml: string, tag: string) =>
        new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1]?.replace(/\s/g, '');
      expect(valor(nosso, 'DigestValue')).toBe(valor(assinado, 'DigestValue'));
      expect(valor(nosso, 'SignatureValue')).toBe(valor(assinado, 'SignatureValue'));
    });
  }

  it('os parâmetros embutidos são os da chave e do certificado de teste', () => {
    const jwk = createPrivateKey(KEY_PEM).export({ format: 'jwk' });
    expect(PARAMETROS_CHAVE_TESTE.moduloHex).toBe(hexDeBase64Url(jwk.n!));
    expect(PARAMETROS_CHAVE_TESTE.expoentePrivadoHex).toBe(hexDeBase64Url(jwk.d!));
    expect(PARAMETROS_CHAVE_TESTE.certificadoBase64).toBe(certEmBase64());
  });

  const nfe = montaNFe({
    seed: 'assinatura:fabrica',
    itens: [
      itemSintetico({
        seed: 'assinatura:fabrica:1',
        icms: { grupo: 'ICMS00', orig: 0, cst: '00', modBC: 3, vBC: 0, pICMS: 18, vICMS: 0 },
      }),
    ],
  });
  const xml = nfeProcToXml(montaNFeProc(nfe, protNFeSintetico(nfe)));

  it('nfeProcToXml assina o infNFe: node:crypto confere digest e RSA-SHA1', () => {
    expect(xml).toContain(`<Reference URI="#NFe${nfe.chave}">`);
    verificaComNodeCrypto(xml, 'infNFe');
  });

  it('o verificador da biblioteca aceita a assinatura e rejeita adulteração', () => {
    expect(verificaAssinaturaNFe(xml).valido).toBe(true);
    const adulterado = xml.replace(/<vNF>([0-9.]+)<\/vNF>/, '<vNF>0.01</vNF>');
    expect(adulterado).not.toBe(xml);
    expect(verificaAssinaturaNFe(adulterado).valido).toBe(false);
  });

  it('o Signature fica depois do infNFeSupl na NFC-e (ordem do tipo TNFe)', () => {
    const nfce = readFileSync(join(import.meta.dirname, 'fixtures', 'nfce-anonima.xml'), 'utf8');
    expect(nfce.indexOf('</infNFeSupl>')).toBeGreaterThan(0);
    expect(nfce.indexOf('<Signature')).toBeGreaterThan(nfce.indexOf('</infNFeSupl>'));
    verificaComNodeCrypto(nfce, 'infNFe');
  });

  it('eventoToXml assina o infEvento do evento (não o do retEvento)', () => {
    const evento = eventoToXml(
      montaEvento({
        seed: 'assinatura:evento',
        chNFe: nfe.chave,
        tpEvento: TP_EVENTO_CANCELAMENTO,
        cnpjAutor: nfe.emit.cnpj!,
        cancelamento: { nProt: '135260000000001', xJust: 'Cancelamento de teste da fabrica' },
      }),
    );
    const id = /<infEvento Id="(ID110111[0-9]+)">/.exec(evento)?.[1];
    expect(id).toBeDefined();
    expect(evento).toContain(`<Reference URI="#${id}">`);
    expect(evento.indexOf('<Signature')).toBeLessThan(evento.indexOf('</evento>'));
    verificaComNodeCrypto(evento, 'infEvento');
  });
});
