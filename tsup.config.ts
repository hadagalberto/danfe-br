import { defineConfig } from 'tsup';

const comum = {
  dts: true,
  // Sem source maps no pacote: eles dobravam o tarball (2,8 MB de .map) e
  // apontavam para `src/`, que não é publicado.
  sourcemap: false,
  target: 'node20',
  outDir: 'dist',
} as const;

export default defineConfig([
  {
    // ESM com divisão em chunks: a CLI e `danfe-br/fixtures` reutilizam o
    // código da biblioteca em vez de embuti-lo, e os renderizadores carregados
    // com `import()` (ver src/index.ts) ficam em chunks próprios.
    ...comum,
    entry: {
      index: 'src/index.ts',
      fixtures: 'src/fixtures/index.ts',
      cli: 'src/cli/main.ts',
    },
    format: ['esm'],
    splitting: true,
    clean: true,
  },
  {
    // CommonJS só para as entradas de biblioteca; a CLI (`bin`) é ESM.
    ...comum,
    entry: {
      index: 'src/index.ts',
      fixtures: 'src/fixtures/index.ts',
    },
    format: ['cjs'],
    splitting: false,
    clean: false,
  },
]);
