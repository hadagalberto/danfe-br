/**
 * Conteúdo compartilhado pelos DANFE retrato e paisagem (MOC 7.0 Anexo II).
 *
 * Tudo aqui é independente de leiaute: textos derivados do XML que os dois
 * modos imprimem da mesma forma.
 */
import { rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Det, Icms, Ipi, NFe, NFeProc } from '../model/nfe';
import { desenharTexto, larguraTexto, quebrarLinhas, sanitizarTexto } from './texto';
import { desenharQuadro } from './codigo-barras';
import { BLOCOS_DADOS_CONTINGENCIA, PT_POR_CM, TEXTO, type Caixa } from './layout';
import { data, diaEmissao, hora, mascaraDadosContingencia, numero, soDigitos } from './formatacao';
import { digitoVerificadorModulo11 } from '../validate/chave';
import { CSTAT_DENEGADO, protocoloAutoriza, protocoloVinculado } from '../validate/protocolo';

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

/**
 * Linhas impressas abaixo do item (MOC §3.1.7): `infAdProd` e os valores de
 * FCP, quebrados na largura da coluna de descrição, sem limite de linhas —
 * o item cresce para caber o texto integral.
 */
export function linhasInformacoesItem(
  det: Det,
  fonte: PDFFont,
  tamanho: number,
  larguraPt: number,
): string[] {
  const partes = [
    ...(det.infAdProd ? det.infAdProd.split(/\r?\n/).map((linha) => linha.trim()) : []),
    ...informacoesFcp(det.imposto.icms),
  ].filter((linha) => linha.length > 0);
  if (partes.length === 0) return [];
  return quebrarLinhas(partes.join(' | '), fonte, tamanho, Math.max(1, larguraPt));
}

/**
 * Altura de um item do quadro de produtos: as linhas do conteúdo e das
 * informações adicionais, a `alturaLinhaCm` cada, mais 0,01 cm de folga —
 * nunca menos que `alturaMinimaCm` (duas linhas de 6 pt cabem nos 0,5 cm
 * mínimos do retrato).
 */
export function alturaItem(
  linhasConteudo: number,
  linhasInformacoes: number,
  alturaLinhaCm: number,
  alturaMinimaCm: number,
): number {
  return Math.max(alturaMinimaCm, (linhasConteudo + linhasInformacoes) * alturaLinhaCm + 0.01);
}

/**
 * Data/hora de entrada em contingência e justificativa (`ide/dhCont`, B28a, e
 * `ide/xJust`, B29). O MOC 7.0, Anexo III (Manual de Contingência), manda
 * imprimi-las no DANFE: §2.1.2 (FS-DA: motivo, data e hora do início "devem
 * ser impressas no DANFE") e §2.1.3.5 (SVC: xJust e dhCont "também devem ser
 * impressos no DANFE"). Vem em primeiro lugar nas informações complementares.
 */
export function textoContingencia(nfe: NFe): string | undefined {
  const { tpEmis, dhCont, xJust } = nfe.ide;
  if (tpEmis === 1 || (!dhCont && !xJust)) return undefined;
  const quando = dhCont ? ` ${data(dhCont)} ${hora(dhCont)}` : '';
  const motivo = xJust ? ` — MOTIVO: ${xJust}` : '';
  const modalidade = MODALIDADE_CONTINGENCIA[tpEmis] ?? `tpEmis ${tpEmis}`;
  return `ENTRADA EM CONTINGÊNCIA ${modalidade}:${quando}${motivo}`;
}

/** Nomes das modalidades de `tpEmis` (MOC 7.0, Anexo I, campo B22). */
const MODALIDADE_CONTINGENCIA: Readonly<Record<number, string>> = {
  2: 'FS-IA',
  3: 'SCAN',
  4: 'EPEC',
  5: 'FS-DA',
  6: 'SVC-AN',
  7: 'SVC-RS',
  9: 'OFF-LINE NFC-E',
};

