import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PNG } from 'pngjs';
import {
  detectaEsquemaXsd,
  encodeQrCode,
  eventosDeLote,
  parseEventoNFe,
  parseNFe,
  renderDanfe,
  renderDanfeNfce,
  renderEvento,
  toEscPos,
  validaXsd,
  validateNFe,
  verificaAssinaturaNFe,
} from '../src/index';
import { textoSimples } from './helpers/raster';
import { extraiNFe, validaLoteXsd } from './helpers/xsd-libxml';
import { validaItens, validaTotais } from '../src/validate/totais';

const fixture = (nome: string) => readFileSync(`tests/fixtures/${nome}.xml`, 'utf8');
const nota = fixture('nfe-cst-00');
const cupom = fixture('nfce-anonima');
const evento = fixture('evento-cancelamento');
const assinado = fixture('signature/signxml-nfe-cst-00');

describe('XML 1.0 (https://www.w3.org/TR/xml/)', () => {
  it.each([
    ['tags incompatíveis', nota.replace('</xNome>', '</nome>')],
    ['segunda raiz', nota + '<outro/>'],
    ['atributo duplicado', nota.replace('<nfeProc ', '<nfeProc versao="4.00" ')],
    ['caractere proibido', nota.replace('</xNome>', '\u0000</xNome>')],
  ])('rejeita %s conforme §§2.1, 2.2 e 3.1', (_caso, xml) => {
    expect(() => parseNFe(xml)).toThrow(/XML malformado/);
    expect(detectaEsquemaXsd(xml)).toBeUndefined();
  });

  it('mantém caracteres suplementares e CDATA com ampersand literal (§§2.2, 2.7)', () => {
    const xml = cupom.replace(/<qrCode>[\s\S]*?<\/qrCode>/, '<qrCode><![CDATA[ABC&🧾]]></qrCode>');
    expect(parseNFe(xml).infNFeSupl?.qrCode).toBe('ABC&🧾');
  });

  it('preserva referências fiscais repetidas na ordem do leiaute', () => {
    // PL 009q, leiauteNFe_v4.00.xsd, grupo BA: NFref tem maxOccurs=999.
    const chave = '35260110562655620245550280000217691341262140';
    const outraChave = '35260916343047489847550720003395531702576782';
    const xml = nota.replace(
      '</ide>',
      `<NFref><refNFe>${chave}</refNFe></NFref>` +
        `<NFref><refNFeSig>${outraChave}</refNFeSig></NFref>` +
        '<NFref><refNFP><cUF>35</cUF><AAMM>2601</AAMM><CPF>11144477735</CPF><IE>ISENTO</IE><mod>04</mod><serie>0</serie><nNF>1</nNF></refNFP></NFref></ide>',
    );
    expect(parseNFe(xml).nfe.ide.nfRef).toEqual([
      { refNFe: chave },
      { refNFeSig: outraChave },
      {
        refNFP: {
          cUF: 35,
          aamm: '2601',
          cpf: '11144477735',
          ie: 'ISENTO',
          mod: '04',
          serie: 0,
          nNF: 1,
        },
      },
    ]);
  });

  it('não arredonda inteiros malformados durante o parse', () => {
    // TNF (PL 009q): 1 a 9 algarismos. Além do leiaute, 2^53+1 não é representável em number.
    const xml = nota.replace(/<nNF>\d+<\/nNF>/, '<nNF>9007199254740993</nNF>');
    expect(() => parseNFe(xml)).toThrow(/nNF/);
  });

  it('limita o documento antes do parsing de texto e bytes', () => {
    // Limite operacional publicado nos READMEs. O preenchimento é sintético.
    const xml = nota + ' '.repeat(16 * 1024 * 1024);
    expect(() => parseNFe(xml)).toThrow(/16 Mi/);
    expect(() => parseNFe(new TextEncoder().encode(xml))).toThrow(/16 Mi/);
  });

  it('rejeita um DTD externo antes de entregar o XML ao validador injetado', async () => {
    const xml = nota.replace(
      '?>',
      '?>\n<!DOCTYPE nfeProc SYSTEM "https://example.invalid/fiscal.dtd">',
    );
    const hook = vi.fn(() => ({ valido: true }));
    expect(() => parseNFe(xml)).toThrow(/DOCTYPE/);
    expect((await validaXsd(xml, hook)).valido).toBe(false);
    expect(hook).not.toHaveBeenCalled();
  });

  it('preserva a leitura de fragmentos na API de lote de eventos', () => {
    // A API aceita a declaração no início e múltiplos procEventoNFe no fragmento.
    // Os valores vêm dos XMLs sintéticos de cancelamento e CC-e.
    const cce = fixture('evento-cce').replace(/^<\?xml[^>]*\?>/, '');
    const lote = eventosDeLote(evento + cce);
    expect(lote.map(({ evento: e }) => e.infEvento.tpEvento)).toEqual(['110111', '110110']);
    expect(() => parseEventoNFe(evento + cce)).toThrow(/XML malformado/);
  });
});

