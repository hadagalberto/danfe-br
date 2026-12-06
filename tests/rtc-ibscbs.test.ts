/**
 * Reforma Tributária — leitura dos grupos IS/IBS/CBS no leiaute publicado
 * (NT 2025.002-RTC v1.30, Grupo UB e Grupo W03; XSD vendado
 * `schemas/PL_010b_NT2025_002_v1.30_RTC/`).
 *
 * Oráculo: os XMLs de terceiros do nfephp-org/sped-da
 * (`tests/fixtures/externos/`, não gerados por esta biblioteca). Todo valor
 * esperado abaixo foi copiado à mão do próprio XML; as somas dos totais foram
 * refeitas à mão nos comentários. O `sped-da-nfe-rtc-regime-normal.xml` passa
 * no XSD PL_010b (lxml), exceto pela falta de `Signature`; o
 * `sped-da-nfe-rtc-completa.xml` traz no item 3 um `gIBSCBSMono` com filhos
 * (`gIBSMonoAdValorem`/`gCBSMonoAdValorem`) que o XSD não prevê — serve de
 * caso real para o aviso de grupo desconhecido.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { executaCli, type IoCli } from '../src/cli/index';
import { parseNFe } from '../src/parse/nfe';
import { validateNFe } from '../src/validate/validate';

const EXTERNOS = resolve('tests/fixtures/externos');
const lerExterno = (nome: string): string => readFileSync(resolve(EXTERNOS, nome), 'utf8');

const REGIME_NORMAL = lerExterno('sped-da-nfe-rtc-regime-normal.xml');
const COMPLETA = lerExterno('sped-da-nfe-rtc-completa.xml');

describe('IBSCBS por item — sped-da-nfe-rtc-regime-normal.xml', () => {
  const nfe = parseNFe(REGIME_NORMAL).nfe;

  it('item 1 (CST 000): gIBSCBS completo', () => {
    expect(nfe.det[0]!.imposto.ibscbs).toEqual({
      cst: '000',
      cClassTrib: '000001',
      indDoacao: undefined,
      gIBSCBS: {
        vBC: 10,
        gIBSUF: {
          pIBSUF: 0.1,
          gDif: undefined,
          gDevTrib: undefined,
          gRed: undefined,
          vIBSUF: 0.01,
        },
        gIBSMun: {
          pIBSMun: 0,
          gDif: undefined,
          gDevTrib: undefined,
          gRed: undefined,
          vIBSMun: 0,
        },
        vIBS: 0.01,
        gCBS: { pCBS: 0.9, gDif: undefined, gDevTrib: undefined, gRed: undefined, vCBS: 0.09 },
        gTribRegular: undefined,
        gTribCompraGov: undefined,
      },
      gIBSCBSMono: undefined,
      gTransfCred: undefined,
      gAjusteCompet: undefined,
      gEstornoCred: undefined,
      gCredPresOper: undefined,
      gCredPresIBSZFM: undefined,
    });
    expect(nfe.det[0]!.vItem).toBe(10);
  });

  it('item 2 (CST 200): redução de alíquota em UF, município e CBS', () => {
    const g = nfe.det[1]!.imposto.ibscbs!.gIBSCBS!;
    expect(g.gIBSUF.gRed).toEqual({ pRedAliq: 100, pAliqEfet: 0 });
    expect(g.gIBSMun.gRed).toEqual({ pRedAliq: 100, pAliqEfet: 0 });
    expect(g.gCBS.gRed).toEqual({ pRedAliq: 100, pAliqEfet: 0 });
  });

  it('item 3 (CST 410): só CST e cClassTrib, sem gIBSCBS', () => {
    const ibscbs = nfe.det[2]!.imposto.ibscbs!;
    expect(ibscbs.cst).toBe('410');
    expect(ibscbs.cClassTrib).toBe('410001');
    expect(ibscbs.gIBSCBS).toBeUndefined();
  });

  it('itens 4 e 5: diferimento (e redução no 5)', () => {
    const g4 = nfe.det[3]!.imposto.ibscbs!.gIBSCBS!;
    expect(g4.gIBSUF.gDif).toEqual({ pDif: 100, vDif: 0.1 });
    expect(g4.gCBS.gDif).toEqual({ pDif: 100, vDif: 0.9 });
    const g5 = nfe.det[4]!.imposto.ibscbs!.gIBSCBS!;
    expect(g5.gIBSUF.gDif).toEqual({ pDif: 100, vDif: 0.08 });
    expect(g5.gIBSUF.gRed).toEqual({ pRedAliq: 60, pAliqEfet: 0.04 });
    expect(g5.gCBS.gDif).toEqual({ pDif: 100, vDif: 0.72 });
  });

  it('IBSCBSTot e vNFTot', () => {
    // Somas à mão sobre os itens com gIBSCBS (1, 2, 4, 5, 6):
    //   vBC   10,00 + 25,50 + 100,00 + 200,00 + 80,00 = 415,50
    //   vIBSUF 0,01 + 0 + 0 + 0 + 0,08 = 0,09;  vDif UF 0,10 + 0,08 = 0,18
    //   vCBS   0,09 + 0 + 0 + 0 + 0,72 = 0,81;  vDif CBS 0,90 + 0,72 = 1,62
    expect(nfe.total.ibscbsTot).toEqual({
      vBCIBSCBS: 415.5,
      gIBS: {
        gIBSUF: { vDif: 0.18, vDevTrib: 0, vIBSUF: 0.09 },
        gIBSMun: { vDif: 0, vDevTrib: 0, vIBSMun: 0 },
        vIBS: 0.09,
        vCredPres: 0,
        vCredPresCondSus: 0,
      },
      gCBS: { vDif: 1.62, vDevTrib: 0, vCBS: 0.81, vCredPres: 0, vCredPresCondSus: 0 },
      gMono: {
        vIBSMono: 0,
        vCBSMono: 0,
        vIBSMonoReten: 0,
        vCBSMonoReten: 0,
        vIBSMonoRet: 0,
        vCBSMonoRet: 0,
      },
      gEstornoCred: undefined,
    });
    expect(nfe.total.vNFTot).toBe(430.5);
    expect(nfe.total.isTot).toBeUndefined();
  });

  it('leitura sem avisos e totais RTC conferidos sem erro', () => {
    expect(nfe.avisosLeitura).toBeUndefined();
    const v = validateNFe(parseNFe(REGIME_NORMAL));
    // O ICMSTot desse XML de terceiros diverge dos itens (vIPI, vBC, vICMS);
    // aqui interessam só as somas do Grupo W03 (IS/IBS/CBS).
    const rtc = /^TOTAL_V(IS|BCIBSCBS|IBS|CBS|DIF|DEVTRIB)/;
    expect(v.problemas.filter((p) => rtc.test(p.code))).toEqual([]);
    expect(v.problemas.filter((p) => p.code.startsWith('RTC_'))).toEqual([]);
  });

  it('total do IBS/CBS divergente da soma dos itens é erro (Grupo W03)', () => {
    const xml = REGIME_NORMAL.replace('<vCBS>0.81</vCBS>', '<vCBS>0.82</vCBS>');
    const v = validateNFe(parseNFe(xml));
    expect(v.erros.map((p) => p.code)).toContain('TOTAL_VCBS');
  });
});

describe('IS, IBSCBS e totais — sped-da-nfe-rtc-completa.xml', () => {
  const nfe = parseNFe(COMPLETA).nfe;

  it('Imposto Seletivo do item 1 e ISTot', () => {
    expect(nfe.det[0]!.imposto.is).toEqual({
      cstIS: '000',
      cClassTribIS: '000001',
      vBCIS: 500,
      pIS: 5,
      pISEspec: undefined,
      uTrib: undefined,
      qTrib: undefined,
      vIS: 25,
    });
    expect(nfe.total.isTot).toEqual({ vIS: 25 });
  });

  it('IBSCBSTot, gMono e vNFTot', () => {
    // vBC: 500,00 + 120,00 + 200,00 = 820,00 (item 3 é monofásico);
    // vIBSUF: 0,50 + 0,05 + 0,20 = 0,75; vCBS: 4,50 + 0,43 + 1,80 = 6,73.
    const tot = nfe.total.ibscbsTot!;
    expect(tot.vBCIBSCBS).toBe(820);
    expect(tot.gIBS?.gIBSUF.vIBSUF).toBe(0.75);
    expect(tot.gIBS?.vIBS).toBe(0.75);
    expect(tot.gCBS?.vCBS).toBe(6.73);
    expect(tot.gMono).toEqual({
      vIBSMono: 6,
      vCBSMono: 54,
      vIBSMonoReten: 3,
      vCBSMonoReten: 27,
      vIBSMonoRet: 0,
      vCBSMonoRet: 0,
    });
    expect(nfe.total.vNFTot).toBe(6917.56);
  });

  it('monofasia: lê os totais do item e avisa os filhos fora do XSD', () => {
    const mono = nfe.det[2]!.imposto.ibscbs!.gIBSCBSMono!;
    expect(mono.vTotIBSMonoItem).toBe(9);
    expect(mono.vTotCBSMonoItem).toBe(81);
    expect(mono.gMonoPadrao).toBeUndefined();
    expect(nfe.avisosLeitura?.map((a) => [a.code, a.campo])).toEqual([
      ['RTC_GRUPO_DESCONHECIDO', 'nfeProc/NFe/det[2]/imposto/IBSCBS/gIBSCBSMono/gIBSMonoAdValorem'],
      ['RTC_GRUPO_DESCONHECIDO', 'nfeProc/NFe/det[2]/imposto/IBSCBS/gIBSCBSMono/gCBSMonoAdValorem'],
    ]);
  });

  it('vNF segue a W16-10 sem somar IS/IBS/CBS (por fora, no vNFTot)', () => {
    // NT 2023.001 v1.51 §4.4: 6620,00 − 20,00 + 19,20 + 3,36 + 560,00
    // + 30,00 + 10,00 + 5,00 + 50,00 + 200,00 = 7477,56.
    // O original de terceiros (6917,56) omite os R$ 560,00 de ICMS retido.
    const proc = parseNFe(COMPLETA);
    expect(validateNFe(proc).erros.map((p) => p.code)).toContain('TOTAL_VNF');
    proc.nfe.total.icmsTot.vNF = 7477.56;
    const v = validateNFe(proc);
    const codigos = v.problemas.map((p) => p.code);
    expect(codigos).not.toContain('TOTAL_VNF');
    // A amostra usa grupos monofásicos fora do PL 010b, mas informa quatro
    // totais positivos. W58-10 a W59d-10 exigem a soma dos campos do leiaute.
    expect(codigos.filter((c) => /^TOTAL_V(IS|BCIBSCBS|IBS|CBS)/.test(c))).toEqual([
      'TOTAL_VIBSMONO',
      'TOTAL_VCBSMONO',
      'TOTAL_VIBSMONORETEN',
      'TOTAL_VCBSMONORETEN',
    ]);
    expect(v.avisos.filter((p) => p.code === 'RTC_GRUPO_DESCONHECIDO')).toHaveLength(2);
  });

  it('a CLI mostra o aviso de grupo desconhecido', async () => {
    const erros: string[] = [];
    const io: IoCli = { escreve: () => undefined, erro: (t) => erros.push(t) };
    await executaCli(['--validate', resolve(EXTERNOS, 'sped-da-nfe-rtc-completa.xml')], io);
    expect(erros.join('')).toMatch(/aviso RTC_GRUPO_DESCONHECIDO: .*gIBSMonoAdValorem/);
  });
});

describe('rascunho da NT 2024.002 (IBSCBSSel/IBSCBSSelTot)', () => {
  // Os nomes do rascunho não existem em nenhum XSD publicado (o PL_010b os
  // rejeita). O documento ainda é lido, mas o usuário é avisado de que os
  // valores desses grupos ficaram de fora.
  const base = lerExterno('sped-da-nfe-rtc-regime-normal.xml');
  const rascunho = base
    .replace(/<IBSCBS>.*?<\/IBSCBS>/g, '<IBSCBSSel><CST>000</CST></IBSCBSSel>')
    .replace(
      /<IBSCBSTot>.*?<\/IBSCBSTot>/,
      '<IBSCBSSelTot><vBCIBSCBS>1.00</vBCIBSCBS></IBSCBSSelTot>',
    );

  it('não lê os grupos e emite RTC_LEIAUTE_RASCUNHO', () => {
    const nfe = parseNFe(rascunho).nfe;
    expect(nfe.det[0]!.imposto.ibscbs).toBeUndefined();
    expect(nfe.total.ibscbsTot).toBeUndefined();
    const avisos = nfe.avisosLeitura ?? [];
    expect(avisos.every((a) => a.code === 'RTC_LEIAUTE_RASCUNHO')).toBe(true);
    // 6 itens com IBSCBSSel + 1 IBSCBSSelTot
    expect(avisos).toHaveLength(7);
    expect(avisos.map((a) => a.campo)).toContain('nfeProc/NFe/total/IBSCBSSelTot');
    expect(avisos.map((a) => a.campo)).toContain('nfeProc/NFe/det[0]/imposto/IBSCBSSel');
    expect(validateNFe(parseNFe(rascunho)).avisos.map((a) => a.code)).toContain(
      'RTC_LEIAUTE_RASCUNHO',
    );
  });
});
