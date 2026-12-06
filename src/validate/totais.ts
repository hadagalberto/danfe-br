/**
 * Recomputação dos totais da NF-e a partir dos itens.
 *
 * Fontes oficiais (MOC 7.0 — Anexo I, seções 4.2/4.4 — Regras de Validação
 * do grupo W e códigos de rejeição):
 * - W07-10 (cStat 564): “Total do Produto / Serviço difere do somatório dos
 *   itens” — vProd = Σ vProd dos itens com indTot = 1;
 * - W08-10 (535), W09-10 (536), W10-10 (537): frete, seguro e desconto;
 * - W03-10 (531)/W04-10 (532): vBC e vICMS; W05-10 (533)/W06-10 (534):
 *   vBCST e vST; 795: vICMSDeson; 861/862/859: vFCP, vFCPST, vFCPSTRet;
 *   798/799/800: partilha do ICMSUFDest; 601: vII; 538: vIPI;
 *   602/603: vPIS e vCOFINS (itens sujeitos ao ICMS); 604: vOutro.
 * - W16-10 (cStat 610) — fórmula oficial do valor total da nota:
 *     vNF = vProd − vDesc − vICMSDeson + vST + vFCPST + vFrete + vSeg +
 *           vOutro + vII + vIPI + vIPIDevol + vServ
 *   com tolerância de R$ 0,50 (nota (*3) do Anexo I, NT 2012/003) e com a
 *   Exceção 3: aceita também a fórmula sem a subtração do vICMSDeson.
 * - I11-10 (cStat 629): “Valor do Produto difere do produto Valor Unitário e
 *   Quantidade” — vProd do item = qCom × vUnCom com arredondamento em 2 casas
 *   e tolerância de R$ 0,01 (nota (*4) do Anexo I); cStat 630 idem para o
 *   par tributável (qTrib × vUnTrib);
 * - N17-20 (cStat 528): “Se CST de ICMS = 00, 10, 20, 70 e finNFe = 1: Valor
 *   ICMS difere de Base de Cálculo × Alíquota” com a mesma tolerância de
 *   R$ 0,01 (nota (*4)); N17-10 (cStat 353) para o CST 51 (diferimento).
 * - NT 2025.002-RTC v1.30 (Grupo W03): IS, IBS e CBS são "por fora" e vão
 *   para o `vNFTot`, não para o `vNF` — a fórmula W16-10 não muda. Os totais
 *   `ISTot`/`IBSCBSTot` devem ser a soma dos itens (regras do Grupo W03,
 *   rejeições "Total ... difere da soma dos itens").
 *
 * A aritmética é feita em centavos (inteiros) para evitar erros de ponto
 * flutuante: cada valor do XML tem exatamente 2 casas decimais (TDec_1302).
 */
import type { ProblemaValidacao } from '../model/comum';
import type { Det, IcmsTot, NFe } from '../model/nfe';

/** Tolerância oficial para multiplicações (regras 528/629/630, nota *4): R$ 0,01. */
export const TOLERANCIA_ITEM_CENTAVOS = 1;

/** Tolerância oficial da regra W16-10 (nota *3, NT 2012/003): R$ 0,50. */
export const TOLERANCIA_VNF_CENTAVOS = 50;

const centavos = (v: number): number => Math.round(v * 100);

/** Multiplicação decimal arredondada em centavos, conforme MOC Anexo I nota *4. */
function multiplicaCentavos(a: number, b: number, percentual = false): bigint {
  function decimal(valor: number): { coeficiente: bigint; escala: number } {
    const [mantissa = '', potencia = '0'] = valor.toString().split('e');
    const [inteira = '', fracao = ''] = mantissa.split('.');
    return { coeficiente: BigInt(inteira + fracao), escala: fracao.length - Number(potencia) };
  }
  const primeiro = decimal(a);
  const segundo = decimal(b);
  const produto = primeiro.coeficiente * segundo.coeficiente;
  const escala = primeiro.escala + segundo.escala - (percentual ? 0 : 2);
  if (escala <= 0) return produto * 10n ** BigInt(-escala);
  const divisor = 10n ** BigInt(escala);
  const metade = divisor / 2n;
  return produto < 0n ? (produto - metade) / divisor : (produto + metade) / divisor;
}

