/**
 * Os exemplos ```ts de README.md e README.en.md rodam como estão escritos.
 *
 * Cada bloco é gravado em `.tmp/readme-check/` (dentro do pacote, para que
 * `import ... from 'danfe-br'` resolva o próprio pacote pelos `exports`, como
 * para um consumidor) e então:
 *
 * 1. todos são checados com `tsc --noEmit --strict --module nodenext
 *    --moduleResolution nodenext` (tipos do build em `dist/`);
 * 2. cada um é executado com `tsx` a partir da raiz do repositório (os
 *    exemplos leem fixtures de `tests/fixtures/`) e precisa sair com 0.
 *
 * Também não pode haver contagens de testes escritas à mão (item 11 do plano
 * de melhorias de 2026-12: o README dizia "313 testes" com 331 na suíte).
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const READMES = ['README.md', 'README.en.md'] as const;
const PASTA = resolve('.tmp/readme-check');

interface Bloco {
  readme: string;
  indice: number;
  linha: number;
  codigo: string;
}

function blocos(readme: string): Bloco[] {
  const texto = readFileSync(resolve(readme), 'utf8').replace(/\r\n/g, '\n');
  const encontrados: Bloco[] = [];
  const padrao = /```ts\n([\s\S]*?)\n```/g;
  let achado: RegExpExecArray | null;
  while ((achado = padrao.exec(texto)) !== null) {
    const antes = texto.slice(0, achado.index).trimEnd();
    encontrados.push({
      readme,
      indice: encontrados.length + 1,
      linha: antes.split('\n').length + 1,
      codigo: achado[1]!,
    });
  }
  return encontrados;
}

const TODOS = READMES.flatMap(blocos);

function arquivo(bloco: Bloco): string {
  return join(PASTA, `${bloco.readme.replace(/\W/g, '-')}-${bloco.indice}.ts`);
}

function node(args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, args, {
    cwd: resolve('.'),
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 20_000,
    env,
  });
}

describe('exemplos dos READMEs', () => {
  beforeAll(() => {
    rmSync(PASTA, { recursive: true, force: true });
    mkdirSync(PASTA, { recursive: true });
    for (const bloco of TODOS) {
      // Cada arquivo é um módulo ES (o pacote é "type": "module").
      writeFileSync(arquivo(bloco), `${bloco.codigo}\nexport {};\n`);
    }
  });

  it('há exemplos ts nos dois READMEs, e nenhum está marcado para pular', () => {
    for (const readme of READMES) {
      expect(TODOS.filter((bloco) => bloco.readme === readme).length).toBeGreaterThan(5);
    }
    for (const readme of READMES) {
      expect(readFileSync(readme, 'utf8')).not.toContain('readme-check: skip');
    }
  });

  it('typecheck com tsc (nodenext, strict) importando pelo nome do pacote', () => {
    const resultado = node([
      resolve('node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--moduleResolution',
      'nodenext',
      '--target',
      'es2022',
      '--types',
      'node',
      '--skipLibCheck',
      ...TODOS.map(arquivo),
    ]);
    expect(resultado.stdout + resultado.stderr).toBe('');
    expect(resultado.status).toBe(0);
  }, 120_000);

  for (const bloco of TODOS) {
    it(`${bloco.readme} bloco ${bloco.indice} (linha ${bloco.linha}) executa e sai com 0`, () => {
      const resultado = node([resolve('node_modules/tsx/dist/cli.mjs'), arquivo(bloco)]);
      expect(resultado.stderr).toBe('');
      expect(resultado.status).toBe(0);
    }, 60_000);
  }

  for (const readme of READMES) {
    it(`${readme}: executa todos os exemplos da CLI e verifica PDFs, JSON e códigos de saída`, () => {
      const texto = readFileSync(readme, 'utf8').replace(/\r\n/g, '\n');
      const bloco = [...texto.matchAll(/```bash\n([\s\S]*?)\n```/g)].find((m) =>
        m[1]?.includes('node dist/cli.js'),
      )?.[1];
      expect(bloco).toBeDefined();
      const linhas = bloco!.replace(/\\\n\s*/g, ' ').split('\n');
      const pasta = join(PASTA, readme);
      for (const linha of linhas) {
        const comando = linha.split('#', 1)[0]!.trim();
        if (!comando) continue;
        // A linha de preparação é equivalente em Windows e Unix via node:fs.
        const lote = /^mkdir -p (\S+) && cp (\S+) (\S+) (\S+)\/$/.exec(comando);
        if (lote) {
          const destino = join(pasta, lote[4]!);
          mkdirSync(destino, { recursive: true });
          for (const origem of [lote[2]!, lote[3]!]) {
            copyFileSync(origem, join(destino, origem.split('/').at(-1)!));
          }
          continue;
        }
        expect(comando).toMatch(/^node dist\/cli\.js /);
        const [, ...args] = comando
          .split(/\s+/)
          .map((arg) => (arg.startsWith('.tmp/') ? join(pasta, arg) : arg));
        const resultado = node(args);
        expect(resultado.error).toBeUndefined();
        expect(resultado.stderr).toBe('');
        expect(resultado.status).toBe(0);
        if (args.includes('--json')) {
          // Literais de tests/fixtures/nfe-cst-00.xml e MOC B06/PR06.
          expect(JSON.parse(resultado.stdout).arquivos).toMatchObject([
            {
              chave: '35260110562655620245550280000217691341262140',
              modelo: 55,
              emitente: 'Indústria Vale Verde Ltda',
              validacao: { valido: true },
            },
          ]);
        } else if (args.includes('--help')) {
          expect(resultado.stdout).toContain('Uso: danfe');
        } else if (args.includes('--version')) {
          const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
            version: string;
          };
          expect(resultado.stdout.trim()).toBe(`danfe-br ${version}`);
        } else {
          expect(resultado.stdout).toBe('');
        }
      }
      for (const caminho of [
        'nota.pdf',
        'nota-paisagem.pdf',
        'cupom.pdf',
        'pdfs/nfe-cst-00.pdf',
        'pdfs/nfe-duplicatas.pdf',
      ]) {
        // ISO 32000-1 §7.5.2: cabeçalho de um PDF tem prefixo %PDF-.
        expect(
          readFileSync(join(pasta, '.tmp', caminho))
            .subarray(0, 5)
            .toString('ascii'),
        ).toBe('%PDF-');
      }
    });
  }

  it('nenhuma contagem de testes escrita à mão', () => {
    for (const readme of READMES) {
      expect(readFileSync(resolve(readme), 'utf8')).not.toMatch(/\b\d{3} test(e)?s\b/);
    }
  });

  it('executa os comandos de imagens documentados, com saídas isoladas', () => {
    const goldens = join(PASTA, 'goldens');
    const galeria = join(PASTA, 'galeria');
    const ambiente = {
      ...process.env,
      DANFE_BR_GOLDEN_DIR: goldens,
      DANFE_BR_README_IMAGES_DIR: galeria,
    };
    for (const script of ['generate-golden.ts', 'generate-readme-images.ts']) {
      const resultado = node(['--import', 'tsx', `scripts/${script}`], ambiente);
      expect(resultado.error).toBeUndefined();
      expect(resultado.stderr).toBe('');
      expect(resultado.status).toBe(0);
    }
    // As comparações visuais independentes dos testes de DANFE verificam os
    // pixels. Aqui se verifica que os comandos produzem todos os arquivos publicados.
    expect(readdirSync(goldens).sort()).toEqual(readdirSync('tests/golden').sort());
    expect(readdirSync(galeria).sort()).toEqual(readdirSync('docs/images').sort());
    for (const imagem of readdirSync('docs/images')) {
      expect(
        readFileSync(join(galeria, imagem)).equals(readFileSync(join('docs/images', imagem))),
      ).toBe(true);
    }
  }, 50_000);
});
