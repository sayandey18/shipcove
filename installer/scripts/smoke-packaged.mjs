#!/usr/bin/env node
// Launches a packaged WPShip.exe (installed or unpacked) with Playwright's
// Electron driver and checks that it starts, that the deployment engine is
// wired into this build, that OS secret storage (DPAPI on Windows) works, and
// that the receiver plugin ZIP shipped with it.
//
//   node installer/scripts/smoke-packaged.mjs <path-to-WPShip.exe>
//
// Uses playwright-core from app/node_modules (a dev dependency of the app).

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const exe = path.resolve(process.argv[2] || '');
if (!fs.existsSync(exe)) {
  console.error(`not found: ${exe}`);
  process.exit(1);
}
const require = createRequire(path.join(ROOT, 'app', 'package.json'));
const { _electron: electron } = require('playwright-core');

const zip = path.join(path.dirname(exe), 'resources', 'wpship-receiver.zip');
const problems = [];
if (!fs.existsSync(zip) || fs.statSync(zip).size < 1000) problems.push(`receiver plugin ZIP missing or empty: ${zip}`);

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wpship-packaged-'));
const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`], timeout: 60000 });
try {
  const win = await app.firstWindow();
  win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await win.waitForSelector('text=Publish to live site', { timeout: 30000 });
  const info = await win.evaluate(() => window.wpship.appInfo());
  console.log('appInfo:', JSON.stringify(info));
  if (!info.ok) problems.push(`appInfo failed: ${JSON.stringify(info)}`);
  else {
    if (!info.value.engine?.wired) problems.push(`engine not wired in this build: ${info.value.engine?.reason || ''}`);
    if (process.platform === 'win32' && !info.value.storage?.available) problems.push('secure storage (DPAPI) not available');
  }
  await win.screenshot({ path: path.join(ROOT, 'dist-installer', 'smoke-packaged.png') }).catch(() => undefined);
} finally {
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
}

if (problems.length) {
  console.error('Packaged smoke test failed:\n' + problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log('Packaged smoke test passed');
