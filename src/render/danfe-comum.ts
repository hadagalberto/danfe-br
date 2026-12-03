/**
 * Conteúdo compartilhado pelos DANFE retrato e paisagem (MOC 7.0 Anexo II).
 *
 * Tudo aqui é independente de leiaute: textos derivados do XML que os dois
 * modos imprimem da mesma forma.
 */
import type { Icms, Ipi, NFe, NFeProc } from '../model/nfe';
import { BLOCOS_DADOS_CONTINGENCIA } from './layout';
import { diaEmissao, numero, soDigitos } from './formatacao';
import { digitoVerificadorChave } from '../validate/chave';

/** Opções de conteúdo que influenciam o texto impresso. */
export interface OpcoesConteudoDanfe {
  mostrarValorAproximadoTributos?: boolean;
}

export function normaliza(documento: NFeProc | NFe): NFeProc {
  if ('nfe' in documento) return documento;
  return { versao: documento.versao, nfe: documento };
}

/** Valor numérico de um campo do ICMS, seja qual for o grupo (CST/CSOSN). */
export function campoIcms(
  icms: Icms | undefined,
  nome: 'vBC' | 'vICMS' | 'vBCST' | 'vICMSST' | 'vICMSDeson',
): number | undefined {
  if (!icms || !(nome in icms)) return undefined;
  return (icms as unknown as Record<string, number | undefined>)[nome];
}

export function valorIpi(ipi: Ipi | undefined): number | undefined {
  return ipi && 'vIPI' in ipi ? ipi.vIPI : undefined;
}

export function aliquotaIpi(ipi: Ipi | undefined): number | undefined {
  return ipi && 'pIPI' in ipi ? ipi.pIPI : undefined;
}

/** Textos de FCP exigidos no item pela MOC §3.1.7. */
export function informacoesFcp(icms: Icms | undefined): string[] {
  if (!icms) return [];
  const campos = icms as unknown as Record<string, number | undefined>;
  const partes: string[] = [];
  if (campos.vFCP !== undefined) {
    partes.push(
      `FCP: ${campos.vBCFCP !== undefined ? `BC ${numero(campos.vBCFCP)} ` : ''}` +
        `${campos.pFCP !== undefined ? `alíq ${numero(campos.pFCP)}% ` : ''}` +
        `valor ${numero(campos.vFCP)}`,
    );
  }
  if (campos.vFCPST !== undefined) {
    partes.push(
      `FCP ST: ${campos.vBCFCPST !== undefined ? `BC ${numero(campos.vBCFCPST)} ` : ''}` +
        `${campos.pFCPST !== undefined ? `alíq ${numero(campos.pFCPST)}% ` : ''}` +
        `valor ${numero(campos.vFCPST)}`,
    );
  }
  if (campos.vFCPSTRet !== undefined) partes.push(`FCP ST retido: ${numero(campos.vFCPSTRet)}`);
  return partes;
}

/** Texto das informações adicionais (MOC §3.1.8). */
export function informacoesAdicionais(proc: NFeProc, opcoes: OpcoesConteudoDanfe): string {
  const nfe = proc.nfe;
  const partes: string[] = [];
  if (nfe.infAdic?.infAdFisco) partes.push(`INF. FISCO: ${nfe.infAdic.infAdFisco}`);
  if (nfe.infAdic?.infCpl) partes.push(nfe.infAdic.infCpl);
  for (const obs of nfe.infAdic?.obsCont ?? []) partes.push(`${obs.xCampo}: ${obs.xTexto}`);
  for (const obs of nfe.infAdic?.obsFisco ?? []) partes.push(`${obs.xCampo}: ${obs.xTexto}`);
  const tot = nfe.total.icmsTot;
  if (
    tot.vICMSUFDest !== undefined ||
    tot.vFCPUFDest !== undefined ||
    tot.vICMSUFRemet !== undefined
  ) {
    partes.push(
      `ICMS interestadual (NT 2015.003): FCP UF dest ${numero(tot.vFCPUFDest)}` +
        ` — vICMS UF dest ${numero(tot.vICMSUFDest)}` +
        ` — vICMS UF remet ${numero(tot.vICMSUFRemet)}`,
    );
  }
  if (opcoes.mostrarValorAproximadoTributos && tot.vTotTrib !== undefined) {
    partes.push(`VALOR APROXIMADO DOS TRIBUTOS: ${numero(tot.vTotTrib)}`);
  }
  return partes.join(' | ');
}

/** Código adicional "Dados da NF-e" — 36 caracteres (MOC §3.9.2). */
export function dadosContingencia(proc: NFeProc): string | undefined {
  const ide = proc.nfe.ide;
  if (ide.tpEmis !== 2 && ide.tpEmis !== 5) return undefined;
  const dest = proc.nfe.dest;
  const cuf = dest?.enderDest?.cMun
    ? String(dest.enderDest.cMun).slice(0, 2)
    : String(ide.cUF).padStart(2, '0');
  const documento = soDigitos(dest?.cnpj ?? dest?.cpf)
    .padStart(14, '0')
    .slice(-14);
  const vnf = Math.round(Math.abs(proc.nfe.total.icmsTot.vNF) * 100)
    .toString()
    .padStart(14, '0')
    .slice(-14);
  const tot = proc.nfe.total.icmsTot;
  const icmsp = Math.abs(tot.vICMS) > 0 ? '1' : '2';
  const icmss = Math.abs(tot.vST) > 0 ? '1' : '2';
  const trintaECinco =
    cuf.slice(0, 2) + String(ide.tpEmis) + documento + vnf + icmsp + icmss + diaEmissao(ide.dhEmi);
  if (trintaECinco.length !== BLOCOS_DADOS_CONTINGENCIA * 4 - 1) return undefined;
  const dv = digitoVerificadorChave(trintaECinco);
  return dv === undefined ? undefined : `${trintaECinco}${dv}`;
}
