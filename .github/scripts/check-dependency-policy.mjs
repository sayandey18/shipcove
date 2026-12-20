#!/usr/bin/env node
// Checks the npm folders (web, app, engine) for changes a dependency update
// must not make on its own:
//  1. package.json overrides, allowScripts and engines are the same as
//     on the base branch (only when --base <dir> is given: a checkout of main).
//  2. No package in package-lock.json runs an install script unless it is
//     approved: esbuild and fsevents, or a name with an allowScripts decision
//     (true or false) in that folder's package.json.
//  3. Every package in package-lock.json comes from the npm registry
//     (no git, tarball or other URLs), except local links such as ../engine.
//
//   node .github/scripts/check-dependency-policy.mjs [--base <dir>] web app engine
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let base = null;
const dirs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') base = args[++i];
  else dirs.push(args[i]);
}
const ALWAYS_ALLOWED = new Set(['esbuild', 'fsevents']);
const REGISTRY = 'https://registry.npmjs.org/';
const problems = [];
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const pick = (pkg) => JSON.stringify({ overrides: pkg.overrides ?? null, allowScripts: pkg.allowScripts ?? null, engines: pkg.engines ?? null });

for (const dir of dirs) {
  const pkg = read(path.join(dir, 'package.json'));
  if (base) {
    const basePkgFile = path.join(base, dir, 'package.json');
    if (fs.existsSync(basePkgFile) && pick(read(basePkgFile)) !== pick(pkg))
      problems.push(`${dir}/package.json: overrides, allowScripts or engines changed (Dependabot must not touch them)`);
  }
  // allowScripts keys may be pinned (name@version); the decision is per name here.
  const decided = Object.keys(pkg.allowScripts ?? {}).map((k) => k.match(/^(@?[^@]+)/)[1]);
  const allowed = new Set([...ALWAYS_ALLOWED, ...decided]);
  const lock = read(path.join(dir, 'package-lock.json'));
  for (const [key, info] of Object.entries(lock.packages ?? {})) {
    if (key === '' || info.link) continue;
    const name = info.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (info.hasInstallScript && !allowed.has(name))
      problems.push(`${dir}: ${name} (${key}) runs an install script and has no allowScripts decision (approve or deny it with npm install-scripts)`);
    if (info.resolved && !info.resolved.startsWith(REGISTRY) && !info.resolved.startsWith('file:') && !info.resolved.startsWith('../'))
      problems.push(`${dir}: ${key} comes from ${info.resolved}, not the npm registry`);
  }
}
if (problems.length) {
  for (const p of problems) console.log(`::error::${p}`);
  process.exit(1);
}
console.log(`Dependency policy OK for ${dirs.join(', ')}`);