function divergeItem(calculado: bigint, informado: number): boolean {
  const diferenca = calculado - BigInt(centavos(informado));
  return diferenca > TOLERANCIA_ITEM_CENTAVOS || diferenca < -TOLERANCIA_ITEM_CENTAVOS;
}

const valorItem = (valor: bigint): string => (Number(valor) / 100).toFixed(2);

interface SomaAcumulada {
  vProd: number;
  vFrete: number;
  vSeg: number;
  vDesc: number;
  vOutro: number;
  vBC: number;
  vICMS: number;
  vICMSDeson: number;
  vFCP: number;
  vBCST: number;
  vST: number;
  vFCPST: number;
  vFCPSTRet: number;
  vII: number;
  vIPI: number;
  vIPIDevol: number;
  vPIS: number;
  vCOFINS: number;
  vFCPUFDest: number;
  vICMSUFDest: number;
  vICMSUFRemet: number;
  vServ: number;
  vBCIss: number;
  vISS: number;
  vPisIss: number;
  vCofinsIss: number;
}

const SOMA_ZERADA: SomaAcumulada = {
  vProd: 0,
  vFrete: 0,
  vSeg: 0,
  vDesc: 0,
  vOutro: 0,
  vBC: 0,
  vICMS: 0,
  vICMSDeson: 0,
  vFCP: 0,
  vBCST: 0,
  vST: 0,
  vFCPST: 0,
  vFCPSTRet: 0,
  vII: 0,
  vIPI: 0,
  vIPIDevol: 0,
  vPIS: 0,
  vCOFINS: 0,
  vFCPUFDest: 0,
  vICMSUFDest: 0,
  vICMSUFRemet: 0,
  vServ: 0,
  vBCIss: 0,
  vISS: 0,
  vPisIss: 0,
  vCofinsIss: 0,
};

/**
 * Acumula os valores de um item nos totais. Apenas o somatório de `vProd`
 * usa o filtro `indTot` (MOC Anexo I, W07-10).
 */
function acumulaItem(det: Det, soma: SomaAcumulada): void {
  const { prod, imposto } = det;

  // Itens de serviço (grupo U): compõem os totais do ISSQN (regras 605-609)
  // independente de indTot — na NF-e conjugada os itens de serviço usam
  // indTot = 0, e o valor entra na nota via vServ (W16-10, cStat 610).
  const vPis = imposto.pis ? vPisDoGrupo(imposto.pis) : undefined;
  const vCofins = imposto.cofins ? vCofinsDoGrupo(imposto.cofins) : undefined;
  if (imposto.issqn) {
    soma.vServ += centavos(prod.vProd);
    soma.vBCIss += centavos(imposto.issqn.vBC);
    soma.vISS += centavos(imposto.issqn.vISSQN);
    if (vPis !== undefined) soma.vPisIss += centavos(vPis);
    if (vCofins !== undefined) soma.vCofinsIss += centavos(vCofins);
  }

  if (prod.indTot === 1 && imposto.icms) soma.vProd += centavos(prod.vProd);
  if (prod.vFrete !== undefined) soma.vFrete += centavos(prod.vFrete);
  if (prod.vSeg !== undefined) soma.vSeg += centavos(prod.vSeg);
  if (prod.vDesc !== undefined) soma.vDesc += centavos(prod.vDesc);
  if (prod.vOutro !== undefined) soma.vOutro += centavos(prod.vOutro);

  const icms = imposto.icms;
  if (icms) {
    if ('vBC' in icms && icms.vBC !== undefined) soma.vBC += centavos(icms.vBC);
    if ('vICMS' in icms && icms.vICMS !== undefined) soma.vICMS += centavos(icms.vICMS);
    if ('vFCP' in icms && icms.vFCP !== undefined) soma.vFCP += centavos(icms.vFCP);
    if ('vBCST' in icms && icms.vBCST !== undefined) soma.vBCST += centavos(icms.vBCST);
    if ('vICMSST' in icms && icms.vICMSST !== undefined) soma.vST += centavos(icms.vICMSST);
    if ('vFCPST' in icms && icms.vFCPST !== undefined) soma.vFCPST += centavos(icms.vFCPST);
    if ('vFCPSTRet' in icms && icms.vFCPSTRet !== undefined) {
      soma.vFCPSTRet += centavos(icms.vFCPSTRet);
    }
    if ('vICMSDeson' in icms && icms.vICMSDeson !== undefined) {
      soma.vICMSDeson += centavos(icms.vICMSDeson);
    }
  }

  if (imposto.ipi?.grupo === 'IPITrib') {
    soma.vIPI += centavos(imposto.ipi.vIPI);
  }
  if (imposto.ii) {
    soma.vII += centavos(imposto.ii.vII);
  }
  if (det.impostoDevol) {
    soma.vIPIDevol += centavos(det.impostoDevol.ipiDevol.vIPIDevol);
  }
  if (imposto.icmsUfDest) {
    if (imposto.icmsUfDest.vFCPUFDest !== undefined) {
      soma.vFCPUFDest += centavos(imposto.icmsUfDest.vFCPUFDest);
    }
    soma.vICMSUFDest += centavos(imposto.icmsUfDest.vICMSUFDest);
    soma.vICMSUFRemet += centavos(imposto.icmsUfDest.vICMSUFRemet);
  }

  // PIS/COFINS dos itens sujeitos ao ICMS (regras 602/603): itens de serviço
  // entram nos totais do ISSQN (608/609), não nestes.
  if (icms) {
    if (vPis !== undefined) soma.vPIS += centavos(vPis);
    if (vCofins !== undefined) soma.vCOFINS += centavos(vCofins);
  }
}

