// Bundles the Electron main process and preload script with esbuild.
// The preload is CommonJS because sandboxed preloads can't load ES modules.
import { build, context } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  logLevel: 'info',
  // Electron is provided at runtime. Add native modules the engine uses here.
  external: ['electron'],
};

const configs = [
  { ...common, entryPoints: [path.join(root, 'src/main/main.ts')], outfile: path.join(root, 'dist/main/main.cjs') },
  { ...common, entryPoints: [path.join(root, 'src/preload/preload.ts')], outfile: path.join(root, 'dist/preload/preload.cjs') },
];

if (watch) {
  for (const c of configs) await (await context(c)).watch();
} else {
  await Promise.all(configs.map((c) => build(c)));
}
