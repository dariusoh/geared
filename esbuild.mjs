// Bundles the extension (dist/) and, with --tests, the unit and integration tests (out-test/).
import * as esbuild from 'esbuild';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = new Set(process.argv.slice(2));
const production = args.has('--production');
const watch = args.has('--watch');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  external: ['vscode'],
  // jsonc-parser's UMD build loads its parts with a dynamic require that a bundle cannot follow.
  mainFields: ['module', 'main'],
  logLevel: 'info',
};

function testEntries(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(dir, f));
}

if (args.has('--tests')) {
  await esbuild.build({
    ...common,
    entryPoints: [...testEntries('test/unit'), ...testEntries('test/integration')],
    outdir: 'out-test',
    outbase: 'test',
    external: ['vscode', '@vscode/test-electron'],
    sourcemap: 'inline',
  });
} else {
  const ctx = await esbuild.context({
    ...common,
    entryPoints: ['src/extension.ts'],
    outfile: 'dist/extension.js',
    minify: production,
    sourcemap: !production,
  });
  if (watch) {
    await ctx.watch();
  } else {
    await ctx.rebuild();
    await ctx.dispose();
  }
}
