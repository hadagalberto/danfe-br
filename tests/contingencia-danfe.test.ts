/**
 * Campos variáveis do cabeçalho conforme a forma de emissão (MOC 7.0
 * Anexo II §3.1.2 e §3.9) — retrato e paisagem.
 *
 * Os valores esperados vêm do XML do fixture e da derivação manual abaixo,
 * nunca da saída do renderizador.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe } from '../src/render/danfe-retrato';
import { digitoVerificadorModulo11 } from '../src/validate/chave';
import { code128NaPagina } from './helpers/barras-pagina';
import { textoSimples } from './helpers/raster';

const XML_BASE = readFileSync(resolve('tests/fixtures/nfe-cst-00.xml'), 'utf8');

function comTpEmis(tpEmis: number) {
  return parseNFe(XML_BASE.replace('<tpEmis>1</tpEmis>', `<tpEmis>${tpEmis}</tpEmis>`));
}

const XJUST = 'Falha de comunicacao com a SEFAZ autorizadora desde as 11h';

/** XML em contingência com dhCont/xJust (B28a/B29, logo após verProc). */
function comContingencia(tpEmis: number) {
  return parseNFe(
    XML_BASE.replace('<tpEmis>1</tpEmis>', `<tpEmis>${tpEmis}</tpEmis>`).replace(
      /(<verProc>[^<]*<\/verProc>)/,
      `$1<dhCont>2026-01-10T11:05:30-03:00</dhCont><xJust>${XJUST}</xJust>`,
    ),
  );
}

const semEspacos = (texto: string) => texto.replace(/\s+/g, '');

/** Chave impressa: a do XML (`infNFe/@Id` sem o prefixo "NFe"). */
const CHAVE = /<infNFe[^>]*Id="NFe(\d{44})"/.exec(XML_BASE)![1]!;

/**
 * Código de barras adicional "Dados da NF-e" (MOC §3.9.2), calculado à mão
 * para o fixture `nfe-cst-00.xml` com `<tpEmis>5</tpEmis>`:
 *
 *   cUF    41              ← destinatário: enderDest/cMun 4106902 (PR)
 *   tpEmis 5               ← FS-DA
 *   CNPJ   12705551111470  ← dest/CNPJ
 *   vNF    00000000010899  ← vNF 108.99, sem ponto, 14 posições
 *   ICMSp  1               ← vICMS 180.00 > 0 (há destaque de ICMS próprio)
 *   ICMSs  2               ← vST 0.00 (não há destaque de ICMS ST)
 *   DD     10              ← dhEmi 2026-01-10
 *   DV     4               ← módulo 11 dos 35 dígitos anteriores: pesos 2..9
 *                            da direita para a esquerda somam 447;
 *                            447 mod 11 = 7; DV = 11 − 7 = 4.
 */
const DADOS_NFE_FSDA = '415127055511114700000000001089912104';
const DADOS_NFE_FSDA_MASCARA = '4151 2705 5511 1147 0000 0000 0010 8991 2104';
const NPROT = /<nProt>(\d+)<\/nProt>/.exec(XML_BASE)![1]!;

describe('DV módulo 11 genérico (MOC Anexo II §3.9.2: "igual ao DV da Chave de Acesso")', () => {
  it('35 dígitos dos dados da NF-e em contingência → DV 4 (derivação acima)', () => {
    expect(digitoVerificadorModulo11('41512705551111470000000000108991210')).toBe(4);
  });

  it('exemplo oficial do MOC 7.0 Visão Geral §2.2.6.2: soma 644, resto 6 → DV 5', () => {
    // Chave do exemplo do manual (43 posições, sem o DV).
    expect(digitoVerificadorModulo11('5206043300991100250655012000000780026730161')).toBe(5);
  });

  it('rejeita entrada vazia ou com não dígitos', () => {
    expect(digitoVerificadorModulo11('')).toBeUndefined();
    expect(digitoVerificadorModulo11('12A4')).toBeUndefined();
  });
});

for (const layout of ['retrato', 'paisagem'] as const) {
  describe(`DANFE ${layout} — campos variáveis por tpEmis`, () => {
    it('FS-DA (tpEmis 5): chave + código adicional de 36 dígitos e sua máscara', async () => {
      const pdf = await renderDanfe(comTpEmis(5), { layout });
      expect(await code128NaPagina(pdf)).toEqual(new Set([CHAVE, DADOS_NFE_FSDA]));
      const texto = (await textoSimples(pdf))[0]!;
      expect(texto).toContain(DADOS_NFE_FSDA_MASCARA);
      expect(texto).toContain('DADOS DA NF-E');
    });

    for (const tpEmis of [6, 7]) {
      it(`SVC (tpEmis ${tpEmis}): impresso como emissão normal (§3.9.1)`, async () => {
        const pdf = await renderDanfe(comTpEmis(tpEmis), { layout });
        const texto = (await textoSimples(pdf))[0]!;
        expect(texto).toContain('PROTOCOLO DE AUTORIZAÇÃO DE USO');
        expect(texto).toContain(NPROT);
        expect(texto).toContain('Consulta de autenticidade no portal nacional da NF-e');
        expect(await code128NaPagina(pdf)).toEqual(new Set([CHAVE]));
      });
    }

    // MOC 7.0, Anexo III (Manual de Contingência), §2.1.3.5: na SVC o XML
    // informa "o motivo da adoção da contingência (campo xJust) e da data e
    // hora de início de utilização da SVC (campo dhCont), que também devem
    // ser impressos no DANFE"; §2.1.2 exige o mesmo na FS-DA (motivo e data/
    // hora do início "devem ser impressas no DANFE"). Revisão independente,
    // achado 3.
    for (const tpEmis of [5, 6, 7]) {
      it(`tpEmis ${tpEmis}: imprime dhCont e xJust nas informações complementares`, async () => {
        const pdf = await renderDanfe(comContingencia(tpEmis), { layout });
        const texto = semEspacos((await textoSimples(pdf))[0]!);
        expect(texto).toContain(semEspacos('10/01/2026 11:05:30'));
        expect(texto).toContain(semEspacos(XJUST));
      });
    }

    it('emissão normal (tpEmis 1) não imprime o bloco de contingência', async () => {
      const texto = (await textoSimples(await renderDanfe(comTpEmis(1), { layout })))[0]!;
      expect(texto).not.toContain('ENTRADA EM CONTINGÊNCIA');
    });

    it('EPEC (tpEmis 4): rótulo do protocolo do EPEC sempre; número quando informado', async () => {
      const semProtocolo = (await textoSimples(await renderDanfe(comTpEmis(4), { layout })))[0]!;
      expect(semProtocolo).toContain('PROTOCOLO DE AUTORIZAÇÃO DO EPEC');
      expect(semProtocolo).toContain('Consulta de autenticidade no portal da NF-e');
      expect(semProtocolo).not.toContain('PROTOCOLO DE AUTORIZAÇÃO DE USO');

      const comProtocolo = (
        await textoSimples(
          await renderDanfe(comTpEmis(4), {
            layout,
            protocoloEpec: { nProt: '891260000012345', dhRegEvento: '2026-01-10T12:40:00-03:00' },
          }),
        )
      )[0]!;
      expect(comProtocolo).toContain('891260000012345 10/01/2026 12:40:00');
    });
  });
}
