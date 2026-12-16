/** Situação fiscal compartilhada pelos renderizadores retrato e paisagem. */
import type { ProcEventoNFe } from '../model/evento';
import type { NFe, NFeProc } from '../model/nfe';
import { TP_EVENTO_CANCELAMENTO } from '../model/evento';
import { CSTAT_DENEGADO, protocoloAutoriza, protocoloVinculado } from '../validate/protocolo';
import { TEXTO } from './layout';

export interface Situacao {
  homologacao: boolean;
  semValorFiscal: boolean;
  denegada: boolean;
  cancelada: boolean;
  contingencia: boolean;
  marcas: { texto: string; cor: [number, number, number] }[];
}

/** Opções de situação aceitas por ambos os renderizadores. */
export interface OpcoesSituacao {
  cancelada?: boolean;
  denegada?: boolean;
  contingencia?: boolean;
  eventos?: readonly ProcEventoNFe[];
}

/** MOC 7.0, Visão Geral §5.8.5: o retorno deve corresponder ao pedido. */
export function cancelamentoVinculado({ evento, retEvento }: ProcEventoNFe): boolean {
  const pedido = evento.infEvento;
  const retorno = retEvento.infEvento;
  return (
    pedido.tpEvento === TP_EVENTO_CANCELAMENTO &&
    retorno.tpEvento === pedido.tpEvento &&
    retorno.nSeqEvento === pedido.nSeqEvento &&
    retorno.tpAmb === pedido.tpAmb &&
    retorno.chNFe === pedido.chNFe &&
    (retorno.cStat === 135 || retorno.cStat === 101 || retorno.cStat === 151)
  );
}

/**
 * Marca d'água e situação do documento (MOC 7.0 Anexo II §3.10.1). As opções
 * explícitas prevalecem sobre a inferência por protocolo/evento/ide.
 */
export function detectaSituacao(proc: NFeProc | NFe, opcoes: OpcoesSituacao): Situacao {
  const nfe = 'nfe' in proc ? proc.nfe : proc;
  const protNFe = 'protNFe' in proc ? proc.protNFe : undefined;
  const ide = nfe.ide;
  const homologacao = ide.tpAmb === 2;
  const denegada =
    opcoes.denegada ??
    (protNFe !== undefined &&
      protocoloVinculado(nfe, protNFe) &&
      CSTAT_DENEGADO.has(protNFe.cStat));
  const cancelada =
    opcoes.cancelada ??
    opcoes.eventos?.some(
      (procEvento) =>
        procEvento.evento.infEvento.tpAmb === ide.tpAmb &&
        procEvento.evento.infEvento.chNFe === nfe.chave &&
        cancelamentoVinculado(procEvento),
    ) ??
    false;
  // Toda tpEmis ≠ 1 é contingência, inclusive a SVC (6/7): o MOC 7.0,
  // Anexo III, §1, lista a SVC entre as modalidades de contingência, e o
  // §2.1.3.5 manda imprimir xJust/dhCont no DANFE. O Anexo II §3.9.1 só
  // dispensa os campos variáveis da contingência (a SVC autoriza on-line, com
  // protocolo), e o §3.10.1 admite marca d'água desde que não prejudique a
  // leitura — então a marca "CONTINGÊNCIA" é mantida (revisão independente,
  // achado 3).
  const contingencia = opcoes.contingencia ?? ide.tpEmis !== 1;
  const autorizada = protNFe !== undefined && protocoloAutoriza(nfe, protNFe);
  const semValorFiscal = homologacao || !autorizada || cancelada || denegada;

  const marcas: Situacao['marcas'] = [];
  if (semValorFiscal) {
    marcas.push({ texto: TEXTO.semValorFiscal, cor: [0.55, 0.55, 0.55] });
  }
  if (contingencia) {
    marcas.push({ texto: TEXTO.contingencia, cor: [0.45, 0.45, 0.45] });
  }
  if (cancelada) {
    marcas.push({ texto: TEXTO.cancelada, cor: [0.75, 0.12, 0.12] });
  }
  if (denegada) {
    marcas.push({ texto: TEXTO.denegada, cor: [0.75, 0.12, 0.12] });
  }
  return { homologacao, semValorFiscal, denegada, cancelada, contingencia, marcas };
}
