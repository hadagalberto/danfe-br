/**
 * Hook opcional de validação XSD — SPEC: “optional XSD validation hook (no
 * native libxml requirement in core)”.
 *
 * O núcleo da biblioteca **não** avalia esquemas: isso exigiria libxml2
 * nativo (ou um validador XSD completo, proibido pela lista de dependências
 * da SPEC). Em vez disso, este módulo oferece:
 *   1. `detectaEsquemaXsd(xml)` — identifica a raiz e o XSD oficial vendado
 *      correspondente (os arquivos existem em `schemas/`);
 *   2. `validaXsd(xml, validador)` — chama um validador injetado pelo
 *      integrador (que pode usar libxml, Xerces, um serviço SEFAZ etc.) e
 *      normaliza o resultado para o mesmo formato de problemas da validação
 *      estrutural (`ProblemaValidacao`);
 *   3. `validaNFeComXsd(xml, validador)` — executa a validação estrutural
 *      (`validateNFe`) e a validação XSD e devolve um único relatório.
 *
 * FONTES OFICIAIS (verificadas em 20/11/2026, fetch durante o marco 6):
 * - Portal NF-e SVRS, “Documentos → Schemas” e “Documentos → Manuais”:
 *   https://dfe-portal.svrs.rs.gov.br/NFe/Documentos — MOC 7.00 Anexo I/II
 *   (16/12/2020), pacote PL 009q (NT 2025.001, 26/06/2025), pacote PL 010b
 *   (NT 2025.002 v1.30, 07/10/2025), eventos genérico/cancelamento/CC-e
 *   (30/05/2014 e 21/12/2018). Os arquivos e suas versões também estão
 *   registrados em `schemas/README.md` deste repositório.
 * - NOTA TÉCNICA 2025.001 v1.01 — “NFC-e: Leiaute do QR-Code versão 3”
 *   (26/06/2025, publicada conforme Ato Técnico Conjunto 2/2026):
 *   https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=trSXReoZPuY=
 *   — citada aqui porque o mesmo pacote PL 009q é a fonte do XSD de NFC-e.
 *
 * Nenhuma regra de esquema é inventada: os caminhos abaixo são os arquivos
 * reais vendados em `schemas/` e as regras vêm do validador fornecido.
 */
import type { ProblemaValidacao, SeveridadeValidacao } from '../model/comum';
import type { NFeProc } from '../model/nfe';
import { parseNFe } from '../parse/nfe';
import { arr, node, parseXml } from '../parse/xml';
import { validateNFe, type ResultadoValidacaoNFe } from './validate';

/** Elemento raiz reconhecido para seleção do esquema. */
export type RaizDocumentoXsd =
  'nfeProc' | 'NFe' | 'procEventoNFe' | 'procEventoCancNFe' | 'procCCeNFe' | 'desconhecida';

/** Descritor do esquema oficial aplicável a um documento. */
export interface EsquemaXsd {
  /** Elemento raiz esperado pelo esquema. */
  readonly raiz: RaizDocumentoXsd;
  /** Caminho do XSD vendado, relativo à raiz do repositório/pacote. */
  readonly arquivo: string;
  /** Pacote de liberação / nota técnica que publicou o esquema. */
  readonly pacote: string;
  /** URL oficial de publicação do pacote. */
  readonly urlFonte: string;
}

const URL_SCHEMAS_SVRS = 'https://dfe-portal.svrs.rs.gov.br/NFe/Documentos';

/** Esquemas oficiais vendados em `schemas/` (ver schemas/README.md). */
export const ESQUEMAS_XSD: Readonly<Record<Exclude<RaizDocumentoXsd, 'desconhecida'>, EsquemaXsd>> =
  Object.freeze({
    nfeProc: Object.freeze({
      raiz: 'nfeProc',
      arquivo: 'schemas/PL_009q_NT2025_001_v1.00/procNFe_v4.00.xsd',
      pacote: 'PL 009q — NT 2025.001 v1.00',
      urlFonte: URL_SCHEMAS_SVRS,
    }),
    NFe: Object.freeze({
      raiz: 'NFe',
      arquivo: 'schemas/PL_009q_NT2025_001_v1.00/nfe_v4.00.xsd',
      pacote: 'PL 009q — NT 2025.001 v1.00',
      urlFonte: URL_SCHEMAS_SVRS,
    }),
    procEventoNFe: Object.freeze({
      raiz: 'procEventoNFe',
      arquivo: 'schemas/eventos/generico/procEventoNFe_v1.00.xsd',
      pacote: 'Evento Genérico PL v1.01',
      urlFonte: URL_SCHEMAS_SVRS,
    }),
    // Os XSDs de cancelamento e CC-e declaram a raiz global `procEventoNFe`
    // (o nome do arquivo não é o do elemento); a escolha entre eles é pelo
    // tpEvento. As chaves `procEventoCancNFe`/`procCCeNFe` ficam por
    // compatibilidade com documentos que usam esses nomes de raiz.
    procEventoCancNFe: Object.freeze({
      raiz: 'procEventoNFe',
      arquivo: 'schemas/eventos/cancelamento/procEventoCancNFe_v1.00.xsd',
      pacote: 'Evento Cancelamento PL v1.01 — NT 2018.004',
      urlFonte: URL_SCHEMAS_SVRS,
    }),
    procCCeNFe: Object.freeze({
      raiz: 'procEventoNFe',
      arquivo: 'schemas/eventos/cce/procCCeNFe_v1.00.xsd',
      pacote: 'Evento CC-e PL v1.01',
      urlFonte: URL_SCHEMAS_SVRS,
    }),
  });