describe('XMLDSig do infNFe (MOC 7.0, Visão Geral §4.2.4)', () => {
  it('exige que a NF-e assinada seja a própria raiz ou filha direta de nfeProc', () => {
    // Controle positivo e assinatura emitida pelo signxml, sem recriar a assinatura no teste.
    expect(verificaAssinaturaNFe(assinado).valido).toBe(true);
    const outroDocumento = assinado.replace(/(<\/?)(nfeProc)\b/g, '$1outro');
    expect(verificaAssinaturaNFe(outroDocumento).valido).toBe(false);
  });

  it('reporta transformação fora do perfil mesmo quando o digest aritmético confere', () => {
    const xml = assinado.replace('#enveloped-signature"', '#transformacao-inexistente"');
    expect(verificaAssinaturaNFe(xml).erros).toContainEqual(expect.stringMatching(/Transform/));
  });

  it('rejeita XML malformado em vez de validar somente os nós assinados', () => {
    // XML 1.0 §§2.2 e 4.1: a referência decimal a zero nunca é um caractere XML.
    const xml = assinado.replace('</nfeProc>', '<controle>&#0;</controle></nfeProc>');
    expect(verificaAssinaturaNFe(xml).valido).toBe(false);
  });
});

describe('situação fiscal', () => {
  it.each(['chave', 'ambiente', 'número'] as const)(
    'não autoriza se o protocolo tiver %s divergente ou ausente',
    async (campo) => {
      // Anexo I, grupo PR (chNFe, tpAmb e nProt), e Anexo II §3.9.1.
      const proc = parseNFe(nota);
      const prot = proc.protNFe!;
      if (campo === 'chave') prot.chNFe = parseNFe(cupom).nfe.chave;
      if (campo === 'ambiente') prot.tpAmb = 2;
      if (campo === 'número') delete prot.nProt;
      expect(validateNFe(proc).situacaoProtocolo).toMatchObject({
        autorizada: false,
        semValorFiscal: true,
      });
      const texto = (await textoSimples(await renderDanfe(proc))).join(' ');
      expect(texto).toContain('SEM VALOR FISCAL');
      expect(texto).not.toContain('000000622619451');
    },
  );

  it('só aplica o cancelamento à chave vinculada pelo evento', async () => {
    // MOC 7.0, Visão Geral §5.8.5: cStat 135 exige vínculo com a respectiva NF-e.
    const outro = parseEventoNFe(evento);
    const proc = parseNFe(nota);
    const opcoes = { eventos: [outro], layout: 'paisagem' as const };
    expect((await textoSimples(await renderDanfe(proc, opcoes))).join(' ')).not.toContain(
      'CANCELADA',
    );
    outro.evento.infEvento.chNFe = proc.nfe.chave;
    outro.retEvento.infEvento.chNFe = proc.nfe.chave;
    if (
      outro.evento.infEvento.detEvento.tipo === '110111' &&
      'nProt' in outro.evento.infEvento.detEvento
    ) {
      outro.evento.infEvento.detEvento.nProt = proc.protNFe!.nProt!;
    }
    expect((await textoSimples(await renderDanfe(proc, opcoes))).join(' ')).toContain('CANCELADA');
  });

  it('não carimba CANCELADO em pedido de cancelamento rejeitado', async () => {
    // MOC Visão Geral §5.8.5: 135 é registrado e vinculado, 136 é não vinculado.
    const proc = parseEventoNFe(evento);
    proc.retEvento.infEvento.cStat = 136;
    proc.retEvento.infEvento.xMotivo = 'Evento registrado, mas não vinculado à NF-e';
    const texto = (await textoSimples(await renderEvento(proc))).join(' ');
    expect(texto).toContain('PEDIDO DE CANCELAMENTO');
    expect(texto).not.toContain('CANCELADO');
    expect(texto).toContain('136');
  });

  it('NFC-e normal sem protocolo tem a indicação sem valor fiscal no PDF e no ESC/POS', async () => {
    const proc = parseNFe(cupom);
    delete proc.protNFe;
    // SPEC §Parsing and model e Manual DANFE NFC-e v6.0, divisões VII e VIII.
    expect((await textoSimples(await renderDanfeNfce(proc))).join(' ')).toContain(
      'SEM VALOR FISCAL',
    );
    expect(Buffer.from(toEscPos(proc)).toString('latin1')).toContain('SEM VALOR FISCAL');
  });

  it('imprime o instante de autorização da NFC-e no fuso da emissão, inclusive na véspera', async () => {
    // Manual DANFE NFC-e v6.0 §3.1.7: 02:00 UTC equivale às 23:00 do dia anterior em UTC−03.
    const proc = parseNFe(cupom);
    proc.nfe.ide.dhEmi = '2026-01-31T22:59:00-03:00';
    proc.protNFe!.dhRecbto = '2026-02-01T02:00:00+00:00';
    expect((await textoSimples(await renderDanfeNfce(proc))).join(' ')).toMatch(
      /31\/01\/2026\s*23:00:00/,
    );
    expect(Buffer.from(toEscPos(proc)).toString('latin1')).toContain('31/01/2026 23:00:00');
  });
});

