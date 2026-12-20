#!/usr/bin/env node
// Launches a packaged Shipcove (installed or unpacked: Shipcove.exe on Windows,
// shipcove on Linux) with Playwright's Electron driver and checks that it
// starts, that the deployment engine is wired into this build, that OS secret
// storage works (DPAPI on Windows; on Linux when SHIPCOVE_SMOKE_REQUIRE_STORAGE=1,
// which needs an unlocked keyring), and that the receiver plugin ZIP shipped
// with it. On Linux it also gives the app a stand-in home folder with
// WordPress Studio's ~/.studio/config.json and a site in ~/Studio, and checks
// that the packaged app lists that site.
//
// It also checks that the packaged app can update itself: it knows how it was
// installed (SHIPCOVE_SMOKE_INSTALL_KIND, when set, says what to expect) and a
// real check against Shipcove's GitHub Releases ends in a known state.
//
//   node installer/scripts/smoke-packaged.mjs <path-to-Shipcove.exe or shipcove>
//
// SHIPCOVE_SMOKE_EXPECT_VERSION, when set, is the version the app must report
// (the update tests use it to check the copy that an update installed).
//
// Uses playwright-core from app/node_modules (a dev dependency of the app).

import { spawnSync } from 'node:child_process';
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
const isLinux = process.platform === 'linux';

const problems = [];
// The installed .deb starts from /usr/bin/shipcove, a link into /opt/Shipcove. An
// AppImage keeps its files inside the image: extract just the ZIP to look at it.
let zip = path.join(path.dirname(fs.realpathSync(exe)), 'resources', 'shipcove-receiver.zip');
let extracted;
if (exe.endsWith('.AppImage')) {
  extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'shipcove-appimage-'));
  spawnSync(exe, ['--appimage-extract', 'resources/shipcove-receiver.zip'], { cwd: extracted, stdio: 'ignore' });
  zip = path.join(extracted, 'squashfs-root', 'resources', 'shipcove-receiver.zip');
}
if (!fs.existsSync(zip) || fs.statSync(zip).size < 1000) problems.push(`receiver plugin ZIP missing or empty: ${zip}`);
if (extracted) fs.rmSync(extracted, { recursive: true, force: true });

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'shipcove-packaged-'));
const launchArgs = [`--user-data-dir=${userData}`];
const env = { ...process.env };
let home;
if (isLinux) {
  // Studio on Linux keeps its site list in ~/.studio/config.json and its sites
  // in ~/Studio. The packaged app must find them there with no settings.
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'shipcove-home-'));
  const site = path.join(home, 'Studio', 'bakery');
  fs.mkdirSync(path.join(site, 'wp-includes'), { recursive: true });
  fs.mkdirSync(path.join(site, 'wp-content', 'database'), { recursive: true });
  fs.writeFileSync(path.join(site, 'wp-load.php'), '<?php');
  fs.writeFileSync(path.join(site, 'wp-includes', 'version.php'), "<?php\n$wp_version = '6.7.1';\n");
  fs.writeFileSync(path.join(site, 'wp-config.php'), "<?php\n$table_prefix = 'wp_';\n");
  fs.writeFileSync(path.join(site, 'wp-content', 'db.php'), '<?php // SQLite Database Integration drop-in');
  fs.writeFileSync(path.join(site, 'wp-content', 'database', '.ht.sqlite'), '');
  fs.mkdirSync(path.join(home, '.studio'));
  fs.writeFileSync(
    path.join(home, '.studio', 'config.json'),
    JSON.stringify({ version: 2, sites: [{ id: '8c0e1d1e-2f43-4a4b-9a55-1d2f3a4b5c6d', name: 'Bakery', path: site, port: 8881, phpVersion: '8.3' }] }),
  );
  env.HOME = home;
  delete env.DEV_CONFIG_DIR;
  // Chromium refuses its sandbox when run as root (containers); CI runs as a normal user.
  if (process.getuid?.() === 0) launchArgs.push('--no-sandbox');
}
const app = await electron.launch({ executablePath: exe, args: launchArgs, env, timeout: 60000 });
try {
  const win = await app.firstWindow();
  win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await win.waitForSelector('text=Publish to live site', { timeout: 30000 });
  const info = await win.evaluate(() => window.shipcove.appInfo());
  console.log('appInfo:', JSON.stringify(info));
  if (!info.ok) problems.push(`appInfo failed: ${JSON.stringify(info)}`);
  else {
    // The update tests say which version the updated copy must be.
    const wantVersion = process.env.SHIPCOVE_SMOKE_EXPECT_VERSION;
    if (wantVersion && info.value.version !== wantVersion) problems.push(`expected version ${wantVersion}, got ${info.value.version}`);
    if (!info.value.engine?.wired) problems.push(`engine not wired in this build: ${info.value.engine?.reason || ''}`);
    if (process.platform === 'win32' && !info.value.storage?.available) problems.push('secure storage (DPAPI) not available');
    if (isLinux && process.env.SHIPCOVE_SMOKE_REQUIRE_STORAGE === '1' && !info.value.storage?.available) {
      problems.push(`secure storage (keyring) not available: backend ${info.value.storage?.backend ?? 'unknown'}`);
    }
  }
  if (isLinux) {
    const detected = await win.evaluate(() => window.shipcove.detectSites());
    const names = detected.ok ? detected.value.sites.map((s) => s.name) : [];
    console.log('Studio sites found:', JSON.stringify(names));
    if (!detected.ok) problems.push(`detectSites failed: ${JSON.stringify(detected.error)}`);
    else if (!names.includes('Bakery')) problems.push(`the Studio site in ~/Studio was not found; looked in ${JSON.stringify(detected.value.searched)}`);
  }
  const update = await win.evaluate(() => window.shipcove.updateState());
  console.log('update state:', JSON.stringify(update));
  if (!update.ok) problems.push(`updateState failed: ${JSON.stringify(update.error)}`);
  else {
    const want = process.env.SHIPCOVE_SMOKE_INSTALL_KIND;
    if (!update.value.canInstall) problems.push(`the packaged app can't update itself: ${update.value.unsupportedReason ?? 'no reason given'}`);
    if (want && update.value.installKind !== want) problems.push(`expected install kind ${want}, got ${update.value.installKind}`);
    // A real check against GitHub. Nothing is downloaded: that takes the user's click.
    const checked = await win.evaluate(() => window.shipcove.checkForUpdates());
    console.log('update check:', JSON.stringify(checked));
    const kind = checked.ok ? checked.value.status.kind : 'failed';
    // GitHub can be unreachable or rate-limit a runner; that is reported, not a broken build.
    if (!['up-to-date', 'available', 'no-release', 'error'].includes(kind)) problems.push(`the update check ended as ${kind}`);
    if (checked.ok && checked.value.status.kind === 'error' && !['UPDATE_NETWORK', 'UPDATE_RATE_LIMITED'].includes(checked.value.status.code))
      problems.push(`the update check failed: ${checked.value.status.code}`);
  }
  await win.screenshot({ path: path.join(ROOT, 'dist-installer', 'smoke-packaged.png') }).catch(() => undefined);
} finally {
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
  if (home) fs.rmSync(home, { recursive: true, force: true });
}

if (problems.length) {
  console.error('Packaged smoke test failed:\n' + problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log('Packaged smoke test passed');
