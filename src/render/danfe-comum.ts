/**
 * Conteúdo compartilhado pelos DANFE retrato e paisagem (MOC 7.0 Anexo II).
 *
 * Tudo aqui é independente de leiaute: textos derivados do XML que os dois
 * modos imprimem da mesma forma.
 */
import type { Icms, Ipi, NFe, NFeProc } from '../model/nfe';
import { BLOCOS_DADOS_CONTINGENCIA, TEXTO } from './layout';
import { data, diaEmissao, hora, mascaraDadosContingencia, numero, soDigitos } from './formatacao';
import { digitoVerificadorModulo11 } from '../validate/chave';

/** Protocolo de autorização do EPEC (MOC 7.0 Anexo II §3.9.3). */
export interface ProtocoloEpec {
  /** Número do protocolo de registro do EPEC (retEvento/infEvento/nProt). */
  nProt: string;
  /** Data e hora do registro do EPEC (retEvento/infEvento/dhRegEvento). */
  dhRegEvento: string;
}

/** Opções de conteúdo que influenciam o texto impresso. */
export interface OpcoesConteudoDanfe {
  mostrarValorAproximadoTributos?: boolean;
  protocoloEpec?: ProtocoloEpec;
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
  const dv = digitoVerificadorModulo11(trintaECinco);
  return dv === undefined ? undefined : `${trintaECinco}${dv}`;
}

/**
 * Conteúdo dos dois campos variáveis abaixo da chave de acesso (MOC 7.0
 * Anexo II §3.1.2 e §3.9), escolhido pela forma de emissão (`ide/tpEmis`):
 *
 * - 1 (normal), 6 (SVC-AN), 7 (SVC-RS) e demais: §3.9.1 — Campo 1 com a
 *   consulta de autenticidade no portal nacional; Campo 2 com
 *   "PROTOCOLO DE AUTORIZAÇÃO DE USO" (nProt + data/hora de dhRecbto);
 * - 2 (FS) e 5 (FS-DA): §3.9.2 — Campo 1 com o código de barras adicional
 *   "Dados da NF-e" (36 dígitos) e Campo 2 com a sua representação numérica
 *   em nove blocos de quatro dígitos;
 * - 4 (EPEC): §3.9.3 — Campo 1 com "Consulta de autenticidade no portal da
 *   NF-e www.nfe.fazenda.gov.br/portal"; Campo 2 com "PROTOCOLO DE
 *   AUTORIZAÇÃO DO EPEC" e o número/data/hora do protocolo do EPEC.
 */
export type CampoVariavel1 =
  { tipo: 'texto'; linhas: [string, string] } | { tipo: 'barras'; dados: string };

export interface CamposVariaveis {
  campo1: CampoVariavel1;
  campo2: { rotulo: string; valor: string };
}

export function camposVariaveis(proc: NFeProc, opcoes: OpcoesConteudoDanfe): CamposVariaveis {
  const tpEmis = proc.nfe.ide.tpEmis;
  if (tpEmis === 2 || tpEmis === 5) {
    const dados = dadosContingencia(proc);
    if (dados) {
      return {
        campo1: { tipo: 'barras', dados },
        campo2: { rotulo: TEXTO.dadosNfe, valor: mascaraDadosContingencia(dados) },
      };
    }
  }
  if (tpEmis === 4) {
    const epec = opcoes.protocoloEpec;
    const valor = epec
      ? `${epec.nProt} ${data(epec.dhRegEvento)} ${hora(epec.dhRegEvento)}`.trim()
      : '';
    return {
      campo1: { tipo: 'texto', linhas: [TEXTO.autenticidadeEpec1, TEXTO.autenticidadeEpec2] },
      campo2: { rotulo: TEXTO.protocoloEpec, valor },
    };
  }
  const prot = proc.protNFe;
  const valor = prot?.nProt
    ? `${prot.nProt}${prot.dhRecbto ? ` ${data(prot.dhRecbto)} ${hora(prot.dhRecbto)}` : ''}`
    : '';
  return {
    campo1: { tipo: 'texto', linhas: [TEXTO.autenticidade1, TEXTO.autenticidade2] },
    campo2: { rotulo: TEXTO.protocoloUso, valor },
  };
}