/** Texto das informações adicionais (MOC §3.1.8). */
export function informacoesAdicionais(
  proc: NFeProc,
  opcoes: OpcoesConteudoDanfe,
  extras: readonly string[] = [],
): string {
  const nfe = proc.nfe;
  const partes: string[] = [];
  const contingencia = textoContingencia(nfe);
  if (contingencia) partes.push(contingencia);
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
  partes.push(...extras.filter((extra) => extra.length > 0));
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
  const valor =
    prot?.nProt &&
    protocoloVinculado(proc.nfe, prot) &&
    (protocoloAutoriza(proc.nfe, prot) || CSTAT_DENEGADO.has(prot.cStat))
      ? `${prot.nProt}${prot.dhRecbto ? ` ${data(prot.dhRecbto)} ${hora(prot.dhRecbto)}` : ''}`
      : '';
  return {
    campo1: { tipo: 'texto', linhas: [TEXTO.autenticidade1, TEXTO.autenticidade2] },
    campo2: { rotulo: TEXTO.protocoloUso, valor },
  };
}

/** Célula do quadro Fatura/Duplicatas. */
export interface CelulaFatura {
  texto: string;
  larguraPt: number;
}

export interface PlanoFatura {
  /** Linhas do quadro, cada uma com as células na ordem de impressão. */
  linhas: CelulaFatura[][];
  /**
   * Textos que não couberam no quadro e continuam em "Informações
   * Complementares" (nunca são truncados).
   */
  excedentes: string[];
}

/** Espaço horizontal entre células; a linha divisória fica no meio dele. */
export const ESPACO_CELULA_FATURA_PT = 9;

/**
 * Distribui o conteúdo do grupo de cobrança (`cobr/fat` e todas as
 * `cobr/dup`) no quadro Fatura/Duplicatas — MOC 7.0 Anexo II §3.1.6
 * ("Poderá conter linhas divisórias internas separando as informações") e
 * §3.3.2 (o quadro deve conter "todos os dados das respectivas TAGs").
 *
 * Cada duplicata é uma célula "nDup dd/mm/aaaa valor"; as células fluem da
 * esquerda para a direita em até `maxLinhas` linhas. O que não couber vai,
 * por inteiro, para "Informações Complementares", e a última posição do
 * quadro indica a continuação. Nada é abreviado com reticências.
 */
export function planejaFatura(
  nfe: NFe,
  fonte: PDFFont,
  tamanho: number,
  larguraUtilPt: number,
  maxLinhas: number,
): PlanoFatura {
  const fat = nfe.cobr?.fat;
  const textos: string[] = [];
  const resumo = [
    fat?.nFat ? `FATURA ${fat.nFat}` : '',
    fat?.vOrig !== undefined ? `ORIG. ${numero(fat.vOrig)}` : '',
    fat?.vDesc !== undefined ? `DESC. ${numero(fat.vDesc)}` : '',
    fat?.vLiq !== undefined ? `LÍQ. ${numero(fat.vLiq)}` : '',
  ]
    .filter((parte) => parte.length > 0)
    .join('  ');
  if (resumo) textos.push(resumo);
  for (const dup of nfe.cobr?.dup ?? []) {
    textos.push([dup.nDup ?? '', data(dup.dVenc), numero(dup.vDup)].filter(Boolean).join(' '));
  }
  const mede = (texto: string): CelulaFatura => ({
    texto,
    larguraPt: larguraTexto(texto, fonte, tamanho),
  });

  const distribui = (celulas: CelulaFatura[]): { linhas: CelulaFatura[][]; usadas: number } => {
    const linhas: CelulaFatura[][] = [];
    let atual: CelulaFatura[] = [];
    let ocupado = 0;
    let usadas = 0;
    for (const celula of celulas) {
      const necessario = (atual.length > 0 ? ESPACO_CELULA_FATURA_PT : 0) + celula.larguraPt;
      if (ocupado + necessario > larguraUtilPt) {
        if (atual.length === 0) break; // célula maior que a linha inteira
        linhas.push(atual);
        if (linhas.length === maxLinhas) return { linhas, usadas };
        atual = [];
        ocupado = 0;
        if (celula.larguraPt > larguraUtilPt) break;
      }
      ocupado += (atual.length > 0 ? ESPACO_CELULA_FATURA_PT : 0) + celula.larguraPt;
      atual.push(celula);
      usadas++;
    }
    if (atual.length > 0) linhas.push(atual);
    return { linhas, usadas };
  };

  const celulas = textos.map(mede);
  const tudo = distribui(celulas);
  if (tudo.usadas === celulas.length) return { linhas: tudo.linhas, excedentes: [] };

  // Não coube: reserva uma célula final com o aviso de continuação.
  for (let mantidas = tudo.usadas; mantidas >= 0; mantidas--) {
    const restantes = celulas.length - mantidas;
    const aviso = mede(`(+${restantes}: VER INFORMAÇÕES COMPLEMENTARES)`);
    const tentativa = distribui([...celulas.slice(0, mantidas), aviso]);
    if (tentativa.usadas === mantidas + 1) {
      return { linhas: tentativa.linhas, excedentes: textos.slice(mantidas) };
    }
  }
  return { linhas: [], excedentes: textos };
}

