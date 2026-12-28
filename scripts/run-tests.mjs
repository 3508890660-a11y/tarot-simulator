import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'node_modules', '.cache', 'astral-tests');
const outFile = path.join(outDir, 'unit.test.mjs');
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'tests', 'unit.test.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: outFile,
  define: {
    'import.meta.env.BASE_URL': '"/"',
    'import.meta.env': '{}',
  },
  external: ['node:*'],
  logLevel: 'warning',
});

const res = spawnSync(process.execPath, ['--test', outFile], { stdio: 'inherit', cwd: root });
process.exit(res.status ?? 1);
