/**
 * Revisão independente, achado 2: DIFAL, FCP e ISSQN só eram exercitados
 * com XML fora do XSD. Agora que o corpus passa no XSD (tests/xsd-corpus.
 * test.ts), estes testes reconferem a leitura e o DANFE desses três caminhos
 * com valores calculados à mão a partir das regras citadas — nunca com a
 * saída da própria biblioteca.
 */
import { describe, expect, it } from 'vitest';
import { renderDanfe } from '../src/render/danfe-retrato';
import { DADOS_ADICIONAIS, ISSQN, PRODUTOS } from '../src/render/layout';
import { esperaTextoNaCaixa, fixture, itensDaPagina, textoNaCaixa } from './helpers/danfe';
import { validaLoteXsd } from './helpers/xsd-libxml';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectaEsquemaXsd } from '../src/validate/xsd';

function xml(nome: string): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', nome), 'utf8');
}

describe('fixtures de DIFAL, FCP e ISSQN são válidos no XSD', () => {
  for (const nome of ['nfe-difal.xml', 'nfe-cst-20.xml', 'nfe-issqn-conjugada.xml']) {
    it(nome, async () => {
      const conteudo = xml(nome);
      const erros = await validaLoteXsd([{ nome, conteudo }], detectaEsquemaXsd(conteudo)!.arquivo);
      expect(erros).toEqual([]);
    });
  }
});

describe('DIFAL (ICMSUFDest) — nfe-difal.xml', () => {
  // Operação SP → PR para consumidor final não contribuinte (indIEDest 9):
  // - alíquota interestadual 12% (Resolução do Senado 22/1989: Sul/Sudeste
  //   para Sul/Sudeste, exceto ES);
  // - partilha 100% para a UF de destino desde 2019 (ADCT, art. 99, V,
  //   incluído pela EC 87/2015) → pICMSInterPart 100;
  // - base única de 1.000,00, alíquota interna de destino 18% e FCP 2%:
  //   vICMSUFDest = 1.000,00 × (18% − 12%) × 100% = 60,00;
  //   vICMSUFRemet = 0,00; vFCPUFDest = 1.000,00 × 2% = 20,00.
  const proc = fixture('nfe-difal.xml');
  const uf = proc.nfe.det[0]!.imposto.icmsUfDest!;

  it('lê os valores calculados à mão', () => {
    expect(uf.pICMSInter).toBe(12);
    expect(uf.pICMSInterPart).toBe(100);
    expect(uf.vICMSUFDest).toBe(60);
    expect(uf.vICMSUFRemet).toBe(0);
    expect(uf.vFCPUFDest).toBe(20);
    expect(proc.nfe.total.icmsTot.vICMSUFDest).toBe(60);
    expect(proc.nfe.total.icmsTot.vFCPUFDest).toBe(20);
  });

  it('imprime o ICMS interestadual nas informações complementares', async () => {
    const itens = await itensDaPagina(await renderDanfe(proc), 1);
    const texto = textoNaCaixa(itens, DADOS_ADICIONAIS.informacoes);
    expect(texto).toContain('FCP UF dest 20,00');
    expect(texto).toContain('vICMS UF dest 60,00');
    expect(texto).toContain('vICMS UF remet 0,00');
  });
});

describe('FCP do item — nfe-cst-20.xml', () => {
  // CST 20: BC reduzida de 1.000,00 em 10% → 900,00; o FCP incide sobre a
  // mesma base (vBCFCP 900,00) a 2% → vFCP = 18,00. A ordem vBCFCP, pFCP,
  // vFCP é a do grupo ICMS20 no leiauteNFe_v4.00.xsd.
  const proc = fixture('nfe-cst-20.xml');

  it('lê vBCFCP, pFCP e vFCP', () => {
    const icms = proc.nfe.det[0]!.imposto.icms;
    expect(icms?.grupo).toBe('ICMS20');
    if (icms?.grupo === 'ICMS20') {
      expect(icms.vBCFCP).toBe(900);
      expect(icms.pFCP).toBe(2);
      expect(icms.vFCP).toBe(18);
    }
  });

  it('imprime o FCP abaixo do item (MOC 7.0, Anexo II §3.1.7)', async () => {
    const itens = await itensDaPagina(await renderDanfe(proc), 1);
    expect(textoNaCaixa(itens, PRODUTOS.quadro)).toContain('FCP: BC 900,00 alíq 2,00% valor 18,00');
  });
});

describe('ISSQN — nfe-issqn-conjugada.xml', () => {
  // Serviço: 100 × 20,00 = 2.000,00 de base, alíquota 5% → vISSQN 100,00.
  // No XSD o item de serviço escolhe ISSQN no lugar de ICMS.
  const proc = fixture('nfe-issqn-conjugada.xml');
  const servico = proc.nfe.det[1]!;

  it('o item de serviço tem ISSQN e não tem ICMS', () => {
    expect(servico.imposto.issqn?.vISSQN).toBe(100);
    expect(servico.imposto.icms).toBeUndefined();
    expect(servico.prod.cfop).toBe('5933');
  });

  it('imprime o quadro do ISSQN e o item de serviço', async () => {
    const itens = await itensDaPagina(await renderDanfe(proc), 1);
    esperaTextoNaCaixa(itens, ISSQN.valorServicos, '2.000,00', 'ISSQN');
    esperaTextoNaCaixa(itens, ISSQN.baseCalculo, '2.000,00', 'ISSQN');
    esperaTextoNaCaixa(itens, ISSQN.valorIssqn, '100,00', 'ISSQN');
    expect(textoNaCaixa(itens, PRODUTOS.quadro)).toContain(servico.prod.xProd);
    expect(textoNaCaixa(itens, PRODUTOS.quadro)).toContain('5933');
  });
});
