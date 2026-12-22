// Connects the e2e suite to the real Shipcove engine (engine/).
//
// The suite needs these things from the engine: build a package from a Studio
// site folder, deploy it to a target, roll a deployment back, finish or cancel
// a job left unfinished on the server, and describe itself. This file maps
// those onto the engine's public API (buildPackage, deploy, rollback, resume,
// cancelDeployment). It contains no deployment logic of its
// own: if the engine is missing or its API changes, the suite fails instead
// of pretending.
//
// Each call runs in a child Node process (engine-worker.mjs) started with
// NODE_EXTRA_CA_CERTS pointing at the e2e test CA, because Node only reads
// that variable at startup. TLS verification stays on.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function createEngineAdapter({ root, work, caFile, phpVersion }) {
  const pkgJson = path.join(root, 'engine', 'package.json');
  if (!fs.existsSync(pkgJson)) {
    throw new Error('engine/package.json not found: the engine has not landed on this branch yet');
  }
  const meta = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
  const entry = path.join(root, 'engine', meta.main || 'dist/index.js');
  if (!fs.existsSync(entry)) {
    throw new Error(`engine entry ${entry} not found; run "npm run build" in engine/ first`);
  }
  if (!fs.existsSync(caFile)) throw new Error(`test CA ${caFile} not found`);
  const eventsFile = path.join(work, 'engine-events.jsonl');
  // Like the app: what the last publish put on the (one) target, forgotten after a rollback or resume.
  const liveTreeFile = path.join(work, 'engine-live-tree.json');
  const forgetLiveTree = () => fs.rmSync(liveTreeFile, { force: true });

  function call(op, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(HERE, 'engine-worker.mjs')], {
        env: { ...process.env, NODE_EXTRA_CA_CERTS: caFile },
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      let stdout = '';
      child.stdout.on('data', (d) => (stdout += d));
      child.on('error', reject);
      child.on('close', (code) => {
        const last = stdout.trimEnd().split('\n').pop();
        try {
          resolve(JSON.parse(last));
        } catch {
          reject(new Error(`engine worker (${op}) exited ${code} without a result`));
        }
      });
      fs.appendFileSync(eventsFile, JSON.stringify({ e2e: `--- ${op} ---`, at: new Date().toISOString() }) + '\n');
      child.stdin.end(JSON.stringify({ entry, op, args: { phpVersion, ...args, eventsFile } }));
    });
  }
  const failed = (res) => {
    const e = res.error || {};
    return new Error(`${e.code ? e.code + ': ' : ''}${e.message || 'engine call failed'}`);
  };
  const connectionOf = (c) => ({ url: c.url, keyId: c.keyId, secret: c.secret });

  // Make sure the module loads and exposes what the suite uses.
  const probe = await import(new URL(`file://${entry}`).href);
  const exports = Object.keys(probe).sort();
  for (const name of ['buildPackage', 'deploy', 'rollback', 'resume', 'cancelDeployment', 'liveTreeFromJson', 'liveTreeToJson', 'pullSite', 'restorePull']) {
    if (typeof probe[name] !== 'function') throw new Error(`engine does not export ${name}()`);
  }

  return {
    describe: () => ({ name: meta.name, version: meta.version, entry: path.relative(root, entry), exports }),

    // exclude: the site's "Don't publish" list, as the app's rules (wp-content relative) and the same rules as engine patterns.
    // scope: 'files' or 'database' publishes only that part ("What to publish" in the app).
    async deploy({ sitePath, sourceUrl, credentials, preserveUsers = false, keepData = [], exclude, scope }) {
      const res = await call('deploy', { sitePath, sourceUrl, connection: connectionOf(credentials), preserveUsers, keepData, excludePatterns: exclude?.patterns ?? [], scope, liveTreeFile });
      if (!res.ok) throw failed(res);
      const p = res.package || {};
      return { ...res, summary: `deployment ${res.id} ${res.status} in ${(res.durationMs / 1000).toFixed(1)}s, package ${p.bytes} bytes${res.warnings?.length ? `, warnings: ${res.warnings.join(' | ')}` : ''}` };
    },

    // Replace a Studio-style site with the live site. The database import goes
    // through e2e/studio-standin, which does what `studio wp sqlite import` does.
    async pull({ sitePath, sourceUrl, credentials, uploads = true, backupRoot }) {
      const res = await call('pull', { sitePath, sourceUrl, connection: connectionOf(credentials), uploads, backupRoot, studioCli: path.join(HERE, '..', 'studio-standin', 'cli', 'main.mjs') });
      if (!res.ok) throw failed(res);
      return { ...res, summary: `pulled ${res.files} files and ${res.tables} tables from ${res.sourceUrl} in ${(res.durationMs / 1000).toFixed(1)}s` };
    },

    async restorePull({ backupDir }) {
      const res = await call('restorePull', { backupDir });
      if (!res.ok) throw failed(res);
      return res;
    },

    async rollback({ credentials, deployment }) {
      const res = await call('rollback', { connection: connectionOf(credentials), deploymentId: deployment.id });
      forgetLiveTree();
      if (!res.ok && res.error) throw failed(res);
      return { ...res, summary: `rollback ${res.id} ${res.status}` };
    },

    async resume({ credentials, deploymentId }) {
      const res = await call('resume', { connection: connectionOf(credentials), deploymentId });
      forgetLiveTree();
      if (!res.ok && res.error) throw failed(res);
      return { ...res, summary: `resumed ${res.id}: ${res.status}` };
    },

    async cancel({ credentials, deploymentId }) {
      const res = await call('cancel', { connection: connectionOf(credentials), deploymentId });
      if (!res.ok && res.error) throw failed(res);
      return { ...res, summary: `cancelled ${res.id}: ${res.status}` };
    },

    async buildPackage({ sitePath, sourceUrl, out }) {
      fs.mkdirSync(out, { recursive: true });
      const res = await call('buildPackage', { sitePath, sourceUrl, outFile: path.join(out, 'package.zip') });
      if (!res.ok) throw failed(res);
      return res;
    },
  };
}
