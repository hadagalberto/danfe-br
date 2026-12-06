#!/usr/bin/env node
/**
 * Teste de fumaça do artefato publicado (`npm pack`), visto por um consumidor.
 *
 * 1. Empacota o projeto (`npm pack`; exige `npm run build` antes).
 * 2. Instala o tarball em um diretório temporário vazio.
 * 3. Executa, sem alterações, o trecho "Fábrica de fixtures" do README como
 *    `.mjs`, acrescido de verificações: o XML gerado não é vazio e
 *    `validateNFe(parseNFe(xml)).valido === true` (o README promete
 *    "totais recomputados que passam na validação").
 * 4. `require('danfe-br')` e `require('danfe-br/fixtures')` em CommonJS.
 * 5. `tsc --noEmit --module nodenext --moduleResolution nodenext` sobre um
 *    arquivo que importa `danfe-br` e `danfe-br/fixtures`.
 *
 * Sai com código ≠ 0 em qualquer falha. Não publica nada.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';

function executa(comando, args, opcoes = {}) {
  // No Windows, use o CLI JavaScript da distribuição Node para passar
  // argumentos como dados, inclusive para caminhos com espaços.
  const npmWindows = windows && comando === 'npm';
  const executavel = npmWindows ? process.execPath : comando;
  const argumentos = npmWindows
    ? [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), ...args]
    : args;
  const resultado = spawnSync(executavel, argumentos, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 60_000,
    windowsHide: true,
    ...opcoes,
  });
  if (resultado.status !== 0) {
    process.stderr.write(resultado.stdout ?? '');
    process.stderr.write(resultado.stderr ?? '');
    throw new Error(`Falhou: ${comando} ${args.join(' ')} (código ${resultado.status})`);
  }
  return resultado.stdout;
}

function trechoDoReadme() {
  const readme = readFileSync(join(raiz, 'README.md'), 'utf8');
  const secao = readme.indexOf('### Fábrica de fixtures (`danfe-br/fixtures`)');
  if (secao < 0) throw new Error('Seção "Fábrica de fixtures" não encontrada no README.md.');
  const bloco = /```ts\r?\n([\s\S]*?)```/.exec(readme.slice(secao));
  if (!bloco) throw new Error('Bloco de código da seção "Fábrica de fixtures" não encontrado.');
  return bloco[1];
}

const pastaTemporaria = join(raiz, '.tmp');
mkdirSync(pastaTemporaria, { recursive: true });
const temporario = mkdtempSync(join(pastaTemporaria, 'danfe-br-smoke-'));
try {
  // --ignore-scripts: o build já foi feito (ver cabeçalho). O npm 10 executa
  // o `prepare` (tsup) mesmo assim e o log do build precede o JSON no stdout,
  // então a leitura começa na linha que abre o array.
  const saidaPack = executa(
    'npm',
    ['pack', '--json', '--ignore-scripts', '--pack-destination', temporario],
    {
      cwd: raiz,
    },
  );
  const inicioJson = saidaPack.search(/^\[/m);
  if (inicioJson < 0) throw new Error(`npm pack não devolveu JSON:\n${saidaPack}`);
  const [{ filename }] = JSON.parse(saidaPack.slice(inicioJson));
  const consumidor = join(temporario, 'consumidor');
  mkdirSync(consumidor);
  const manifesto = {
    name: 'consumidor-danfe-br',
    private: true,
    version: '0.0.0',
    dependencies: { 'danfe-br': `file:../${filename}` },
  };
  writeFileSync(join(consumidor, 'package.json'), JSON.stringify(manifesto, null, 2));
  // O cache já foi populado pelo npm ci do projeto. Fixe as mesmas versões
  // transitivas no consumidor para que o smoke rode sem consultar o registry.
  const lock = JSON.parse(readFileSync(join(raiz, 'package-lock.json'), 'utf8'));
  const { version, dependencies, bin, engines } = lock.packages[''];
  const runtime = Object.fromEntries(
    Object.entries(lock.packages).filter(([path, pkg]) => path && !pkg.dev),
  );
  writeFileSync(
    join(consumidor, 'package-lock.json'),
    JSON.stringify({
      name: manifesto.name,
      version: manifesto.version,
      lockfileVersion: lock.lockfileVersion,
      requires: true,
      packages: {
        '': manifesto,
        'node_modules/danfe-br': {
          version,
          resolved: `file:../${filename}`,
          dependencies,
          bin,
          engines,
        },
        ...runtime,
      },
    }),
  );
  executa('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: consumidor,
  });
  // SIL OFL 1.1, condição 2: o software que redistribui a fonte deve incluir
  // os avisos de copyright e a licença. Verifica o conteúdo na instalação.
  const caminhoOfl = join('assets', 'fonts', 'OFL.txt');
  const licenca = readFileSync(join(consumidor, 'node_modules', 'danfe-br', caminhoOfl));
  if (!licenca.equals(readFileSync(join(raiz, caminhoOfl)))) {
    throw new Error('A licença OFL instalada difere do arquivo da fonte.');
  }

  // 3. README verbatim + verificações.
  const snippet = trechoDoReadme();
  writeFileSync(
    join(consumidor, 'fixtures-readme.mjs'),
    `${snippet}
// --- verificações acrescentadas pelo smoke test ---
import { parseNFe as __parse, validateNFe as __valida } from 'danfe-br';
console.log(xml.length);
if (!(xml.length > 0)) throw new Error('XML vazio');
const __resultado = __valida(__parse(xml));
if (__resultado.valido !== true) {
  throw new Error('validateNFe reprovou o XML da fábrica: ' + JSON.stringify(__resultado.erros));
}
console.log('valido', __resultado.valido);
`,
  );
  const saida = executa(process.execPath, ['fixtures-readme.mjs'], { cwd: consumidor });
  process.stdout.write(`README fixtures: ${saida.replace(/\s+/g, ' ').trim()}\n`);

  // 4. CommonJS.
  executa(
    process.execPath,
    [
      '-e',
      "const f=require('danfe-br/fixtures');const m=require('danfe-br');if(typeof f.montaNFe!=='function'||typeof m.parseNFe!=='function')process.exit(1);",
    ],
    { cwd: consumidor },
  );
  process.stdout.write('require(): ok\n');

  // 5. Tipos com moduleResolution nodenext (ESM e CJS).
  writeFileSync(
    join(consumidor, 'tipos.mts'),
    `import { parseNFe, renderDanfe, type NFeProc } from 'danfe-br';
import { itemSintetico, montaNFe, montaNFeProc, nfeProcToXml } from 'danfe-br/fixtures';
const proc: NFeProc = montaNFeProc(montaNFe({ seed: 'x', itens: [itemSintetico({ seed: 'i', icms: { grupo: 'ICMS40', orig: 0, cst: '40' } })] }));
const pdf: Promise<Uint8Array> = renderDanfe(parseNFe(nfeProcToXml(proc)));
void pdf;
`,
  );
  writeFileSync(
    join(consumidor, 'tipos.cts'),
    `import danfe = require('danfe-br');
import fixtures = require('danfe-br/fixtures');
const nfe = fixtures.montaNFe({ seed: 'y', itens: [fixtures.itemSintetico({ seed: 'i', icms: { grupo: 'ICMS40', orig: 0, cst: '40' } })] });
const xml: string = fixtures.nfeProcToXml(fixtures.montaNFeProc(nfe));
const proc = danfe.parseNFe(xml);
void proc;
`,
  );
  const tsc = join(raiz, 'node_modules', 'typescript', 'bin', 'tsc');
  executa(
    process.execPath,
    [
      tsc,
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--moduleResolution',
      'nodenext',
      'tipos.mts',
      'tipos.cts',
    ],
    { cwd: consumidor },
  );
  process.stdout.write('tsc nodenext: ok\n');
  process.stdout.write('smoke-consumer: OK\n');
} finally {
  rmSync(temporario, { recursive: true, force: true });
}
