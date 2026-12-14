import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/tamper.py');

export function tamperPackage(file, kind, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `tampered-${kind}.zip`);
  const res = spawnSync('python3', ['-I', SCRIPT, kind, file, out], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`tamper ${kind} failed: ${res.stderr}`);
  return out;
}
