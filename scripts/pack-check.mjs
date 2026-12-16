#!/usr/bin/env node
/**
 * Confere o tarball que `npm pack` produziria (sem gravá-lo): tamanho
 * descompactado abaixo de 2.500.000 bytes e nenhum `.map` acima de 100 KB.
 * Limites literais do item 9 do plano de melhorias de 2026-12.
 * Exige `npm run build` antes. Não publica nada.
 */
import { spawnSync } from 'node:child_process';

const LIMITE_DESCOMPACTADO = 2_500_000;
const LIMITE_MAP = 100 * 1024;

// Comando como string única: `npm` é um .cmd no Windows e exige shell, e
// passar argumentos separados com `shell: true` é depreciado (DEP0190).
const resultado = spawnSync('npm pack --dry-run --json --ignore-scripts', {
  encoding: 'utf8',
  shell: true,
  maxBuffer: 1024 * 1024,
  timeout: 60_000,
  windowsHide: true,
});
if (resultado.status !== 0) {
  process.stderr.write(resultado.stderr ?? '');
  throw new Error(`npm pack --dry-run falhou (código ${resultado.status})`);
}
// O npm 10 executa o `prepare` (tsup) mesmo com --ignore-scripts e o log do
// build vai para o stdout antes do JSON: lê a partir da linha que abre o array.
const inicioJson = resultado.stdout.search(/^\[/m);
if (inicioJson < 0) throw new Error(`npm pack não devolveu JSON:\n${resultado.stdout}`);
const [pacote] = JSON.parse(resultado.stdout.slice(inicioJson));

const erros = [];
if (pacote.unpackedSize >= LIMITE_DESCOMPACTADO) {
  erros.push(`unpackedSize ${pacote.unpackedSize} >= ${LIMITE_DESCOMPACTADO}`);
}
for (const arquivo of pacote.files) {
  if (arquivo.path.endsWith('.map') && arquivo.size > LIMITE_MAP) {
    erros.push(`${arquivo.path}: ${arquivo.size} bytes > ${LIMITE_MAP}`);
  }
}

console.log(
  `${pacote.name}@${pacote.version}: ${pacote.files.length} arquivos, ` +
    `tarball ${pacote.size} bytes, descompactado ${pacote.unpackedSize} bytes`,
);
if (erros.length > 0) {
  for (const erro of erros) console.error(`FAIL ${erro}`);
  process.exit(1);
}
console.log('ok');