function vPisDoGrupo(pis: NonNullable<Det['imposto']['pis']>): number | undefined {
  switch (pis.grupo) {
    case 'PISAliq':
    case 'PISQtde':
    case 'PISOutr':
      return pis.vPIS;
    default:
      return undefined;
  }
}

function vCofinsDoGrupo(cofins: NonNullable<Det['imposto']['cofins']>): number | undefined {
  switch (cofins.grupo) {
    case 'COFINSAliq':
    case 'COFINSQtde':
    case 'COFINSOutr':
      return cofins.vCOFINS;
    default:
      return undefined;
  }
}

function problemaDivergencia(
  code: string,
  cStat: number,
  campo: string,
  esperadoCentavos: number,
  informado: number,
): ProblemaValidacao {
  const esperado = (esperadoCentavos / 100).toFixed(2);
  return {
    severity: 'erro',
    code,
    cStat,
    campo,
    message: `Total divergente do somatório dos itens (regra W/MOC cStat ${cStat}): ${campo} informado ${informado.toFixed(2)}, soma calculada ${esperado}.`,
  };
}

/**
 * Recomputa e compara os totais (`total/ICMSTot`) contra os itens.
 * Anota problemas — nunca lança exceções.
 */
export function validaTotais(nfe: NFe): ProblemaValidacao[] {
  const problemas: ProblemaValidacao[] = [];
  const soma: SomaAcumulada = { ...SOMA_ZERADA };
  for (const det of nfe.det) {
    acumulaItem(det, soma);
  }

  const t: IcmsTot = nfe.total.icmsTot;

  const checagens: {
    code: string;
    cStat: number;
    campo: string;
    esperado: number;
    informado?: number;
  }[] = [
    { code: 'TOTAL_VPROD', cStat: 564, campo: 'vProd', esperado: soma.vProd, informado: t.vProd },
    {
      code: 'TOTAL_VFRETE',
      cStat: 535,
      campo: 'vFrete',
      esperado: soma.vFrete,
      informado: t.vFrete,
    },
    { code: 'TOTAL_VSEG', cStat: 536, campo: 'vSeg', esperado: soma.vSeg, informado: t.vSeg },
    { code: 'TOTAL_VDESC', cStat: 537, campo: 'vDesc', esperado: soma.vDesc, informado: t.vDesc },
    {
      code: 'TOTAL_VOUTRO',
      cStat: 604,
      campo: 'vOutro',
      esperado: soma.vOutro,
      informado: t.vOutro,
    },
    { code: 'TOTAL_VBC', cStat: 531, campo: 'vBC', esperado: soma.vBC, informado: t.vBC },
    { code: 'TOTAL_VICMS', cStat: 532, campo: 'vICMS', esperado: soma.vICMS, informado: t.vICMS },
    {
      code: 'TOTAL_VICMSDESON',
      cStat: 795,
      campo: 'vICMSDeson',
      esperado: soma.vICMSDeson,
      informado: t.vICMSDeson,
    },
    { code: 'TOTAL_VFCP', cStat: 861, campo: 'vFCP', esperado: soma.vFCP, informado: t.vFCP },
    { code: 'TOTAL_VBCST', cStat: 533, campo: 'vBCST', esperado: soma.vBCST, informado: t.vBCST },
    { code: 'TOTAL_VST', cStat: 534, campo: 'vST', esperado: soma.vST, informado: t.vST },
    {
      code: 'TOTAL_VFCPST',
      cStat: 862,
      campo: 'vFCPST',
      esperado: soma.vFCPST,
      informado: t.vFCPST,
    },
    {
      code: 'TOTAL_VFCPSTRET',
      cStat: 859,
      campo: 'vFCPSTRet',
      esperado: soma.vFCPSTRet,
      informado: t.vFCPSTRet,
    },
    { code: 'TOTAL_VII', cStat: 601, campo: 'vII', esperado: soma.vII, informado: t.vII },
    { code: 'TOTAL_VIPI', cStat: 538, campo: 'vIPI', esperado: soma.vIPI, informado: t.vIPI },
    {
      code: 'TOTAL_VIPIDEVOL',
      cStat: 863,
      campo: 'vIPIDevol',
      esperado: soma.vIPIDevol,
      informado: t.vIPIDevol,
    },
    { code: 'TOTAL_VPIS', cStat: 602, campo: 'vPIS', esperado: soma.vPIS, informado: t.vPIS },
    {
      code: 'TOTAL_VCOFINS',
      cStat: 603,
      campo: 'vCOFINS',
      esperado: soma.vCOFINS,
      informado: t.vCOFINS,
    },
  ];

  for (const c of checagens) {
    if (c.informado === undefined) continue;
    if (centavos(c.informado) !== c.esperado) {
      problemas.push(
        problemaDivergencia(c.code, c.cStat, `total/ICMSTot/${c.campo}`, c.esperado, c.informado),
      );
    }
  }

  // Partilha do ICMS interestadual (W04a/W04b/W04c — cStat 798/799/800).
  const partilha: {
    code: string;
    cStat: number;
    campo: string;
    esperado: number;
    informado?: number;
  }[] = [
    {
      code: 'TOTAL_VFCPUFDEST',
      cStat: 798,
      campo: 'vFCPUFDest',
      esperado: soma.vFCPUFDest,
      informado: t.vFCPUFDest,
    },
    {
      code: 'TOTAL_VICMSUFDEST',
      cStat: 799,
      campo: 'vICMSUFDest',
      esperado: soma.vICMSUFDest,
      informado: t.vICMSUFDest,
    },
    {
      code: 'TOTAL_VICMSUFREMET',
      cStat: 800,
      campo: 'vICMSUFRemet',
      esperado: soma.vICMSUFRemet,
      informado: t.vICMSUFRemet,
    },
  ];
  for (const c of partilha) {
    const informado = c.informado ?? 0;
    if (centavos(informado) !== c.esperado) {
      problemas.push(
        problemaDivergencia(c.code, c.cStat, `total/ICMSTot/${c.campo}`, c.esperado, informado),
      );
    }
  }

  // Grupo ISSQNtot (regras 605-609, itens sujeitos ao ISS):
  // 605 vServ (Σ vProd dos itens de serviço), 606 vBC, 607 vISS,
  // 608 vPIS e 609 vCOFINS (somatório dos itens de serviço).
  const iss = nfe.total.issqnTot;
  if (iss) {
    const checagensIss: {
      code: string;
      cStat: number;
      campo: string;
      esperado: number;
      informado?: number;
    }[] = [
      {
        code: 'TOTAL_VSERV',
        cStat: 605,
        campo: 'vServ',
        esperado: soma.vServ,
        informado: iss.vServ,
      },
      {
        code: 'TOTAL_VBC_ISS',
        cStat: 606,
        campo: 'vBC',
        esperado: soma.vBCIss,
        informado: iss.vBC,
      },
      { code: 'TOTAL_VISS', cStat: 607, campo: 'vISS', esperado: soma.vISS, informado: iss.vISS },
      {
        code: 'TOTAL_VPIS_ISS',
        cStat: 608,
        campo: 'vPIS',
        esperado: soma.vPisIss,
        informado: iss.vPIS,
      },
      {
        code: 'TOTAL_VCOFINS_ISS',
        cStat: 609,
        campo: 'vCOFINS',
        esperado: soma.vCofinsIss,
        informado: iss.vCOFINS,
      },
    ];
    for (const c of checagensIss) {
      if (c.informado === undefined) continue;
      if (centavos(c.informado) !== c.esperado) {
        problemas.push(
          problemaDivergencia(
            c.code,
            c.cStat,
            `total/ISSQNtot/${c.campo}`,
            c.esperado,
            c.informado,
          ),
        );
      }
    }
  }

  problemas.push(...validaMonofasico(nfe), ...validaValorTotalNf(nfe));
  problemas.push(...validaTotaisRtc(nfe));

  return problemas;
}