const RAIZES = Object.keys(ESQUEMAS_XSD) as Exclude<RaizDocumentoXsd, 'desconhecida'>[];

const PASTA_RTC = 'schemas/PL_010b_NT2025_002_v1.30_RTC';
const ESQUEMAS_RTC = {
  NFe: Object.freeze({
    raiz: 'NFe',
    arquivo: `${PASTA_RTC}/nfe_v4.00.xsd`,
    pacote: 'PL 010b — NT 2025.002 v1.30',
    urlFonte: URL_SCHEMAS_SVRS,
  }),
  nfeProc: Object.freeze({
    raiz: 'nfeProc',
    arquivo: `${PASTA_RTC}/procNFe_v4.00.xsd`,
    pacote: 'PL 010b — NT 2025.002 v1.30 (entrada local para TNfeProc)',
    urlFonte: URL_SCHEMAS_SVRS,
  }),
} as const satisfies Record<string, EsquemaXsd>;

/**
 * Identifica a raiz do XML e o XSD oficial correspondente.
 * Retorna `undefined` para XML malformado ou raiz não reconhecida — nunca lança.
 */
export function detectaEsquemaXsd(xml: string): EsquemaXsd | undefined {
  try {
    const raiz = parseXml(xml);
    const nomeNfe = node(raiz['nfeProc']) ? 'nfeProc' : 'NFe';
    const nfe = nomeNfe === 'nfeProc' ? node(node(raiz['nfeProc'])?.['NFe']) : node(raiz['NFe']);
    const inf = node(nfe?.['infNFe']);
    const tot = node(inf?.['total']);
    if (
      tot?.['ISTot'] !== undefined ||
      tot?.['IBSCBSTot'] !== undefined ||
      tot?.['vNFTot'] !== undefined ||
      arr(inf?.['det']).some((item) => {
        const det = node(item);
        const imposto = node(det?.['imposto']);
        return (
          det?.['vItem'] !== undefined ||
          imposto?.['IS'] !== undefined ||
          imposto?.['IBSCBS'] !== undefined
        );
      })
    ) {
      return ESQUEMAS_RTC[nomeNfe];
    }
    const proc = node(raiz['procEventoNFe']);
    if (proc) {
      // tpEvento 110111 = cancelamento, 110110 = CC-e (MOC 7.0, Anexo II —
      // tabela de eventos); os demais usam o leiaute genérico.
      const infEvento = node(node(proc['evento'])?.['infEvento']);
      const tp = infEvento?.['tpEvento'];
      const tpEvento = typeof tp === 'string' || typeof tp === 'number' ? String(tp) : '';
      if (tpEvento === '110111') return ESQUEMAS_XSD.procEventoCancNFe;
      if (tpEvento === '110110') return ESQUEMAS_XSD.procCCeNFe;
      return ESQUEMAS_XSD.procEventoNFe;
    }
    for (const nome of RAIZES) {
      if (node(raiz[nome])) return ESQUEMAS_XSD[nome];
    }
  } catch {
    // XML malformado não tem esquema aplicável; o chamador reporta o problema.
  }
  return undefined;
}

/** Um problema de esquema devolvido pelo validador injetado. */
export interface ProblemaValidadorXsd {
  severity?: SeveridadeValidacao;
  code?: string;
  campo?: string;
  message: string;
  linha?: number;
  coluna?: number;
}

/** Contrato do validador XSD injetado (pode ser assíncrono). */
export interface ResultadoValidadorXsd {
  valido: boolean;
  problemas?: readonly ProblemaValidadorXsd[];
}

