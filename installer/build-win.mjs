#!/usr/bin/env node
// Builds the WPShip Windows installer (NSIS) with the engine bundled.
//
//   node installer/build-win.mjs [--skip-install] [--dir]
//
//   --skip-install  reuse existing node_modules in engine/ and app/
//   --dir           build the unpacked app only (dist-installer/win-unpacked), no installer
//
// Environment:
//   WPSHIP_PLUGIN_ZIP  prebuilt receiver plugin ZIP to bundle; otherwise it is
//                      built from plugin/ with installer/scripts/build-plugin-zip.sh
//   WPSHIP_SIGN_COMMAND, WPSHIP_SIGN_PUBLISHER
//                      turn code signing on; see docs/CODE-SIGNING.md. Unset
//                      (the default, and in CI), nothing is signed.
//
// Runs on Windows (the CI job uses windows-latest). It also runs on Linux/macOS
// for the --dir build, which is useful to check packaging, but the NSIS
// installer itself is only built and tested on Windows.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(ROOT, 'engine');
const APP = path.join(ROOT, 'app');
const STAGING = path.join(ROOT, 'installer', '.staging');
const OUT = path.join(ROOT, 'dist-installer');
const ELECTRON_BUILDER_VERSION = '26.18.0';
const args = new Set(process.argv.slice(2));
const isWin = process.platform === 'win32';

function sh(cmd, argv, cwd) {
  console.log(`\n> (${path.relative(ROOT, cwd) || '.'}) ${cmd} ${argv.join(' ')}`);
  const res = spawnSync(cmd, argv, { cwd, stdio: 'inherit', shell: isWin, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  if (res.status !== 0) {
    console.error(`\nFAILED: ${cmd} ${argv.join(' ')} (exit ${res.status})`);
    process.exit(res.status || 1);
  }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function npmInstall(dir) {
  if (args.has('--skip-install')) return;
  sh('npm', fs.existsSync(path.join(dir, 'package-lock.json')) ? ['ci'] : ['install', '--no-audit', '--no-fund'], dir);
}

for (const dir of [ENGINE, APP]) {
  if (!fs.existsSync(path.join(dir, 'package.json'))) {
    console.error(`${path.relative(ROOT, dir)}/package.json not found`);
    process.exit(1);
  }
}

// 1. Receiver plugin ZIP, bundled as an extra resource.
fs.rmSync(STAGING, { recursive: true, force: true });
fs.mkdirSync(STAGING, { recursive: true });
const stagedZip = path.join(STAGING, 'wpship-receiver.zip');
if (process.env.WPSHIP_PLUGIN_ZIP) {
  fs.copyFileSync(process.env.WPSHIP_PLUGIN_ZIP, stagedZip);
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
  if (fs.lstatSync(installed).isSymbolicLink()) {
    console.error(`${installed} is still a symlink; the engine would not be bundled`);
    process.exit(1);
  }
  console.log(`engine bundled from ${tgz}`);
} else if (engineSpec) {
  console.log(`app depends on ${engineName}@${engineSpec}`);
} else {
  console.log(`app has no "${engineName}" dependency; assuming the engine is compiled into the app bundle`);
}

sh('npm', ['run', 'build', '--if-present'], APP);

// 4. Package.
const localBuilder = path.join(APP, 'node_modules', '.bin', isWin ? 'electron-builder.cmd' : 'electron-builder');
const builder = fs.existsSync(localBuilder) ? [localBuilder] : ['npx', '--yes', `electron-builder@${ELECTRON_BUILDER_VERSION}`];
// Code signing is off unless WPSHIP_SIGN_COMMAND is set (docs/CODE-SIGNING.md).
// Then a copy of electron-builder.yml with the signing hook added is used.
let builderConfig = path.join(ROOT, 'installer', 'electron-builder.yml');
if (process.env.WPSHIP_SIGN_COMMAND) {
  const publisherName = process.env.WPSHIP_SIGN_PUBLISHER;
  if (!publisherName) {
    console.error('WPSHIP_SIGN_COMMAND is set, so WPSHIP_SIGN_PUBLISHER must be too: the exact name on the code-signing certificate.');
    process.exit(1);
  }
  const anchor = '  signAndEditExecutable: true\n';
  const yml = fs.readFileSync(builderConfig, 'utf8').replace(/\r\n/g, '\n');
  if (!yml.includes(anchor)) {
    console.error('installer/electron-builder.yml no longer has "signAndEditExecutable: true" under win:, so the signing hook cannot be added.');
    process.exit(1);
  }
  // JSON strings are valid YAML double-quoted strings, so paths and names stay intact.
  const signing =
    '  signtoolOptions:\n' +
    `    sign: ${JSON.stringify(path.join(ROOT, 'installer', 'scripts', 'sign-win.cjs'))}\n` +
    `    publisherName: ${JSON.stringify(publisherName)}\n` +
    '    signingHashAlgorithms: [sha256]\n';
  builderConfig = path.join(STAGING, 'electron-builder.signed.yml');
  fs.writeFileSync(builderConfig, yml.replace(anchor, anchor + signing));
  console.log(`\nCode signing is on (publisher: ${publisherName}).`);
} else {
  console.log('\nCode signing is off (WPSHIP_SIGN_COMMAND is not set): the installer will not be signed.');
}
const builderArgs = ['--projectDir', APP, '--config', builderConfig, '--win', '--x64', '--publish', 'never'];
if (args.has('--dir')) builderArgs.push('--dir');
sh(builder[0], [...builder.slice(1), ...builderArgs], ROOT);

// 5. Check the output.
const unpacked = path.join(OUT, 'win-unpacked');
if (!fs.existsSync(path.join(unpacked, 'WPShip.exe'))) {
  console.error('win-unpacked/WPShip.exe missing');
  process.exit(1);
}
if (!fs.existsSync(path.join(unpacked, 'resources', 'wpship-receiver.zip'))) {
  console.error('receiver plugin ZIP missing from resources');
  process.exit(1);
}
if (!args.has('--dir')) {
  const exe = fs.readdirSync(OUT).find((f) => /^WPShip-Setup-.*\.exe$/.test(f));
  if (!exe) {
    console.error('installer .exe not produced');
    process.exit(1);
  }
  console.log(`\nInstaller: ${path.join(OUT, exe)} (${(fs.statSync(path.join(OUT, exe)).size / 1048576).toFixed(1)} MB)`);
}
