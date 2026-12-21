#!/usr/bin/env node
// Shipcove end-to-end suite.
//
// Builds a Studio-style source site (WordPress on SQLite) and a Plesk-like
// target (WordPress on MySQL behind HTTPS with a self-signed CA), installs the
// receiver plugin ZIP on the target, then drives the real engine to deploy,
// checks the result, runs negative cases and rolls back.
//
// Nothing here simulates a deployment. Every check reads the target's actual
// state (database through WordPress, files on disk, pages over HTTPS). A check
// that cannot run is reported as "untested" and makes the suite fail.
//
// Usage: node e2e/run.mjs [--env-only] [--keep] [--via-app] [--report <file>]
//   --env-only  build and seed both sites, install the plugin, then stop
//   --keep      leave the containers running afterwards
//   --via-app   publish and roll back by pressing the desktop app's buttons
//               (app/ built; on Linux run under e2e/scripts/with-desktop.sh)
//   --report    write the JSON report to this path (default e2e/work/report.json)
//
// Environment:
//   SHIPCOVE_PLUGIN_ZIP      receiver plugin ZIP (default: built from plugin/)
//   SQLITE_PLUGIN_VERSION  SQLite Database Integration tag (default v3.2.1)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngineAdapter } from './lib/engine-adapter.mjs';
import { createAppAdapter } from './lib/app-driver.mjs';
import { runChecks } from './lib/checks.mjs';
import { runSubfolderChecks } from './lib/subfolder-check.mjs';
import { runMaintenanceChecks } from './lib/maintenance-check.mjs';
import { parseConnectionString } from './lib/client.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WORK = path.join(HERE, 'work');
const SNAP = path.join(WORK, 'snapshots');
const SOURCE_URL = 'http://localhost:8881';
const TARGET_URL = 'https://localhost:8443';
const CA_FILE = path.join(WORK, 'certs', 'ca.crt');
// WordPress in a subfolder of the target's domain, next to the main site.
const SUBFOLDER_DIR = '/var/www/html/projects/triztek';
const SUBFOLDER_URL = `${TARGET_URL}/projects/triztek`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const REPORT = path.resolve(opt('--report', path.join(WORK, 'report.json')));

const report = { startedAt: new Date().toISOString(), sqlitePlugin: process.env.SQLITE_PLUGIN_VERSION || 'v3.2.1', steps: [], checks: [] };

function log(msg) {
  process.stdout.write(`[e2e] ${msg}\n`);
}

