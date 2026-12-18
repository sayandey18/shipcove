#!/usr/bin/env node
// Builds the Shipcove Windows installer (NSIS) with the engine bundled.
//
//   node installer/build-win.mjs [--skip-install] [--dir]
//
//   --skip-install  reuse existing node_modules in engine/ and app/
//   --dir           build the unpacked app only (dist-installer/win-unpacked), no installer
//
// Environment:
//   SHIPCOVE_PLUGIN_ZIP  prebuilt receiver plugin ZIP to bundle; otherwise it is
//                      built from plugin/ with installer/scripts/build-plugin-zip.sh
//   SHIPCOVE_SIGN_COMMAND, SHIPCOVE_SIGN_PUBLISHER
//                      turn code signing on; see docs/CODE-SIGNING.md. Unset
//                      (the default, and in CI), nothing is signed.
//
// Runs on Windows (the CI job uses windows-latest). It also runs on Linux/macOS
// for the --dir build, which is useful to check packaging, but the NSIS
// installer itself is only built and tested on Windows. The Linux packages are
// built by installer/build-linux.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { BUILDER_CONFIG, OUT, ROOT, STAGING, fail, runElectronBuilder, stageApp } from './lib/stage.mjs';

const args = new Set(process.argv.slice(2));

// 1–3. Plugin ZIP, engine, app.
stageApp({ skipInstall: args.has('--skip-install') });

// 4. Package.
// Code signing is off unless SHIPCOVE_SIGN_COMMAND is set (docs/CODE-SIGNING.md).
// The WPSHIP_ names from before the rename are still read when the new ones are not set.
// Then a copy of electron-builder.yml with the signing hook added is used.
let builderConfig = BUILDER_CONFIG;
const signCommand = process.env.SHIPCOVE_SIGN_COMMAND ?? process.env.WPSHIP_SIGN_COMMAND;
if (signCommand) {
  if (!process.env.SHIPCOVE_SIGN_COMMAND) process.env.SHIPCOVE_SIGN_COMMAND = signCommand; // For sign-win.cjs.
  const publisherName = process.env.SHIPCOVE_SIGN_PUBLISHER ?? process.env.WPSHIP_SIGN_PUBLISHER;
  if (!publisherName) {
    fail('SHIPCOVE_SIGN_COMMAND is set, so SHIPCOVE_SIGN_PUBLISHER must be too: the exact name on the code-signing certificate.');
  }
  const anchor = '  signAndEditExecutable: true\n';
  const yml = fs.readFileSync(builderConfig, 'utf8').replace(/\r\n/g, '\n');
  if (!yml.includes(anchor)) {
    fail('installer/electron-builder.yml no longer has "signAndEditExecutable: true" under win:, so the signing hook cannot be added.');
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
  console.log('\nCode signing is off (SHIPCOVE_SIGN_COMMAND is not set): the installer will not be signed.');
}
runElectronBuilder(builderConfig, ['--win', '--x64', ...(args.has('--dir') ? ['--dir'] : [])]);

// 5. Check the output.
const unpacked = path.join(OUT, 'win-unpacked');
if (!fs.existsSync(path.join(unpacked, 'Shipcove.exe'))) fail('win-unpacked/Shipcove.exe missing');
if (!fs.existsSync(path.join(unpacked, 'resources', 'shipcove-receiver.zip'))) fail('receiver plugin ZIP missing from resources');
if (!args.has('--dir')) {
  const exe = fs.readdirSync(OUT).find((f) => /^Shipcove-Setup-.*\.exe$/.test(f));
  if (!exe) fail('installer .exe not produced');
  console.log(`\nInstaller: ${path.join(OUT, exe)} (${(fs.statSync(path.join(OUT, exe)).size / 1048576).toFixed(1)} MB)`);
}
