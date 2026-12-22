// A stand-in for WordPress Studio's CLI, for the end-to-end suite only.
//
// The real CLI ships inside Studio, which can't run in CI. A pull calls it as
//   studio wp sqlite import <file.sql> --path <site>
// and this stand-in does the same job: it runs the dump through the SQLite
// Database Integration of the Studio-style site, inside the e2e "source"
// container (the site folder is under e2e/work, mounted there as /e2e-work).
// Any other command fails loudly, so the suite never leans on it by accident.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const E2E = path.resolve(HERE, '..', '..');
const WORK = path.join(E2E, 'work');
const args = process.argv.slice(2);
const at = args.indexOf('--path');
const site = at >= 0 ? args[at + 1] : process.cwd();

if (args[0] !== 'wp' || args[1] !== 'sqlite' || args[2] !== 'import' || !args[3]) {
  console.error(`studio stand-in: unsupported command: ${args.join(' ')}`);
  process.exit(2);
}
const rel = path.relative(WORK, path.resolve(site));
if (rel.startsWith('..') || path.isAbsolute(rel)) {
  console.error(`studio stand-in: ${site} is not under ${WORK}`);
  process.exit(2);
}
// The dump lives in the engine's temp folder; hand it to the container through e2e/work.
const copy = path.join(WORK, 'standin-import.sql');
fs.copyFileSync(args[3], copy);
const res = spawnSync(
  'docker',
  ['compose', '-f', path.join(E2E, 'docker-compose.yml'), 'exec', '-T', 'source', 'php', '/e2e/php/sqlite-import.php', `/e2e-work/${rel.split(path.sep).join('/')}`, '/e2e-work/standin-import.sql'],
  { encoding: 'utf8' },
);
fs.rmSync(copy, { force: true });
process.stdout.write(res.stdout ?? '');
process.stderr.write(res.stderr ?? '');
process.exit(res.status ?? 1);
