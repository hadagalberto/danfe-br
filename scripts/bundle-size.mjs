#!/usr/bin/env node
/**
 * Orçamento de tamanho para consumidores que empacotam a biblioteca.
 *
 * Para cada import isolado abaixo, gera com esbuild um bundle
 * `--bundle --minify --format=esm --platform=browser` de um arquivo com
 * `import { X } from 'danfe-br'; console.log(X);`, resolvendo `danfe-br` para
 * o build ESM em `dist/` (exige `npm run build` antes). Falha (código 1) quando
 * um bundle passa do limite. Os limites são literais (item 9 do plano de
 * melhorias de 2026-12): quem importa só a validação ou o parser não pode
 * carregar `pdf-lib`/`@pdf-lib/fontkit`.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entrada = join(raiz, 'dist', 'index.js');
if (!existsSync(entrada)) {
  console.error('dist/index.js não existe: rode `npm run build` antes.');
  process.exit(1);
}

/** Limite em bytes do bundle minificado; `null` = só informa. */
const ORCAMENTO = [
  { nome: 'validaChaveNFe', limite: 60_000 },
  { nome: 'parseNFe', limite: 150_000 },
  { nome: 'renderDanfe', limite: null },
];

const resolveDanfeBr = {
  name: 'danfe-br-local',
  setup(construcao) {
    construcao.onResolve({ filter: /^danfe-br$/ }, () => ({ path: entrada }));
  },
};

const pastaTemporaria = join(raiz, '.tmp');
mkdirSync(pastaTemporaria, { recursive: true });
const temporario = mkdtempSync(join(pastaTemporaria, 'danfe-br-bundle-'));
let falhou = false;
try {
  for (const { nome, limite } of ORCAMENTO) {
    const arquivo = join(temporario, `${nome}.mjs`);
    writeFileSync(arquivo, `import { ${nome} } from 'danfe-br';\nconsole.log(${nome});\n`);
    const resultado = await build({
      entryPoints: [arquivo],
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'browser',
      write: false,
      logLevel: 'silent',
      plugins: [resolveDanfeBr],
    });
    const bytes = resultado.outputFiles[0].contents.byteLength;
    const passou = limite === null || bytes <= limite;
    if (!passou) falhou = true;
    const meta = limite === null ? '(sem limite)' : `limite ${limite.toLocaleString('en-US')}`;
    console.log(
      `${passou ? 'ok  ' : 'FAIL'} ${nome.padEnd(16)} ${bytes.toLocaleString('en-US').padStart(10)} bytes  ${meta}`,
    );
  }
} finally {
  rmSync(temporario, { recursive: true, force: true });
}
process.exit(falhou ? 1 : 0);
