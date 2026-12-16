/**
 * Gera as imagens douradas (golden PNGs) dos testes de regressão visual.
 * Execute com `npm run golden` após alterações intencionais no leiaute.
 *
 * As imagens são rasterizações determinísticas de PDFs produzidos a partir
 * das fixtures versionadas, usando pdf.js + @napi-rs/canvas (binários
 * pré-compilados para todos os sistemas operacionais).
 *
 * Antes de gravar, cada DANFE (retrato/paisagem) passa pelo oráculo de
 * geometria independente (tests/helpers/geometria.ts): se houver texto
 * sobreposto, riscado por linha ou cruzado por linha vertical, ou texto
 * truncado com "…", o script aborta sem gravar nada — uma imagem dourada não
 * pode congelar um defeito de leiaute.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { parseEventoNFe } from '../src/parse/evento';
import { parseNFe } from '../src/parse/nfe';
import { renderDanfe, type OpcoesRenderDanfe } from '../src/render/danfe-retrato';
import { renderDanfeNfce, type OpcoesRenderDanfeNfce } from '../src/render/danfe-nfce';
import { renderEvento } from '../src/render/evento';
import { problemasGeometricos } from '../tests/helpers/geometria';
import { rasteriza, textoSimples } from '../tests/helpers/raster';

interface CasoGolden {
  arquivo: string;
  nome: string;
  renderizador?: 'retrato' | 'paisagem' | 'nfce' | 'evento';
  opcoes?: OpcoesRenderDanfe & OpcoesRenderDanfeNfce;
  /** Quantidade máxima de páginas a versionar. */
  limite?: number;
}

const CASOS: readonly CasoGolden[] = [
  { arquivo: 'nfe-cst-00.xml', nome: 'cst-00' },
  { arquivo: 'nfe-duplicatas.xml', nome: 'duplicatas' },
  { arquivo: 'nfe-homologacao.xml', nome: 'homologacao' },
  { arquivo: 'nfe-denegada.xml', nome: 'denegada' },
  { arquivo: 'nfe-muitos-itens-60.xml', nome: 'muitos-itens', limite: 2 },
  { arquivo: 'nfe-cst-00.xml', nome: 'paisagem-cst-00', renderizador: 'paisagem' },
  { arquivo: 'nfce-consumidor-cpf.xml', nome: 'nfce-80', renderizador: 'nfce' },
  {
    arquivo: 'nfce-consumidor-cpf.xml',
    nome: 'nfce-58',
    renderizador: 'nfce',
    opcoes: { larguraMm: 58 },
  },
  { arquivo: 'evento-cancelamento.xml', nome: 'evento-cancelamento', renderizador: 'evento' },
  { arquivo: 'evento-cce.xml', nome: 'evento-cce', renderizador: 'evento' },
];

const destino = resolve(process.env.DANFE_BR_GOLDEN_DIR ?? 'tests/golden');
mkdirSync(destino, { recursive: true });

/** Falha se o PDF tiver qualquer defeito apontado pelos oráculos independentes. */
async function verificaLeiaute(nome: string, pdf: Uint8Array): Promise<void> {
  const problemas = await problemasGeometricos(pdf);
  const truncados = (await textoSimples(pdf)).filter((pagina) => pagina.includes('…'));
  const total =
    problemas.sobrepostos.length +
    problemas.riscados.length +
    problemas.cruzamentos.length +
    truncados.length;
  if (total > 0) {
    throw new Error(
      `${nome}: leiaute com defeitos — nenhuma imagem foi gravada.\n` +
        JSON.stringify({ ...problemas, paginasComReticencias: truncados.length }, null, 2),
    );
  }
}

const gerados: { nome: string; pdf: Uint8Array; limite?: number }[] = [];
for (const caso of CASOS) {
  const xml = readFileSync(resolve('tests/fixtures', caso.arquivo), 'utf8');
  let pdf: Uint8Array;
  switch (caso.renderizador ?? 'retrato') {
    case 'paisagem':
      pdf = await renderDanfe(parseNFe(xml), { ...caso.opcoes, layout: 'paisagem' });
      break;
    case 'nfce':
      pdf = await renderDanfeNfce(parseNFe(xml), caso.opcoes);
      break;
    case 'evento':
      pdf = await renderEvento(parseEventoNFe(xml));
      break;
    default:
      pdf = await renderDanfe(parseNFe(xml), caso.opcoes);
  }
  const renderizador = caso.renderizador ?? 'retrato';
  if (renderizador === 'retrato' || renderizador === 'paisagem') {
    await verificaLeiaute(caso.nome, pdf);
  }
  gerados.push({ nome: caso.nome, pdf, limite: caso.limite });
}

for (const { nome, pdf, limite } of gerados) {
  const paginas = await rasteriza(pdf, 1.0);
  const quantidade = Math.min(paginas.length, limite ?? paginas.length);
  for (let indice = 0; indice < quantidade; indice++) {
    const pagina = paginas[indice]!;
    const png = new PNG({ width: pagina.largura, height: pagina.altura });
    png.data = Buffer.from(pagina.pixels);
    const caminho = resolve(destino, `${nome}-p${indice + 1}.png`);
    writeFileSync(caminho, PNG.sync.write(png));
    console.log(`${caminho} (${pagina.largura}x${pagina.altura})`);
  }
  console.log(`${nome}: ${paginas.length} página(s)`);
}
