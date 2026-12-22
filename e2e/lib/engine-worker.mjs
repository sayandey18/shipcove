// Runs one engine call in its own Node process, so that NODE_EXTRA_CA_CERTS
// (which Node only reads at startup) trusts the e2e test CA. Certificate
// checks stay on. Reads {entry, op, args} as JSON on stdin, writes the
// result as JSON on the last line of stdout, and engine events to the file
// named in args.eventsFile.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const engine = await import(pathToFileURL(input.entry).href);
const mod = engine.default && !engine.deploy ? engine.default : engine;
const a = input.args;
const events = a.eventsFile ? fs.openSync(a.eventsFile, 'a') : null;
const onEvent = (e) => {
  if (events !== null) fs.writeSync(events, JSON.stringify(e) + '\n');
};
const connection = a.connection;

function errorJson(err) {
  return { ok: false, error: { name: err?.name, code: err?.code, message: String(err?.message || err), details: err?.details ?? null } };
}

let out;
try {
  if (input.op === 'buildPackage') {
    const pkg = await mod.buildPackage({
      site: { path: a.sitePath, localUrl: a.sourceUrl, phpVersion: a.phpVersion },
      outFile: a.outFile,
      dbStrategy: 'converter',
      onEvent,
    });
    out = { ok: true, file: pkg.file, sha256: pkg.sha256, bytes: pkg.bytes, manifest: pkg.manifest, dbExport: pkg.dbExport, skipped: pkg.skipped, warnings: pkg.warnings };
  } else if (input.op === 'deploy') {
    // What the last publish put live, kept in a file the way the app keeps it, so only changed files are sent.
    let liveTree;
    if (a.liveTreeFile && fs.existsSync(a.liveTreeFile)) liveTree = mod.liveTreeFromJson(JSON.parse(fs.readFileSync(a.liveTreeFile, 'utf8')));
    const res = await mod.deploy({
      ...(liveTree?.size ? { liveTree } : {}),
      connection,
      site: { path: a.sitePath, localUrl: a.sourceUrl, phpVersion: a.phpVersion },
      build: { dbStrategy: 'converter', ...(a.excludePatterns?.length ? { excludePatterns: a.excludePatterns } : {}) },
      ...(a.scope ? { scope: a.scope } : {}),
      preserveUsers: !!a.preserveUsers,
      ...(a.keepData?.length ? { keepTables: mod.keepTablesFor(a.keepData) } : {}),
      onEvent,
    });
    if (a.liveTreeFile && res.liveTree) fs.writeFileSync(a.liveTreeFile, JSON.stringify(mod.liveTreeToJson(res.liveTree)));
    out = { ok: res.status === 'completed', id: res.deploymentId, status: res.status, sourceUrl: res.sourceUrl, targetUrl: res.targetUrl, package: res.package, warnings: res.warnings, durationMs: res.durationMs, job: res.job, reused: res.reused, sentEverythingAgain: res.sentEverythingAgain };
  } else if (input.op === 'pull') {
    const res = await mod.pullSite({
      connection,
      site: { path: a.sitePath, localUrl: a.sourceUrl, name: 'pull-site' },
      uploads: a.uploads !== false,
      backupRoot: a.backupRoot,
      cli: { override: a.studioCli },
      onEvent,
    });
    out = { ok: true, ...res };
  } else if (input.op === 'restorePull') {
    await mod.restorePull(a.backupDir);
    out = { ok: true };
  } else if (input.op === 'rollback') {
    const res = await mod.rollback({ connection, deploymentId: a.deploymentId, onEvent });
    out = { ok: res.job?.status === 'completed', id: res.rollbackId, status: res.job?.status, job: res.job, final: res.final };
  } else if (input.op === 'resume') {
    // What the app's Resume button calls: no package file, the server already has it.
    const res = await mod.resume({ connection, deploymentId: a.deploymentId, onEvent });
    out = { ok: res.job?.status === 'completed', id: res.job?.id, status: res.job?.status, job: res.job, final: res.final };
  } else if (input.op === 'cancel') {
    const job = await mod.cancelDeployment({ connection, deploymentId: a.deploymentId });
    out = { ok: job.status === 'cancelled', id: job.id, status: job.status, job };
  } else {
    throw new Error(`unknown op ${input.op}`);
  }
} catch (err) {
  out = errorJson(err);
}
if (events !== null) fs.closeSync(events);
process.stdout.write('\n' + JSON.stringify(out) + '\n');