function run(cmd, argv, { input, env, allowFail = false, quiet = false, cwd = HERE } = {}) {
  const res = spawnSync(cmd, argv, { cwd, input, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (!quiet && res.stdout) process.stdout.write(res.stdout);
  if (res.stderr && (res.status !== 0 || !quiet)) process.stderr.write(res.stderr);
  if (res.error) throw res.error;
  if (res.status !== 0 && !allowFail) {
    throw new Error(`${cmd} ${argv.join(' ')} exited with ${res.status}`);
  }
  return res;
}

const compose = (argv, o) => run('docker', ['compose', '-f', path.join(HERE, 'docker-compose.yml'), ...argv], o);
const execIn = (service, argv, o = {}) =>
  compose(['exec', '-T', ...(o.host ? ['-e', `E2E_HTTP_HOST=${o.host}`] : []), ...(o.wpRoot ? ['-e', `E2E_WP_ROOT=${o.wpRoot}`] : []), service, ...argv], o);

function snapshot(service, name, host) {
  const res = execIn(service, ['php', '/e2e/php/snapshot.php', 'localhost:8881', 'http://localhost:8881', 'localhost:8443'], { quiet: true, host });
  const data = JSON.parse(res.stdout);
  fs.mkdirSync(SNAP, { recursive: true });
  fs.writeFileSync(path.join(SNAP, `${name}.json`), JSON.stringify(data, null, 2));
  return data;
}

async function step(name, fn) {
  const started = Date.now();
  log(`== ${name}`);
  try {
    const value = await fn();
    report.steps.push({ name, status: 'ok', ms: Date.now() - started });
    return value;
  } catch (err) {
    report.steps.push({ name, status: 'failed', ms: Date.now() - started, error: String(err && err.stack ? err.stack : err) });
    throw err;
  }
}

function writeReport() {
  report.finishedAt = new Date().toISOString();
  const counts = report.checks.reduce((acc, c) => ((acc[c.status] = (acc[c.status] || 0) + 1), acc), {});
  report.summary = counts;
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  log(`report written to ${REPORT}`);
  log(`checks: ${JSON.stringify(counts)}`);
  for (const c of report.checks) {
    log(`  ${c.status.toUpperCase().padEnd(8)} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

async function main() {
  await step('preflight', () => {
    run('docker', ['info'], { quiet: true });
    fs.mkdirSync(WORK, { recursive: true });
  });

  const pluginZip = await step('receiver plugin ZIP', () => {
    const pluginZip = process.env.SHIPCOVE_PLUGIN_ZIP ?? process.env.WPSHIP_PLUGIN_ZIP; // WPSHIP_: the name before the rename.
    if (pluginZip) {
      const p = path.resolve(pluginZip);
      if (!fs.existsSync(p)) throw new Error(`SHIPCOVE_PLUGIN_ZIP not found: ${p}`);
      return p;
    }
    run('bash', [path.join(ROOT, 'installer/scripts/build-plugin-zip.sh'), path.join(WORK, 'dist')]);
    return path.join(WORK, 'dist', 'shipcove-receiver.zip');
  });
  report.pluginZip = { path: pluginZip, sha256: sha256(fs.readFileSync(pluginZip)) };

  await step('prepare SQLite plugin and certificates', () => {
    run('bash', [path.join(HERE, 'scripts/fetch-sqlite-plugin.sh')]);
    run('bash', [path.join(HERE, 'scripts/gen-cert.sh')]);
  });

  await step('start containers', () => {
    compose(['down', '-v', '--remove-orphans'], { allowFail: true, quiet: true });
    fs.rmSync(path.join(WORK, 'source-site'), { recursive: true, force: true });
    fs.rmSync(SNAP, { recursive: true, force: true });
    fs.mkdirSync(path.join(WORK, 'source-site'), { recursive: true });
    compose(['up', '-d', '--build', '--wait']);
  });

  await step('build Studio-style source site (SQLite)', () => {
    execIn('source', ['env', `E2E_HOST_UID=${process.getuid?.() ?? 33}`, `E2E_HOST_GID=${process.getgid?.() ?? 33}`, 'bash', '/e2e/php/setup-source.sh']);
  });

  await step('install production target (MySQL over HTTPS)', () => {
    execIn('target', ['php', '/e2e/php/install-site.php', TARGET_URL, 'Production Site']);
    execIn('target', ['php', '/e2e/php/setup-target.php'], { host: 'localhost:8443' });
    // The WordPress image ships a ready-made .htaccess with WordPress's rewrite
    // block. A real production site on Plain permalinks has none, often only
    // the host's own rules; a deployment must write the block itself.
    execIn('target', ['php', '/e2e/php/htaccess.php', '/var/www/html', 'custom-only']);
    const res = run('curl', ['-sS', '--cacert', CA_FILE, '-o', '/dev/null', '-w', '%{http_code}', `${TARGET_URL}/`], { quiet: true });
    if (res.stdout.trim() !== '200') throw new Error(`target home page returned ${res.stdout}`);
  });

  const pluginInfo = await step('install receiver plugin ZIP on target', () => {
    const listing = run('unzip', ['-Z1', pluginZip], { quiet: true }).stdout.split('\n').filter(Boolean);
    const folder = listing[0].split('/')[0];
    compose(['cp', pluginZip, 'target:/tmp/shipcove-receiver.zip']);
    execIn('target', ['bash', '-c', `rm -rf /var/www/html/wp-content/plugins/${folder}`]);
    // Install it the way Plugins > Add New Plugin > Upload Plugin does, and
    // activate the file that screen's Activate button points at.
    const basename = execIn('target', ['php', '/e2e/php/upload-plugin.php', '/tmp/shipcove-receiver.zip'], { quiet: true, host: 'localhost:8443' }).stdout.trim().split('\n').pop();
    if (basename !== `${folder}/shipcove-receiver.php`) throw new Error(`after upload, WordPress's Activate button points at ${basename}, expected ${folder}/shipcove-receiver.php`);
    execIn('target', ['bash', '-c', `chown -R www-data:www-data /var/www/html/wp-content/plugins/${folder} && if [ -d /var/www/html/wp-content/upgrade ]; then chown -R www-data:www-data /var/www/html/wp-content/upgrade; fi`]);
    execIn('target', ['php', '/e2e/php/activate-plugin.php', basename], { host: 'localhost:8443' });
    // Activation ran as root here; on a real server it runs as the web server's
    // user, which then owns the maintenance guard it put in mu-plugins.
    execIn('target', ['bash', '-c', 'if [ -d /var/www/html/wp-content/mu-plugins ]; then chown -R www-data:www-data /var/www/html/wp-content/mu-plugins; fi']);
    return { folder, basename };
  });
  report.plugin = pluginInfo;

  const credentials = await step('create an access key on the target', () => {
    const res = execIn('target', ['php', '/e2e/php/create-key.php', 'e2e'], { quiet: true, host: 'localhost:8443' });
    const connectionString = res.stdout.trim().split('\n').pop();
    const creds = parseConnectionString(connectionString);
    if (creds.url.replace(/\/$/, '') !== TARGET_URL) throw new Error(`key was issued for ${creds.url}, expected ${TARGET_URL}`);
    fs.writeFileSync(path.join(WORK, 'connection-string.txt'), connectionString + '\n', { mode: 0o600 });
    return { ...creds, connectionString, pluginBasename: pluginInfo.basename, pluginFolder: pluginInfo.folder };
  });

  // The receiver plugin's own tests that need a real WordPress site.
  const wpTestDir = path.join(ROOT, 'plugin', 'tests', 'wp');
  if (fs.existsSync(wpTestDir)) {
    for (const name of fs.readdirSync(wpTestDir).filter((f) => f.endsWith('.php')).sort()) {
      const res = (() => {
        compose(['cp', path.join(wpTestDir, name), `target:/tmp/plugin-test-${name}`]);
        return execIn('target', ['php', '/e2e/php/run-plugin-test.php', `/tmp/plugin-test-${name}`], { quiet: true, allowFail: true, host: 'localhost:8443' });
      })();
      const ok = res.status === 0;
      const out = `${res.stdout || ''}${res.stderr || ''}`.trim();
      report.checks.push({ name: `plugin WordPress test ${name}`, status: ok ? 'pass' : 'fail', detail: out.split('\n').slice(-3).join(' | ') });
      log(`${ok ? 'PASS' : 'FAIL'} plugin WordPress test ${name}`);
    }
  }

  // Maintenance mode over HTTPS: visitors blocked, administrators let in.
  await step('maintenance mode lets administrators in', () =>
    runMaintenanceChecks({ execIn, targetUrl: TARGET_URL, caFile: CA_FILE, adminLogin: 'admin', adminPassword: 'production-admin-password', checks: report.checks, log }),
  );

  const source = await step('snapshot source', () => snapshot('source', 'source', 'localhost:8881'));
  const before = await step('snapshot target before deploy', () => snapshot('target', 'target-before', 'localhost:8443'));

  if (flag('--env-only')) {
    log(`environment ready (--env-only); connection string in ${path.join(WORK, 'connection-string.txt')}`);
    return;
  }

  // Studio records each site's PHP version and the engine puts it in the
  // manifest; here it is the source container's PHP version.
  const sourcePhp = execIn('source', ['php', '-r', 'echo PHP_VERSION;'], { quiet: true }).stdout.trim();
  const coreEngine = await step('load engine', () => createEngineAdapter({ root: ROOT, work: WORK, caFile: CA_FILE, phpVersion: sourcePhp }));
  // --via-app: publish and roll back through the desktop app's own buttons.
  const engine = flag('--via-app')
    ? await step('load desktop app', () => createAppAdapter({ root: ROOT, work: WORK, caFile: CA_FILE, phpVersion: sourcePhp, engineAdapter: coreEngine }))
    : coreEngine;
  report.drivenBy = flag('--via-app') ? 'desktop app' : 'engine';
  report.engine = engine.describe();

  const ctx = {
    engine,
    credentials,
    source,
    before,
    sourceUrl: SOURCE_URL,
    targetUrl: TARGET_URL,
    sitePath: path.join(WORK, 'source-site'),
    caFile: CA_FILE,
    sqlitePlugin: report.sqlitePlugin,
    snapshot: (name) => snapshot('target', name, 'localhost:8443'),
    checkLogin: (login, password) =>
      execIn('target', ['php', '/e2e/php/check-login.php', login, password], { quiet: true, allowFail: true, host: 'localhost:8443' }).status === 0,
    // Comments on the target site: add one, or list them all.
    addComment: (postTitle, author, text) =>
      execIn('target', ['php', '/e2e/php/comments.php', 'add', postTitle, author, text], { quiet: true, host: 'localhost:8443' }).stdout.trim(),
    listComments: () => JSON.parse(execIn('target', ['php', '/e2e/php/comments.php', 'list'], { quiet: true, host: 'localhost:8443' }).stdout),
    // A file under the target's wp-content: write one as the web server's user, or read its SHA-256 (null when missing).
    // Every folder it creates belongs to the web server's user too, top folder included (such as uploads/ when the
    // live site had none), so a later publish can still move that folder aside.
    putTargetFile: (rel, text) =>
      execIn('target', ['bash', '-c', 'c=/var/www/html/wp-content; f="$c/$1"; top="$c/${1%%/*}"; mkdir -p "$(dirname "$f")" && cat > "$f" && chown -R www-data:www-data "$top"', 'put', rel], { input: text, quiet: true }),
    targetFileSha: (rel) => {
      const res = execIn('target', ['bash', '-c', 'f="/var/www/html/wp-content/$1"; [ -f "$f" ] && sha256sum "$f" | cut -d" " -f1 || true', 'sha', rel], { quiet: true });
      return res.stdout.trim() || null;
    },
    // A snapshot of another WordPress site served by the source container (a pulled copy under e2e/work).
    snapshotSourceSite: (name, wpRoot) => {
      const res = execIn('source', ['php', '/e2e/php/snapshot.php', 'localhost:8881', 'http://localhost:8881', 'localhost:8443'], { quiet: true, host: 'localhost:8881', wpRoot });
      const data = JSON.parse(res.stdout);
      fs.writeFileSync(path.join(SNAP, `${name}.json`), JSON.stringify(data, null, 2));
      return data;
    },
    work: WORK,
    log,
    readHtaccess: (dir) => execIn('target', ['php', '/e2e/php/htaccess.php', dir, 'read'], { quiet: true }).stdout,
    // Calls the target over plain HTTP from inside its container (port 80 is
    // not published), to check the plugin refuses non-HTTPS API calls.
    httpInsideTarget: (route) => {
      const res = execIn('target', ['curl', '-sS', '-w', '\\n%{http_code}', `http://localhost${route}`], { quiet: true, allowFail: true });
      const lines = res.stdout.trimEnd().split('\n');
      const status = Number(lines.pop());
      let code = null;
      try {
        code = JSON.parse(lines.join('\n')).code;
      } catch {}
      return { status, code };
    },
  };
  await runChecks(ctx, report.checks);

  // A second production site in a subfolder of the same domain.
  await runSubfolderChecks({
    engine,
    sitePath: ctx.sitePath,
    sourceUrl: SOURCE_URL,
    sqlitePlugin: report.sqlitePlugin,
    caFile: CA_FILE,
    log,
    checks: report.checks,
    setup: () => {
      const dir = SUBFOLDER_DIR;
      execIn('target', ['bash', '/e2e/php/setup-subfolder.sh', dir, SUBFOLDER_URL]);
      compose(['cp', pluginZip, 'target:/tmp/shipcove-receiver.zip']);
      const o = { quiet: true, host: 'localhost:8443', wpRoot: dir };
      const basename = execIn('target', ['php', '/e2e/php/upload-plugin.php', '/tmp/shipcove-receiver.zip'], o).stdout.trim().split('\n').pop();
      execIn('target', ['php', '/e2e/php/activate-plugin.php', basename], o);
      execIn('target', ['chown', '-R', 'www-data:www-data', dir]);
      const connectionString = execIn('target', ['php', '/e2e/php/create-key.php', 'e2e-subfolder'], o).stdout.trim().split('\n').pop();
      return { ...parseConnectionString(connectionString), connectionString, pluginBasename: basename };
    },
    readHtaccess: (dir) => execIn('target', ['php', '/e2e/php/htaccess.php', dir, 'read'], { quiet: true }).stdout,
    customOnlyHtaccess: (dir) => execIn('target', ['php', '/e2e/php/htaccess.php', dir, 'custom-only'], { quiet: true }),
    dir: SUBFOLDER_DIR,
    url: SUBFOLDER_URL,
  });
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  exitCode = 1;
  log(`FAILED: ${err && err.message ? err.message : err}`);
}
writeReport();
// A documented known limitation is reported but does not fail the run;
// everything else that is not a pass does.
const bad = report.checks.filter((c) => c.status !== 'pass' && c.status !== 'known-limitation');
if (bad.length > 0) exitCode = 1;
if (!flag('--keep')) {
  compose(['down', '-v', '--remove-orphans'], { allowFail: true, quiet: true });
}
process.exit(exitCode);
