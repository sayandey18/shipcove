#!/usr/bin/env node
// Builds the Shipcove Linux packages (x64) with the engine bundled:
//
//   dist-installer/Shipcove-<version>-amd64.deb       Debian, Ubuntu and their derivatives
//   dist-installer/Shipcove-<version>-x86_64.AppImage  any other distribution, no install needed
//
//   node installer/build-linux.mjs [--skip-install] [--dir]
//
//   --skip-install  reuse existing node_modules in engine/ and app/
//   --dir           build the unpacked app only (dist-installer/linux-unpacked)
//
// Environment:
//   SHIPCOVE_PLUGIN_ZIP  prebuilt receiver plugin ZIP to bundle; otherwise it is
//                      built from plugin/ with installer/scripts/build-plugin-zip.sh
//
// Runs on Linux (the CI job uses ubuntu-latest). The packages are not signed.

import fs from 'node:fs';
import path from 'node:path';
import { APP, BUILDER_CONFIG, OUT, fail, runElectronBuilder, stageApp } from './lib/stage.mjs';

const args = new Set(process.argv.slice(2));
if (process.platform !== 'linux') fail('build-linux.mjs runs on Linux only.');

// 1–3. Plugin ZIP, engine, app.
stageApp({ skipInstall: args.has('--skip-install') });

// 4. Package.
runElectronBuilder(BUILDER_CONFIG, ['--linux', '--x64', ...(args.has('--dir') ? ['--dir'] : [])]);

// 5. Check the output.
const unpacked = path.join(OUT, 'linux-unpacked');
if (!fs.existsSync(path.join(unpacked, 'shipcove'))) fail('linux-unpacked/shipcove missing');
if (!fs.existsSync(path.join(unpacked, 'resources', 'shipcove-receiver.zip'))) fail('receiver plugin ZIP missing from resources');
if (!args.has('--dir')) {
  const version = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  for (const name of [`Shipcove-${version}-amd64.deb`, `Shipcove-${version}-x86_64.AppImage`]) {
    const file = path.join(OUT, name);
    if (!fs.existsSync(file)) fail(`${name} not produced`);
    console.log(`\nPackage: ${file} (${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`);
  }
}
