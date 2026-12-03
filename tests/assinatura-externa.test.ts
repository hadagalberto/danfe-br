/**
 * Oráculo independente para o verificador XMLDSig: os arquivos
 * `tests/fixtures/signature/signxml-*.xml` foram assinados pelo `signxml`
 * (Python, C14N do libxml2) — e conferidos pelo `XMLVerifier` do próprio
 * signxml — com o script registrado em tests/fixtures/signature/README.md.
 * Nada aqui passa pelo canonicalizador ou pelo assinador desta biblioteca.
 *
 * - arquivo íntegro: `valido === true`;
 * - um caractere de `<xProd>` alterado: o digest deixa de conferir, mas a
 *   assinatura do `SignedInfo` (que não mudou) continua válida;
 * - um caractere de `<SignatureValue>` alterado: a assinatura deixa de
 *   conferir, mas o digest do `infNFe` (que não mudou) continua válido.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verificaAssinaturaNFe } from '../src/signature/verify';

const ARQUIVOS = [
  'signxml-nfe-cst-00.xml',
  'signxml-nfe-duplicatas.xml',
  'signxml-nfce-anonima.xml',
  'signxml-sped-da-nfe-rtc-completa.xml',
] as const;

/** Troca o primeiro caractere alfanumérico após `abertura` por outro diferente. */
function adulteraApos(xml: string, abertura: string): string {
  const inicio = xml.indexOf(abertura);
  expect(inicio, abertura).toBeGreaterThanOrEqual(0);
  let i = inicio + abertura.length;
  while (!/[A-Za-z0-9]/.test(xml[i]!)) i++;
  const original = xml[i]!;
  const novo = original === 'A' ? 'B' : 'A';
  const adulterado = xml.slice(0, i) + novo + xml.slice(i + 1);
  expect(adulterado).not.toBe(xml);
  return adulterado;
}

for (const arquivo of ARQUIVOS) {
  const xml = readFileSync(resolve('tests/fixtures/signature', arquivo), 'utf8');

  describe(`${arquivo} (assinado pelo signxml)`, () => {
    it('é um NF-e assinado com Signature como último filho de NFe', () => {
      expect(xml).toMatch(/<Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/);
      expect(xml).toMatch(/<\/Signature>\s*<\/NFe>/);
      const id = /<infNFe[^>]*Id="(NFe[0-9A-Z]{44})"/.exec(xml)![1]!;
      expect(xml).toContain(`<Reference URI="#${id}">`);
    });

    it('arquivo íntegro: valido', () => {
      const r = verificaAssinaturaNFe(xml);
      expect(r.erros).toEqual([]);
      expect(r.valido).toBe(true);
      expect(r.detalhes.digestValido).toBe(true);
      expect(r.detalhes.assinaturaValida).toBe(true);
    });

    it('xProd adulterado: digest inválido, SignedInfo ainda assinado', () => {
      const r = verificaAssinaturaNFe(adulteraApos(xml, '<xProd>'));
      expect(r.valido).toBe(false);
      expect(r.detalhes.digestValido).toBe(false);
      expect(r.detalhes.assinaturaValida).toBe(true);
    });

    it('SignatureValue adulterado: assinatura inválida, digest ainda confere', () => {
      const r = verificaAssinaturaNFe(adulteraApos(xml, '<SignatureValue>'));
      expect(r.valido).toBe(false);
      expect(r.detalhes.assinaturaValida).toBe(false);
      expect(r.detalhes.digestValido).toBe(true);
    });
  });
}