describe('hook XSD', () => {
  it('seleciona o leiaute RTC tanto para NFe como para nfeProc e valida todo o envelope', async () => {
    // Portal Nacional, PL 010b. O leiaute oficial declara TNFe e TNfeProc.
    const xml = fixture('nfe-rtc-ibscbs');
    for (const [entrada, arquivo] of [
      [xml, 'procNFe_v4.00.xsd'],
      [extraiNFe(xml), 'nfe_v4.00.xsd'],
    ]) {
      const caminho = `schemas/PL_010b_NT2025_002_v1.30_RTC/${arquivo}`;
      expect(detectaEsquemaXsd(entrada!)?.arquivo).toBe(caminho);
      expect(await validaLoteXsd([{ nome: 'rtc.xml', conteudo: entrada! }], caminho)).toEqual([]);
    }
    const xsd = detectaEsquemaXsd(xml)!;
    const semProtocolo = xml.replace(/<protNFe\b[\s\S]*?<\/protNFe>/, '');
    expect(await validaLoteXsd([{ nome: 'rtc.xml', conteudo: semProtocolo }], xsd.arquivo)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mensagem: expect.stringContaining('protNFe') }),
      ]),
    );
  });

  it('preserva a rejeição do validador quando o diagnóstico só tem avisos', async () => {
    expect(
      await validaXsd(nota, () => ({
        valido: false,
        problemas: [{ severity: 'aviso', message: 'aviso do motor' }],
      })),
    ).toMatchObject({
      valido: false,
      problemas: expect.arrayContaining([
        expect.objectContaining({ code: 'XSD_INVALIDO', severity: 'erro' }),
      ]),
    });
  });

  it.each([null, { valido: true, problemas: {} }])(
    'reporta retorno inválido do hook (%j)',
    async (bruto) => {
      const validador = (() => bruto) as unknown as Parameters<typeof validaXsd>[1];
      expect(await validaXsd(nota, validador)).toMatchObject({
        valido: false,
        problemas: [{ code: 'XSD_RESULTADO_INVALIDO' }],
      });
    },
  );
});

