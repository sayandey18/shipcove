// Launches the built app with Playwright's Electron driver, visits every
// screen, fails on console errors, and saves screenshots to ./screenshots.
// Usage: npm run build && npm run smoke   (on Linux CI: xvfb-run -a npm run smoke)
import { _electron as electron } from 'playwright-core';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'screenshots');
await mkdir(shots, { recursive: true });
const userData = await mkdtemp(path.join(os.tmpdir(), 'shipcove-smoke-'));

// A stand-in WordPress Studio install: Studio's config.json listing one site folder
// that looks like WordPress with the SQLite drop-in. The real engine reads it.
const studioHome = await mkdtemp(path.join(os.tmpdir(), 'shipcove-studio-'));
const siteDir = path.join(studioHome, 'bakery');
await mkdir(path.join(siteDir, 'wp-includes'), { recursive: true });
await mkdir(path.join(siteDir, 'wp-content', 'database'), { recursive: true });
await writeFile(path.join(siteDir, 'wp-load.php'), '<?php');
await writeFile(path.join(siteDir, 'wp-includes', 'version.php'), "<?php\n$wp_version = '6.7.1';\n");
await writeFile(path.join(siteDir, 'wp-config.php'), "<?php\n$table_prefix = 'wp_';\n");
await writeFile(path.join(siteDir, 'wp-content', 'db.php'), '<?php // SQLite Database Integration drop-in');
await writeFile(path.join(siteDir, 'wp-content', 'database', '.ht.sqlite'), '');
await mkdir(path.join(studioHome, '.studio'));
await writeFile(
  path.join(studioHome, '.studio', 'config.json'),
  JSON.stringify({ version: 2, sites: [{ id: '8c0e1d1e-2f43-4a4b-9a55-1d2f3a4b5c6d', name: 'Bakery', path: siteDir, port: 8881, phpVersion: '8.3' }] }),
);

const args = [root, `--user-data-dir=${userData}`];
// Chromium refuses its sandbox when run as root (containers, CI); never needed on Windows.
if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
if (process.env.SHIPCOVE_SMOKE_DISABLE_GPU) args.push('--disable-gpu');
// Linux only: e.g. gnome-libsecret, to test with a real keyring instead of basic_text.
if (process.env.SHIPCOVE_SMOKE_PASSWORD_STORE) args.push(`--password-store=${process.env.SHIPCOVE_SMOKE_PASSWORD_STORE}`);