/** NT 2023.001 v1.51 §4.4. Totais ausentes equivalem a zero. */
function validaMonofasico(nfe: NFe): ProblemaValidacao[] {
  const campos = [
    ['qBCMono', 700, 'W06b.1-10'],
    ['vICMSMono', 967, 'W06c-10'],
    ['qBCMonoReten', 723, 'W06c.1-10'],
    ['vICMSMonoReten', 968, 'W06d-10'],
    ['qBCMonoRet', 744, 'W06d.1-10'],
    ['vICMSMonoRet', 969, 'W06e-10'],
  ] as const;
  const problemas: ProblemaValidacao[] = [];
  for (const [campo, cStat, regra] of campos) {
    if (nfe.ide.mod === 65 && cStat !== 744 && cStat !== 969) continue;
    const quantidade = campo.startsWith('q');
    const soma = nfe.det.reduce((acc, { imposto }) => {
      const icms = imposto.icms as Partial<Record<typeof campo, number>> | undefined;
      const valor = icms?.[campo] ?? 0;
      return acc + (quantidade ? Math.round(valor * 10_000) : centavos(valor));
    }, 0);
    const esperado = quantidade ? Math.round(soma / 100) : soma;
    const informado = nfe.total.icmsTot[campo] ?? 0;
    if (Math.abs(centavos(informado) - esperado) > (quantidade ? TOLERANCIA_ITEM_CENTAVOS : 0)) {
      problemas.push({
        ...problemaDivergencia(
          `TOTAL_${campo.toUpperCase()}`,
          cStat,
          `total/ICMSTot/${campo}`,
          esperado,
          informado,
        ),
        regra,
      });
    }
  }
  return problemas;
}

