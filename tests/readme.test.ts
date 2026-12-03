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
 * Um bloco que use identificadores de exemplo de propósito deve vir logo após
 * `<!-- readme-check: skip -->`; exatamente esses são ignorados.
 *
 * Também não pode haver contagens de testes escritas à mão (item 11 do plano
 * de melhorias de 2026-12: o README dizia "313 testes" com 331 na suíte).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const READMES = ['README.md', 'README.en.md'] as const;
const PULAR = '<!-- readme-check: skip -->';
const PASTA = resolve('.tmp/readme-check');

interface Bloco {
  readme: string;
  indice: number;
  linha: number;
  codigo: string;
  pular: boolean;
}

function blocos(readme: string): Bloco[] {
  const texto = readFileSync(resolve(readme), 'utf8');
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
      pular: antes.endsWith(PULAR),
    });
  }
  return encontrados;
}

const TODOS = READMES.flatMap(blocos);
const ATIVOS = TODOS.filter((bloco) => !bloco.pular);

function arquivo(bloco: Bloco): string {
  return join(PASTA, `${bloco.readme.replace(/\W/g, '-')}-${bloco.indice}.ts`);
}

function node(args: string[]) {
  return spawnSync(process.execPath, args, {
    cwd: resolve('.'),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

describe('exemplos dos READMEs', () => {
  beforeAll(() => {
    rmSync(PASTA, { recursive: true, force: true });
    mkdirSync(PASTA, { recursive: true });
    for (const bloco of ATIVOS) {
      // Cada arquivo é um módulo ES (o pacote é "type": "module").
      writeFileSync(arquivo(bloco), `${bloco.codigo}\nexport {};\n`);
    }
  });

  it('há exemplos ts nos dois READMEs, e nenhum está marcado para pular', () => {
    for (const readme of READMES) {
      expect(TODOS.filter((bloco) => bloco.readme === readme).length).toBeGreaterThan(5);
    }
    expect(TODOS.filter((bloco) => bloco.pular)).toEqual([]);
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
      ...ATIVOS.map(arquivo),
    ]);
    expect(resultado.stdout + resultado.stderr).toBe('');
    expect(resultado.status).toBe(0);
  }, 120_000);

  for (const bloco of ATIVOS) {
    it(`${bloco.readme} bloco ${bloco.indice} (linha ${bloco.linha}) executa e sai com 0`, () => {
      const resultado = node([resolve('node_modules/tsx/dist/cli.mjs'), arquivo(bloco)]);
      expect(resultado.stderr).toBe('');
      expect(resultado.status).toBe(0);
    }, 60_000);
  }

  it('nenhuma contagem de testes escrita à mão', () => {
    for (const readme of READMES) {
      expect(readFileSync(resolve(readme), 'utf8')).not.toMatch(/\b\d{3} test(e)?s\b/);
    }
  });
});