export type ValidadorXsd = (
  xml: string,
  esquema: EsquemaXsd,
) => ResultadoValidadorXsd | Promise<ResultadoValidadorXsd>;

/** Resultado normalizado da validação XSD. */
export interface ResultadoValidacaoXsd {
  valido: boolean;
  problemas: ProblemaValidacao[];
  esquema?: EsquemaXsd;
}

function problemaXsd(parcial: ProblemaValidadorXsd): ProblemaValidacao {
  const local = [parcial.linha, parcial.coluna].filter((n): n is number => n !== undefined);
  const sufixo = local.length > 0 ? ` (linha ${local.join(', coluna ')})` : '';
  return {
    severity: parcial.severity ?? 'erro',
    code: `XSD_${parcial.code ?? 'ERRO'}`,
    campo: parcial.campo,
    message: `${parcial.message}${sufixo}`,
  };
}

function problemaInterno(code: string, message: string): ProblemaValidacao {
  return { severity: 'erro', code: `XSD_${code}`, message };
}

function normalizaResultado(
  bruto: ResultadoValidadorXsd | undefined,
  esquema: EsquemaXsd | undefined,
): ResultadoValidacaoXsd {
  if (
    bruto == null ||
    typeof bruto !== 'object' ||
    typeof bruto.valido !== 'boolean' ||
    (bruto.problemas !== undefined &&
      (!Array.isArray(bruto.problemas) ||
        !bruto.problemas.every(
          (p) =>
            p &&
            typeof p.message === 'string' &&
            (p.severity === undefined || p.severity === 'erro' || p.severity === 'aviso'),
        )))
  ) {
    return {
      valido: false,
      problemas: [
        problemaInterno(
          'RESULTADO_INVALIDO',
          'Validador XSD injetado não devolveu { valido: boolean, problemas?: [] }.',
        ),
      ],
      esquema,
    };
  }
  const problemas = (bruto.problemas ?? []).map(problemaXsd);
  if (!bruto.valido && !problemas.some((problema) => problema.severity === 'erro')) {
    problemas.push(
      problemaInterno('INVALIDO', 'Validador XSD rejeitou o documento sem informar um erro.'),
    );
  }
  return {
    valido: problemas.every((p) => p.severity !== 'erro'),
    problemas,
    esquema,
  };
}

/**
 * Executa o validador XSD injetado e normaliza seu resultado. Nunca lança:
 * falhas do validador são reportadas como problemas (`XSD_HOOK_FALHA`).
 */
export async function validaXsd(
  xml: string,
  validador: ValidadorXsd,
): Promise<ResultadoValidacaoXsd> {
  const esquema = detectaEsquemaXsd(xml);
  if (!esquema) {
    return {
      valido: false,
      problemas: [
        problemaInterno(
          'RAIZ_DESCONHECIDA',
          'Não foi possível identificar a raiz nfeProc/NFe/procEventoNFe para escolher o XSD.',
        ),
      ],
    };
  }
  try {
    return normalizaResultado(await validador(xml, esquema), esquema);
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return {
      valido: false,
      problemas: [problemaInterno('HOOK_FALHA', `Validador XSD falhou: ${mensagem}`)],
      esquema,
    };
  }
}

/** Relatório que combina validação estrutural e validação XSD. */
export interface ResultadoValidacaoComXsd extends ResultadoValidacaoNFe {
  /** Resultado da etapa XSD (hook). */
  xsd: ResultadoValidacaoXsd;
  /** `valido` da estrutura **e** do XSD. */
  valido: boolean;
}

/**
 * Valida um `nfeProc`/`NFe` estruturalmente **e** com o validador XSD injetado.
 *
 * @throws {ParseError} se o XML não for uma NF-e/NFC-e reconhecida (o parse
 * é etapa separada; a validação em si continua reportando, nunca lançando).
 */
export async function validaNFeComXsd(
  xml: string,
  validador: ValidadorXsd,
): Promise<ResultadoValidacaoComXsd> {
  const proc: NFeProc = parseNFe(xml);
  const estrutural = validateNFe(proc);
  const xsd = await validaXsd(xml, validador);
  const problemas = [...estrutural.problemas, ...xsd.problemas];
  const erros = problemas.filter((p) => p.severity === 'erro');
  const avisos = problemas.filter((p) => p.severity === 'aviso');
  return {
    ...estrutural,
    valido: erros.length === 0,
    problemas,
    erros,
    avisos,
    xsd,
  };
}