describe('regras de totais (MOC 7.0, Anexo I)', () => {
  it('confere os totais RTC monofásicos nos três grupos de origem', () => {
    // NT 2025.002-RTC, W58-10 a W59d-10: cada total tem um campo de origem.
    // Dois itens iguais: 2 × (1, 2, 3, 4, 5, 6) = (2, 4, 6, 8, 10, 12).
    const nfe = parseNFe(cupom).nfe;
    for (const det of nfe.det) {
      det.imposto.ibscbs = {
        cst: '620',
        cClassTrib: '620001',
        gIBSCBSMono: {
          gMonoPadrao: { qBCMono: 1, adRemIBS: 1, adRemCBS: 2, vIBSMono: 1, vCBSMono: 2 },
          gMonoReten: {
            qBCMonoReten: 1,
            adRemIBSReten: 3,
            adRemCBSReten: 4,
            vIBSMonoReten: 3,
            vCBSMonoReten: 4,
          },
          gMonoRet: {
            qBCMonoRet: 1,
            adRemIBSRet: 5,
            adRemCBSRet: 6,
            vIBSMonoRet: 5,
            vCBSMonoRet: 6,
          },
          vTotIBSMonoItem: 4,
          vTotCBSMonoItem: 6,
        },
      };
    }
    const mono = {
      vIBSMono: 2,
      vCBSMono: 4,
      vIBSMonoReten: 6,
      vCBSMonoReten: 8,
      vIBSMonoRet: 10,
      vCBSMonoRet: 12,
    };
    nfe.total.ibscbsTot = { vBCIBSCBS: 0, gMono: mono };
    expect(validaTotais(nfe)).toEqual([]);
    Object.assign(mono, {
      vIBSMono: 0,
      vCBSMono: 0,
      vIBSMonoReten: 0,
      vCBSMonoReten: 0,
      vIBSMonoRet: 0,
      vCBSMonoRet: 0,
    });
    expect(validaTotais(nfe).map((p) => p.cStat)).toEqual([1092, 1093, 1120, 1121, 1122, 1123]);
  });

  it('confere os créditos presumidos de IBS e CBS separadamente', () => {
    // NT 2025.002-RTC, W48-10 e W56a-10: a soma é específica ao tributo.
    const nfe = parseNFe(fixture('nfe-rtc-ibscbs')).nfe;
    nfe.det[0]!.imposto.ibscbs!.gCredPresOper = {
      vBCCredPres: 100,
      cCredPres: '01',
      gIBSCredPres: { pCredPres: 1, vCredPres: 1 },
      gCBSCredPres: { pCredPres: 2, vCredPres: 2 },
    };
    const tot = nfe.total.ibscbsTot!;
    tot.gIBS!.vCredPres = 1;
    tot.gCBS!.vCredPres = 2;
    expect(validaTotais(nfe)).toEqual([]);
    tot.gIBS!.vCredPres = 2;
    tot.gCBS!.vCredPres = 1;
    expect(validaTotais(nfe).map((p) => p.cStat)).toEqual([1086, 1087]);
  });
  it('compara vNFTot com a soma dos vItem, sem usar vNF como substituto', () => {
    // PL 010b, documentação de det/vItem e total/vNFTot: 101,25 + 52,35 = 153,60.
    const nfe = parseNFe(cupom).nfe;
    nfe.det[0]!.vItem = 101.25;
    nfe.det[1]!.vItem = 52.35;
    nfe.total.vNFTot = 153.6;
    expect(validaTotais(nfe).map((p) => p.code)).not.toContain('TOTAL_VNFTOT');
    nfe.total.vNFTot = 153.61;
    expect(validaTotais(nfe).map((p) => p.code)).toContain('TOTAL_VNFTOT');
  });
  it('confere ICMS monofásico retido e inclui o valor no vNF', () => {
    // NT 2023.001 v1.51 §4.4: W06d-10 soma itens e W16-10 inclui vICMSMonoReten.
    // No fixture CST 15, são R$ 1.659,12 do produto mais R$ 20,00 de retenção.
    const nfe = parseNFe(fixture('nfe-cst-15')).nfe;
    expect(nfe.total.icmsTot).toMatchObject({ vProd: 1659.12, vICMSMonoReten: 20, vNF: 1679.12 });
    expect(validaTotais(nfe)).toEqual([]);
    nfe.total.icmsTot.vNF = 1659.12;
    expect(validaTotais(nfe)).toContainEqual(expect.objectContaining({ cStat: 610 }));
    delete nfe.total.icmsTot.vICMSMonoReten;
    expect(validaTotais(nfe)).toContainEqual(expect.objectContaining({ cStat: 968 }));
  });

  it('soma PIS-ST e COFINS-ST somente quando o indicador manda compor vNF', () => {
    // NT 2023.001 v1.51 §4.4, W16-10: 100,00 + 1,00 + 2,00 = 103,00.
    const nfe = parseNFe(
      nota
        .replace(
          '</COFINS>',
          '</COFINS>' +
            '<COFINSST><vBC>100.00</vBC><pCOFINS>2.00</pCOFINS><vCOFINS>2.00</vCOFINS><indSomaCOFINSST>1</indSomaCOFINSST></COFINSST>',
        )
        .replace(
          '</PIS>',
          '</PIS><PISST><vBC>100.00</vBC><pPIS>1.00</pPIS><vPIS>1.00</vPIS><indSomaPISST>1</indSomaPISST></PISST>',
        ),
    ).nfe;
    Object.assign(nfe.total.icmsTot, {
      vProd: 100,
      vDesc: 0,
      vICMSDeson: 0,
      vST: 0,
      vFCPST: 0,
      vFrete: 0,
      vSeg: 0,
      vOutro: 0,
      vII: 0,
      vIPI: 0,
      vIPIDevol: 0,
      vNF: 103,
    });
    expect(validaTotais(nfe).map((p) => p.cStat)).not.toContain(610);
    nfe.det[0]!.imposto.pisst!.indSomaPISST = 0;
    expect(validaTotais(nfe).map((p) => p.cStat)).toContain(610);
    nfe.total.icmsTot.vNF = 102;
    expect(validaTotais(nfe).map((p) => p.cStat)).not.toContain(610);
  });

  it('trata a partilha omitida como zero e confere o somatório dos itens', () => {
    // MOC Anexo I W04e-10: o fixture DIFAL informa R$ 60,00 no item.
    const nfe = parseNFe(fixture('nfe-difal')).nfe;
    expect(nfe.total.icmsTot.vICMSUFDest).toBe(60);
    expect(validaTotais(nfe).map((p) => p.cStat)).not.toContain(799);
    delete nfe.total.icmsTot.vICMSUFDest;
    expect(validaTotais(nfe).map((p) => p.cStat)).toContain(799);
  });
  it('arredonda 1 × 1,005 a 1,01 antes de aplicar a tolerância de um centavo', () => {
    // I11-10/I11-20, nota *4: 1,02 dista R$ 0,01 do valor arredondado
    // e 0,99 dista R$ 0,02. É o decimal 1,005 que define o meio centavo.
    const nfe = parseNFe(nota).nfe;
    const prod = nfe.det[0]!.prod;
    Object.assign(prod, { qCom: 1, qTrib: 1, vUnCom: 1.005, vUnTrib: 1.005, vProd: 1.02 });
    const codigos = () => validaItens(nfe).map((p) => p.cStat);
    expect(codigos()).not.toContain(629);
    expect(codigos()).not.toContain(630);
    prod.vProd = 0.99;
    expect(codigos()).toEqual(expect.arrayContaining([629, 630]));
  });

  it('não aplica W16-10 a CFOP de importação, mas continua validando vProd', () => {
    // W16-10, exceção 2: operação de importação (CFOP começa com 3).
    const nfe = parseNFe(nota).nfe;
    nfe.det[0]!.prod.cfop = '3102';
    nfe.total.icmsTot.vNF += 10;
    expect(validaTotais(nfe).map((p) => p.cStat)).not.toContain(610);
    nfe.total.icmsTot.vProd += 1;
    expect(validaTotais(nfe).map((p) => p.cStat)).toContain(564);
    nfe.det[0]!.prod.cfop = '5102';
    expect(validaTotais(nfe).map((p) => p.cStat)).toContain(610);
  });

  it('exclui ST, FCP-ST e IPI devolvido da fórmula de faturamento direto de veículos', () => {
    // W16-10, exceção 1: 100,00 + 10,00 de frete = 110,00 mesmo com ST de 5,00.
    const xml = nota.replace('</prod>', '<veicProd><tpOp>2</tpOp></veicProd></prod>');
    const nfe = parseNFe(xml).nfe;
    const tot = nfe.total.icmsTot;
    Object.assign(tot, {
      vProd: 100,
      vDesc: 0,
      vICMSDeson: 0,
      vST: 5,
      vFCPST: 2,
      vFrete: 10,
      vSeg: 0,
      vOutro: 0,
      vII: 0,
      vIPI: 0,
      vIPIDevol: 1,
      vNF: 110,
    });
    expect(validaTotais(nfe).map((p) => p.cStat)).not.toContain(610);
    tot.vNF = 118;
    expect(validaTotais(nfe).map((p) => p.cStat)).toContain(610);
  });

  it('CST 51 aplica N17-10 quando só vICMS está presente', () => {
    const nfe = parseNFe(fixture('nfe-cst-51')).nfe;
    const icms = nfe.det[0]!.imposto.icms;
    if (icms?.grupo !== 'ICMS51') throw new Error('Esperado CST 51');
    // N17-10: ausentes valem zero. 3,00 − 0,00 = 3,00, sem tolerância *4.
    delete icms.vICMSDif;
    icms.vICMSOp = 3;
    icms.vICMS = 3;
    expect(validaItens(nfe).map((p) => p.cStat)).not.toContain(353);
    icms.vICMS = 3.01;
    expect(validaItens(nfe).map((p) => p.cStat)).toContain(353);
  });
});