/**
 * W16-10 (cStat 610) — fórmula do vNF com tolerância de R$ 0,50
 * (nota *3 do Anexo I, NT 2012/003) e Exceção 3 (aceita a fórmula sem
 * subtrair o vICMSDeson). Conforme a redação oficial, a fórmula soma os
 * **campos declarados no grupo W** (vProd id:W07, vDesc id:W10, ...,
 * vServ id:W18) — que são verificados à parte contra os itens pelas regras
 * 531-609. A NT 2025.002-RTC não soma IS/IBS/CBS ao vNF: esses tributos
 * entram no `vNFTot` (W59c). Conferido à mão no XML de terceiros
 * `sped-da-nfe-rtc-completa.xml`: 6620,00 − 20,00 + 19,20 + 3,36 + 560,00
 * + 30,00 + 10,00 + 5,00 + 50,00 + 200,00 = 7477,56, sem vIS/vIBS/vCBS.
 */
function validaValorTotalNf(nfe: NFe): ProblemaValidacao[] {
  // W16-10, exceção 2: a operação de importação está fora desta regra.
  if (nfe.det.some(({ prod }) => prod.cfop.startsWith('3'))) return [];
  const problemas: ProblemaValidacao[] = [];
  const t = nfe.total.icmsTot;
  const vServ = nfe.total.issqnTot?.vServ ?? 0;
  // W16-10, exceção 1: faturamento direto de veículos exclui ST, FCP-ST e IPI devolvido.
  const faturamentoDireto = nfe.det.some(({ prod }) => prod.veicProd?.tpOp === 2);
  // NT 2023.001 v1.51, §4.4 (W16-10 atualizado).
  const adicionais = faturamentoDireto
    ? 0
    : centavos(t.vST) +
      centavos(t.vFCPST) +
      centavos(t.vIPIDevol) +
      centavos(t.vICMSMonoReten ?? 0);
  const contribuicoesSt = nfe.det.reduce((soma, { imposto }) => {
    const { pisst, cofinsst } = imposto;
    return (
      soma +
      (pisst?.indSomaPISST === 1 ? centavos(pisst.vPIS) : 0) +
      (cofinsst?.indSomaCOFINSST === 1 ? centavos(cofinsst.vCOFINS) : 0)
    );
  }, 0);

  const formulaPadrao =
    centavos(t.vProd) -
    centavos(t.vDesc) -
    centavos(t.vICMSDeson) +
    adicionais +
    centavos(t.vFrete) +
    centavos(t.vSeg) +
    centavos(t.vOutro) +
    centavos(t.vII) +
    centavos(t.vIPI) +
    centavos(vServ) +
    contribuicoesSt;

  // Exceção 3 (NT 2016.002): aceitar também sem a subtração do vICMSDeson.
  const formulaSemDeson = formulaPadrao + centavos(t.vICMSDeson);

  const vNfCentavos = centavos(t.vNF);
  const dentroPadrao = Math.abs(vNfCentavos - formulaPadrao) <= TOLERANCIA_VNF_CENTAVOS;
  const dentroSemDeson = Math.abs(vNfCentavos - formulaSemDeson) <= TOLERANCIA_VNF_CENTAVOS;

  if (!dentroPadrao && !dentroSemDeson) {
    const esperado = (formulaPadrao / 100).toFixed(2);
    problemas.push({
      severity: 'erro',
      code: 'TOTAL_VNF',
      regra: 'W16-10',
      cStat: 610,
      campo: 'total/ICMSTot/vNF',
      message: `Valor total da NF-e (${t.vNF.toFixed(2)}) diverge da fórmula W16-10${faturamentoDireto ? ' para faturamento direto de veículos' : ''} com tolerância de R$ 0,50; calculado: ${esperado}.`,
    });
  }
  return problemas;
}