const app = await electron.launch({ args, env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1', DEV_CONFIG_DIR: path.join(studioHome, '.studio') } });
const problems = [];
try {
  const win = await app.firstWindow();
  win.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await win.setViewportSize({ width: 1180, height: 780 }).catch(() => undefined);
  await win.waitForSelector('text=Publish to live site', { timeout: 15000 });

  // Security: the page must not reach Node or Electron internals.
  const exposure = await win.evaluate(() => ({
    require: typeof globalThis.require,
    process: typeof globalThis.process,
    bridge: typeof window.shipcove,
    bridgeKeys: Object.keys(window.shipcove ?? {}).sort(),
  }));
  if (exposure.require !== 'undefined' || exposure.process !== 'undefined') problems.push(`renderer can reach Node: ${JSON.stringify(exposure)}`);
  if (exposure.bridge !== 'object') problems.push('preload bridge missing');

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    const p = w.webContents.getLastWebPreferences();
    return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox };
  });
  if (!prefs.contextIsolation || prefs.nodeIntegration || !prefs.sandbox) problems.push(`unsafe webPreferences: ${JSON.stringify(prefs)}`);

  const info = await win.evaluate(() => window.shipcove.appInfo());
  console.log('appInfo:', JSON.stringify(info));
  if (!info.ok || !info.value.engine.wired) problems.push('the deployment engine is not wired into this build');

  await win.screenshot({ path: path.join(shots, '1-publish.png') });
  for (const [label, file] of [
    ['Studio sites', '2-sites.png'],
    ['Target hosts', '3-targets.png'],
    ['History', '5-history.png'],
  ]) {
    await win.getByRole('button', { name: label, exact: true }).click();
    await win.waitForTimeout(400);
    if (label === 'Studio sites') {
      // Detected by the real engine from the stand-in Studio config above.
      await win.getByText('Bakery', { exact: true }).first().waitFor({ timeout: 10000 }).catch(() => problems.push('the Studio site was not detected'));
    }
    await win.screenshot({ path: path.join(shots, file) });
    if (label === 'Target hosts') {
      await win.getByRole('button', { name: /^Add (your first )?target$/ }).first().click();
      // Saving the empty form shows red errors; each one must clear as soon as its field is fixed.
      await win.getByRole('button', { name: 'Save target' }).click();
      const nameError = win.getByText('Give this target a name.');
      await nameError.waitFor({ timeout: 5000 }).catch(() => problems.push('saving an empty add-target form showed no error'));
      await win.getByLabel('Name').fill('Company site');
      if (await nameError.count()) problems.push('the Name error stayed after the name was filled in');
      // Nothing listens on this port, so every request fails fast and stays on this computer.
      await win.getByLabel('Production URL').fill('https://localhost:9');
      await win.getByLabel('Key ID').fill('wpk_3f9a1c2b7d4e5f60');
      await win.getByLabel('Shared secret').fill('x'.repeat(43));
      const stillInvalid = await win.locator('input[aria-invalid="true"]').count();
      if (stillInvalid) problems.push(`${stillInvalid} add-target field(s) kept a red error after being fixed`);
      await win.getByRole('button', { name: 'Save target' }).click();
      await win.waitForTimeout(600);
      
      const saved = await win.evaluate(() => window.shipcove.listTargets());
      console.log('targets after save:', JSON.stringify(saved));
      if (!saved.ok) problems.push(`listTargets failed: ${saved.error.message}`);
      else if (info.ok && info.value.storage.available) {
        if (saved.value.length !== 1) problems.push('target was not saved although secure storage is available');
        for (const t of saved.value) if ('secret' in t || 'secretEnc' in t) problems.push('a secret reached the renderer');
        await win.screenshot({ path: path.join(shots, '4-targets-saved.png') });
        const test = await win.evaluate((id) => window.shipcove.testTarget(id), saved.value[0].id);
        console.log('test connection result:', JSON.stringify(test));
        if (test.ok) problems.push('a connection test to a closed port reported success');

        // Publish for real: the engine must fail at the connection step and the UI must say so.
        await win.getByRole('button', { name: 'Publish', exact: true }).click();
        await win.getByRole('button', { name: 'Publish to live site' }).click();
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(shots, '6-confirm.png') });
        // Listen before starting, so a fast failure isn't missed.
        await win.evaluate(() => {
          window.__shipcoveOutcome = new Promise((resolve) => {
            const stop = window.shipcove.onRunMessage((m) => {
              if (m.kind === 'finished') {
                stop();
                resolve(m.outcome);
              }
            });
            setTimeout(() => resolve({ status: 'timeout' }), 60000);
          });
        });
        await win.getByRole('dialog').getByRole('button', { name: 'Publish now' }).click();
        const outcome = await win.evaluate(() => window.__shipcoveOutcome);
        console.log('publish outcome:', JSON.stringify(outcome));
        if (outcome.status !== 'failed') problems.push(`publishing to a closed port ended as ${outcome.status}`);
        await win.waitForTimeout(400);
        await win.screenshot({ path: path.join(shots, '7-publish-failed.png') });
        await win.getByRole('button', { name: 'History', exact: true }).click();
        await win.waitForTimeout(400);
      } else {
        if (saved.value.length !== 0) problems.push('a target was saved without secure storage');
        if (!(await win.getByText("operating system's secure storage isn't available").first().isVisible())) problems.push('no secure-storage error shown');
        await win.keyboard.press('Escape');
      }
    }
  }
} finally {
  await app.close();
  await rm(userData, { recursive: true, force: true });
  await rm(studioHome, { recursive: true, force: true });
}

if (problems.length) {
  console.error('Smoke test problems:\n' + problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log(`Smoke test passed. Screenshots in ${shots}`);
