// Shared steps for the desktop packages (build-win.mjs, build-linux.mjs):
// stage the receiver plugin ZIP, build the engine, install and build the app
// with a real copy of the engine, then run electron-builder.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ENGINE = path.join(ROOT, 'engine');
export const APP = path.join(ROOT, 'app');
export const STAGING = path.join(ROOT, 'installer', '.staging');
export const OUT = path.join(ROOT, 'dist-installer');
export const BUILDER_CONFIG = path.join(ROOT, 'installer', 'electron-builder.yml');
const isWin = process.platform === 'win32';

export function sh(cmd, argv, cwd) {
  console.log(`\n> (${path.relative(ROOT, cwd) || '.'}) ${cmd} ${argv.join(' ')}`);
  const res = spawnSync(cmd, argv, { cwd, stdio: 'inherit', shell: isWin, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  if (res.status !== 0) {
    console.error(`\nFAILED: ${cmd} ${argv.join(' ')} (exit ${res.status})`);
    process.exit(res.status || 1);
  }
}

export function fail(message) {
  console.error(message);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Steps 1–3: plugin ZIP into installer/.staging, engine built, app installed
 * (with the engine as a real folder, not a link) and built.
 */
export function stageApp({ skipInstall = false } = {}) {
  const npmInstall = (dir) => {
    if (skipInstall) return;
    sh('npm', fs.existsSync(path.join(dir, 'package-lock.json')) ? ['ci'] : ['install', '--no-audit', '--no-fund'], dir);
  };

  for (const dir of [ENGINE, APP]) {
    if (!fs.existsSync(path.join(dir, 'package.json'))) fail(`${path.relative(ROOT, dir)}/package.json not found`);
  }

  // 1. Receiver plugin ZIP, bundled as an extra resource.
  fs.rmSync(STAGING, { recursive: true, force: true });
  fs.mkdirSync(STAGING, { recursive: true });
  const stagedZip = path.join(STAGING, 'shipcove-receiver.zip');
  const pluginZip = process.env.SHIPCOVE_PLUGIN_ZIP ?? process.env.WPSHIP_PLUGIN_ZIP; // WPSHIP_: the name before the rename.
  if (pluginZip) {
    fs.copyFileSync(pluginZip, stagedZip);
  } else {
    sh('bash', [path.join(ROOT, 'installer/scripts/build-plugin-zip.sh'), STAGING], ROOT);
  }

  // 2. Engine.
  npmInstall(ENGINE);
  sh('npm', ['run', 'build', '--if-present'], ENGINE);

  // 3. App.
  npmInstall(APP);

  // If the app depends on the engine as a local package (file:../engine), npm
  // links it with a symlink/junction, which electron-builder may not follow.
  // Replace it with a real installed copy made from `npm pack`.
  const appPkg = readJson(path.join(APP, 'package.json'));
  const engineName = readJson(path.join(ENGINE, 'package.json')).name;
  const engineSpec = (appPkg.dependencies || {})[engineName];
  if (engineSpec && /^(file:|link:|\.\.?\/)/.test(engineSpec)) {
    for (const f of fs.readdirSync(STAGING)) if (f.endsWith('.tgz')) fs.rmSync(path.join(STAGING, f));
    sh('npm', ['pack', '--pack-destination', STAGING], ENGINE);
    const tgz = fs.readdirSync(STAGING).find((f) => f.endsWith('.tgz'));
    sh('npm', ['install', '--no-save', '--install-links', path.join(STAGING, tgz)], APP);
    const installed = path.join(APP, 'node_modules', ...engineName.split('/'));
    if (fs.lstatSync(installed).isSymbolicLink()) fail(`${installed} is still a symlink; the engine would not be bundled`);
    console.log(`engine bundled from ${tgz}`);
  } else if (engineSpec) {
    console.log(`app depends on ${engineName}@${engineSpec}`);
  } else {
    console.log(`app has no "${engineName}" dependency; assuming the engine is compiled into the app bundle`);
  }

  sh('npm', ['run', 'build', '--if-present'], APP);
}

/** Step 4: electron-builder with the given config and platform arguments. */
export function runElectronBuilder(config, platformArgs) {
  // electron-builder is an exact devDependency of the app, so its version and
  // everything it pulls in come from app/package-lock.json. Never fall back to
  // npx: that would build the installers with packages no lockfile pins.
  const localBuilder = path.join(APP, 'node_modules', '.bin', isWin ? 'electron-builder.cmd' : 'electron-builder');
  if (!fs.existsSync(localBuilder)) fail(`electron-builder not found at ${localBuilder}; run npm ci in app/ (or build without --skip-install).`);
  sh(localBuilder, ['--projectDir', APP, '--config', config, ...platformArgs, '--publish', 'never'], ROOT);
}