/**
 * Grupo W03 da NT 2025.002-RTC v1.30: `ISTot/vIS` e os campos de
 * `IBSCBSTot` devem ser a soma dos campos correspondentes dos itens
 * (`IS/vIS`, `gIBSCBS/vBC`, `gIBSUF/vIBSUF`, `gIBSUF/gDif/vDif`, ...).
 * Comparação exata em centavos, como as demais somas do grupo W.
 */
function validaTotaisRtc(nfe: NFe): ProblemaValidacao[] {
  const problemas: ProblemaValidacao[] = [];
  const somaItens = (f: (det: Det) => number | undefined): number =>
    nfe.det.reduce((acc, det) => acc + centavos(f(det) ?? 0), 0);
  const confere = (
    code: string,
    campo: string,
    informado: number,
    esperado: number,
    oficial?: Pick<ProblemaValidacao, 'regra' | 'cStat'>,
  ): void => {
    if (centavos(informado) === esperado) return;
    problemas.push({
      severity: 'erro',
      code,
      campo,
      ...oficial,
      message: `${campo} (${informado.toFixed(2)}) difere da soma dos itens (${(esperado / 100).toFixed(2)}) — NT 2025.002-RTC, Grupo W03.`,
    });
  };

  const isTot = nfe.total.isTot;
  // PL 010b, documentação de det/vItem e total/vNFTot. Uma nota parcial
  // pode omitir vItem, então a comparação exige o conjunto completo.
  if (
    nfe.total.vNFTot !== undefined &&
    nfe.det.length > 0 &&
    nfe.det.every((d) => d.vItem !== undefined)
  ) {
    confere(
      'TOTAL_VNFTOT',
      'total/vNFTot',
      nfe.total.vNFTot,
      somaItens((d) => d.vItem),
      { regra: 'W60-10', cStat: 1094 },
    );
  }
  if (isTot) {
    confere(
      'TOTAL_VIS',
      'total/ISTot/vIS',
      isTot.vIS,
      somaItens((d) => d.imposto.is?.vIS),
    );
  }

  const tot = nfe.total.ibscbsTot;
  if (tot) {
    const g = (d: Det) => d.imposto.ibscbs?.gIBSCBS;
    confere(
      'TOTAL_VBCIBSCBS',
      'total/IBSCBSTot/vBCIBSCBS',
      tot.vBCIBSCBS,
      somaItens((d) => g(d)?.vBC),
    );
    if (tot.gIBS) {
      const c = 'total/IBSCBSTot/gIBS';
      confere(
        'TOTAL_VCREDPRES_IBS',
        `${c}/vCredPres`,
        tot.gIBS.vCredPres,
        somaItens((d) => d.imposto.ibscbs?.gCredPresOper?.gIBSCredPres?.vCredPres),
        { regra: 'W48-10', cStat: 1086 },
      );
      confere(
        'TOTAL_VIBSUF',
        `${c}/gIBSUF/vIBSUF`,
        tot.gIBS.gIBSUF.vIBSUF,
        somaItens((d) => g(d)?.gIBSUF.vIBSUF),
      );
      confere(
        'TOTAL_VDIF_IBSUF',
        `${c}/gIBSUF/vDif`,
        tot.gIBS.gIBSUF.vDif,
        somaItens((d) => g(d)?.gIBSUF.gDif?.vDif),
      );
      confere(
        'TOTAL_VDEVTRIB_IBSUF',
        `${c}/gIBSUF/vDevTrib`,
        tot.gIBS.gIBSUF.vDevTrib,
        somaItens((d) => g(d)?.gIBSUF.gDevTrib?.vDevTrib),
      );
      confere(
        'TOTAL_VIBSMUN',
        `${c}/gIBSMun/vIBSMun`,
        tot.gIBS.gIBSMun.vIBSMun,
        somaItens((d) => g(d)?.gIBSMun.vIBSMun),
      );
      confere(
        'TOTAL_VDIF_IBSMUN',
        `${c}/gIBSMun/vDif`,
        tot.gIBS.gIBSMun.vDif,
        somaItens((d) => g(d)?.gIBSMun.gDif?.vDif),
      );
      confere(
        'TOTAL_VDEVTRIB_IBSMUN',
        `${c}/gIBSMun/vDevTrib`,
        tot.gIBS.gIBSMun.vDevTrib,
        somaItens((d) => g(d)?.gIBSMun.gDevTrib?.vDevTrib),
      );
      confere(
        'TOTAL_VIBS',
        `${c}/vIBS`,
        tot.gIBS.vIBS,
        somaItens((d) => g(d)?.vIBS),
      );
    }
    if (tot.gCBS) {
      const c = 'total/IBSCBSTot/gCBS';
      confere(
        'TOTAL_VCREDPRES_CBS',
        `${c}/vCredPres`,
        tot.gCBS.vCredPres,
        somaItens((d) => d.imposto.ibscbs?.gCredPresOper?.gCBSCredPres?.vCredPres),
        { regra: 'W56a-10', cStat: 1087 },
      );
      confere(
        'TOTAL_VCBS',
        `${c}/vCBS`,
        tot.gCBS.vCBS,
        somaItens((d) => g(d)?.gCBS.vCBS),
      );
      confere(
        'TOTAL_VDIF_CBS',
        `${c}/vDif`,
        tot.gCBS.vDif,
        somaItens((d) => g(d)?.gCBS.gDif?.vDif),
      );
      confere(
        'TOTAL_VDEVTRIB_CBS',
        `${c}/vDevTrib`,
        tot.gCBS.vDevTrib,
        somaItens((d) => g(d)?.gCBS.gDevTrib?.vDevTrib),
      );
    }
    if (tot.gMono) {
      // NT 2025.002-RTC, W58-10 a W59d-10: cada montante tem seu próprio grupo no item.
      const campos = [
        ['gMonoPadrao', 'vIBSMono', 'W58-10', 1092],
        ['gMonoPadrao', 'vCBSMono', 'W59-10', 1093],
        ['gMonoReten', 'vIBSMonoReten', 'W59a-10', 1120],
        ['gMonoReten', 'vCBSMonoReten', 'W59b-10', 1121],
        ['gMonoRet', 'vIBSMonoRet', 'W59c-10', 1122],
        ['gMonoRet', 'vCBSMonoRet', 'W59d-10', 1123],
      ] as const;
      for (const [grupo, campo, regra, cStat] of campos) {
        const soma = somaItens((d) => {
          const subtotal = d.imposto.ibscbs?.gIBSCBSMono?.[grupo] as
            Partial<Record<typeof campo, number>> | undefined;
          return subtotal?.[campo];
        });
        confere(
          `TOTAL_${campo.toUpperCase()}`,
          `total/IBSCBSTot/gMono/${campo}`,
          tot.gMono[campo],
          soma,
          { regra, cStat },
        );
      }
    }
  }
  return problemas;
}