/** Texto de continuação do quadro Fatura/Duplicatas em Informações Complementares. */
export function continuacaoFatura(excedentes: readonly string[]): string {
  return excedentes.length > 0 ? `FATURA/DUPLICATAS (continuação): ${excedentes.join('; ')}` : '';
}

/**
 * Desenha o plano do quadro Fatura/Duplicatas: linhas de mesma altura, texto
 * centrado verticalmente em cada uma e uma linha divisória vertical no meio
 * do espaço entre células (MOC §3.1.6).
 */
export function desenhaQuadroFatura(
  pagina: PDFPage,
  caixa: Caixa,
  plano: PlanoFatura,
  fonte: PDFFont,
  tamanho: number,
  alturaPaginaPt: number,
  maxLinhas: number,
  margemPt: number,
): void {
  desenharQuadro(pagina, caixa, alturaPaginaPt, { espessura: 0.5 });
  const alturaLinhaPt = (caixa.altura * PT_POR_CM) / maxLinhas;
  const topoPt = alturaPaginaPt - caixa.y * PT_POR_CM;
  plano.linhas.forEach((linha, indice) => {
    const topoLinha = topoPt - indice * alturaLinhaPt;
    // Altura das maiúsculas ≈ 0,7 × corpo: centra o "olho" do texto na linha.
    const base = topoLinha - alturaLinhaPt / 2 - 0.35 * tamanho;
    let x = caixa.x * PT_POR_CM + margemPt;
    linha.forEach((celula, posicao) => {
      if (posicao > 0) {
        const xDivisoria = x - ESPACO_CELULA_FATURA_PT / 2;
        pagina.drawLine({
          start: { x: xDivisoria, y: topoLinha },
          end: { x: xDivisoria, y: topoLinha - alturaLinhaPt },
          thickness: 0.35,
          color: rgb(0.35, 0.35, 0.35),
        });
      }
      pagina.drawText(sanitizarTexto(celula.texto), { x, y: base, size: tamanho, font: fonte });
      x += celula.larguraPt + ESPACO_CELULA_FATURA_PT;
    });
  });
}

/**
 * Texto do canhoto (MOC §3.1.1, quadro "RECEBEMOS DE..."): as reticências do
 * modelo são o lugar da razão social do emitente.
 */
export function textoCanhoto(nfe: NFe): string {
  return TEXTO.recebemosDe.replace('...', nfe.emit.xNome);
}

/**
 * Quadro "tipo de operação" (MOC §3.7.4 e modelo do §3.9): as descrições
 * "0 - ENTRADA" e "1 - SAÍDA" (8 pt) à esquerda e, numa caixa à direita, o
 * dígito de `tpNF` em negrito a 10 pt.
 */
export function desenhaTipoOperacao(
  pagina: PDFPage,
  caixa: Caixa,
  tpNF: number,
  fontes: { regular: PDFFont; negrito: PDFFont },
  alturaPaginaPt: number,
): void {
  const ladoCm = 0.5;
  const margemCm = 0.08;
  const quadrado: Caixa = {
    x: caixa.x + caixa.largura - margemCm - ladoCm,
    y: caixa.y + (caixa.altura - ladoCm) / 2,
    largura: ladoCm,
    altura: ladoCm,
  };
  desenharQuadro(pagina, quadrado, alturaPaginaPt, { espessura: 0.6 });
  desenharTexto(pagina, quadrado, String(tpNF), alturaPaginaPt, {
    fonte: fontes.negrito,
    tamanho: 10,
    alinhamento: 'centro',
    centralizarVertical: true,
    margemCm: 0,
  });
  desenharTexto(
    pagina,
    {
      x: caixa.x + margemCm,
      y: caixa.y,
      largura: quadrado.x - caixa.x - 2 * margemCm,
      altura: caixa.altura,
    },
    `0 - ${TEXTO.entrada}\n1 - ${TEXTO.saida}`,
    alturaPaginaPt,
    {
      fonte: fontes.regular,
      tamanho: 8,
      centralizarVertical: true,
      entreLinhas: 1.1,
      margemCm: 0,
      comprimirAte: 0.8,
    },
  );
}