describe('saídas PDF, QR e ESC/POS', () => {
  it('limita as dimensões de um PNG válido antes de incorporar o logo', async () => {
    // W3C PNG §11.2.2 e limite publicado no README. Uma única linha mantém
    // o teste pequeno mesmo quando a dimensão horizontal está acima do limite.
    const logo = PNG.sync.write(new PNG({ width: 4097, height: 1 }));
    await expect(renderDanfe(parseNFe(nota), { logo })).rejects.toThrow(/4096 pixels/);
  });
  it('reparte 277 itens em dez folhas e preserva a ordem', async () => {
    // Anexo II §3.5 e medição documentada em folhas-continuacao.test.ts:
    // 12 na primeira folha + 8 folhas com 33 + 1 item na décima folha.
    const proc = parseNFe(fixture('nfe-muitos-itens-120'));
    const modelo = proc.nfe.det[0]!;
    const codigos = Array.from({ length: 277 }, (_, i) => `AUD${String(i + 1).padStart(3, '0')}`);
    proc.nfe.det = codigos.map((cProd, i) => ({
      ...modelo,
      nItem: i + 1,
      prod: { ...modelo.prod, cProd },
    }));
    const paginas = await textoSimples(await renderDanfe(proc));
    expect(paginas).toHaveLength(10);
    expect(paginas.flatMap((p) => p.match(/AUD\d{3}/g) ?? [])).toEqual(codigos);
    expect(paginas[9]).toMatch(/FOLHA\s+10\/10/);
  });
  it('gera os mesmos bytes de PDF em datas diferentes', async () => {
    // SPEC §Rendering: saída determinística. Duas datas separadas por um ano
    // garantem que a precisão de segundo do PDF não mascare a diferença.
    const proc = parseNFe(nota);
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const primeiro = Buffer.from(await renderDanfe(proc));
      vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
      expect(primeiro.equals(Buffer.from(await renderDanfe(proc)))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([{ versaoMinima: 1.5 }, { versaoMaxima: NaN }, { mascara: 0.5 }])(
    'rejeita índices QR não inteiros (%j)',
    (opcoes) => {
      // ISO/IEC 18004: versões 1–40 e identificadores de máscara 0–7.
      expect(() => encodeQrCode('ABC', opcoes)).toThrow(RangeError);
    },
  );

  it('rejeita QR acima do comprimento do comando Epson, contado em bytes', () => {
    // Epson GS ( k, função 180: pL + 256*pH ≤ 7092, com 3 bytes de cabeçalho.
    const proc = parseNFe(cupom);
    proc.infNFeSupl!.qrCode = 'é'.repeat(3545);
    expect(() => toEscPos(proc)).toThrow(/7089 bytes/);
  });

  it('emite caracteres de controle dos campos como texto seguro', () => {
    // Epson ESC/POS: ESC/GS introduzem comandos. Somente o formatador pode emiti-los.
    const proc = parseNFe(cupom);
    proc.nfe.emit.xNome = 'EMITENTE\u001bX\u001dY';
    const bytes = Buffer.from(toEscPos(proc));
    expect(bytes.includes('EMITENTE?X?Y')).toBe(true);
  });
});