/**
 * Verificações por item:
 * - cStat 629 (I11-10): vProd = qCom × vUnCom (2 casas, tolerância R$ 0,01);
 * - cStat 630: vProd = qTrib × vUnTrib (idem);
 * - cStat 528 (regra N17-20 — MOC 7.0 Anexo I): “Se CST de ICMS = 00, 10, 20,
 *   70 e finNFe = 1: Valor ICMS difere de Base de Cálculo × Alíquota” com a
 *   tolerância R$ 0,01 da nota (*4). Regra aplicada apenas a esses CSTs;
 * - cStat 353 (regra N17-10): no CST 51, vICMS = vICMSOp − vICMSDif
 *   (aplicada se `vICMSDif` ou `vICMS` for informado, ausentes valem zero).
 */
export function validaItens(nfe: NFe): ProblemaValidacao[] {
  const problemas: ProblemaValidacao[] = [];

  for (const det of nfe.det) {
    const { prod, imposto } = det;
    const etiqueta = `[nItem:${det.nItem}]`;

    const prodCom = multiplicaCentavos(prod.qCom, prod.vUnCom);
    if (divergeItem(prodCom, prod.vProd)) {
      problemas.push({
        severity: 'erro',
        code: 'ITEM_VPROD',
        cStat: 629,
        campo: `det@nItem=${det.nItem}/prod/vProd`,
        message: `${etiqueta} valor do produto (${prod.vProd.toFixed(2)}) difere do produto qCom × vUnCom (${valorItem(prodCom)}) com tolerância de R$ 0,01.`,
      });
    }

    const prodTrib = multiplicaCentavos(prod.qTrib, prod.vUnTrib);
    if (divergeItem(prodTrib, prod.vProd)) {
      problemas.push({
        severity: 'erro',
        code: 'ITEM_VPROD_TRIB',
        cStat: 630,
        campo: `det@nItem=${det.nItem}/prod/vProd`,
        message: `${etiqueta} valor do produto (${prod.vProd.toFixed(2)}) difere do produto qTrib × vUnTrib (${valorItem(prodTrib)}) com tolerância de R$ 0,01.`,
      });
    }

    const icms = imposto.icms;
    if (!icms) continue;

    // N17-20 (cStat 528): CST 00, 10, 20 e 70 com finNFe = 1 (finalidade normal).
    const cstsProdutoBc = ['00', '10', '20', '70'];
    if (
      nfe.ide.finNFe === 1 &&
      'cst' in icms &&
      cstsProdutoBc.includes(icms.cst) &&
      'vBC' in icms &&
      icms.vBC !== undefined &&
      'pICMS' in icms &&
      icms.pICMS !== undefined &&
      'vICMS' in icms &&
      icms.vICMS !== undefined
    ) {
      const esperado = multiplicaCentavos(icms.vBC, icms.pICMS, true);
      if (divergeItem(esperado, icms.vICMS)) {
        problemas.push({
          severity: 'erro',
          code: 'ITEM_VICMS',
          cStat: 528,
          campo: `det@nItem=${det.nItem}/imposto/ICMS/vICMS`,
          message: `${etiqueta} valor do ICMS (${icms.vICMS.toFixed(2)}) difere do produto vBC × pICMS (${valorItem(esperado)}) com tolerância de R$ 0,01.`,
        });
      }
    }

    // N17-10 (cStat 353): CST 51 — vICMS = vICMSOp − vICMSDif.
    if (icms.grupo === 'ICMS51' && (icms.vICMS !== undefined || icms.vICMSDif !== undefined)) {
      const esperado = centavos(icms.vICMSOp ?? 0) - centavos(icms.vICMSDif ?? 0);
      const informado = icms.vICMS ?? 0;
      if (esperado !== centavos(informado)) {
        problemas.push({
          severity: 'erro',
          code: 'ITEM_VICMS_DIFERIDO',
          regra: 'N17-10',
          cStat: 353,
          campo: `det@nItem=${det.nItem}/imposto/ICMS/vICMS`,
          message: `${etiqueta} valor do ICMS no CST=51 (${informado.toFixed(2)}) não corresponde à diferença do ICMS operação e ICMS diferido (${(esperado / 100).toFixed(2)}).`,
        });
      }
    }
  }
  return problemas;
}
