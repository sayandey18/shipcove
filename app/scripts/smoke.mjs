// Launches the built app with Playwright's Electron driver, visits every
// screen, fails on console errors, and saves screenshots to ./screenshots.
// Usage: npm run build && npm run smoke   (on Linux CI: xvfb-run -a npm run smoke)
import { _electron as electron } from 'playwright-core';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'screenshots');
await mkdir(shots, { recursive: true });
const userData = await mkdtemp(path.join(os.tmpdir(), 'wpship-smoke-'));

const args = [root, `--user-data-dir=${userData}`];
// Chromium refuses its sandbox when run as root (containers, CI); never needed on Windows.
if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
if (process.env.WPSHIP_SMOKE_DISABLE_GPU) args.push('--disable-gpu');
// Linux only: e.g. gnome-libsecret, to test with a real keyring instead of basic_text.
if (process.env.WPSHIP_SMOKE_PASSWORD_STORE) args.push(`--password-store=${process.env.WPSHIP_SMOKE_PASSWORD_STORE}`);

const app = await electron.launch({ args, env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } });
const problems = [];
try {
  const win = await app.firstWindow();
  win.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await win.setViewportSize({ width: 1180, height: 780 }).catch(() => undefined);
  await win.waitForSelector('text=Publish to Plesk', { timeout: 15000 });

  // Security: the page must not reach Node or Electron internals.
  const exposure = await win.evaluate(() => ({
    require: typeof globalThis.require,
    process: typeof globalThis.process,
    bridge: typeof window.wpship,
    bridgeKeys: Object.keys(window.wpship ?? {}).sort(),
  }));
  if (exposure.require !== 'undefined' || exposure.process !== 'undefined') problems.push(`renderer can reach Node: ${JSON.stringify(exposure)}`);
  if (exposure.bridge !== 'object') problems.push('preload bridge missing');

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    const p = w.webContents.getLastWebPreferences();
    return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox };
  });
  if (!prefs.contextIsolation || prefs.nodeIntegration || !prefs.sandbox) problems.push(`unsafe webPreferences: ${JSON.stringify(prefs)}`);

  const info = await win.evaluate(() => window.wpship.appInfo());
  console.log('appInfo:', JSON.stringify(info));

  await win.screenshot({ path: path.join(shots, '1-publish.png') });
  for (const [label, file] of [
    ['Studio sites', '2-sites.png'],
    ['Plesk targets', '3-targets.png'],
    ['History', '5-history.png'],
  ]) {
    await win.getByRole('button', { name: label, exact: true }).click();
    await win.waitForTimeout(400);
    await win.screenshot({ path: path.join(shots, file) });
    if (label === 'Plesk targets') {
      await win.getByRole('button', { name: 'Add target' }).click();
      await win.getByLabel('Name').fill('Company site');
      await win.getByLabel('Production URL').fill('https://www.example.com');
      await win.getByLabel('Key ID').fill('wpk_3f9a1c2b7d4e5f60');
      await win.getByLabel('Shared secret').fill('x'.repeat(43));
      await win.getByRole('button', { name: 'Save target' }).click();
      await win.waitForTimeout(600);
      
      const saved = await win.evaluate(() => window.wpship.listTargets());
      console.log('targets after save:', JSON.stringify(saved));
      if (!saved.ok) problems.push(`listTargets failed: ${saved.error.message}`);
      else if (info.ok && info.value.storage.available) {
        if (saved.value.length !== 1) problems.push('target was not saved although secure storage is available');
        for (const t of saved.value) if ('secret' in t || 'secretEnc' in t) problems.push('a secret reached the renderer');
        // The engine isn't wired: testing must fail loudly, never pretend.
        await win.getByRole('button', { name: 'Test connection' }).isDisabled().then((d) => {
          if (!d && !info.value.engine.wired) problems.push('Test connection enabled without an engine');
        });
        await win.screenshot({ path: path.join(shots, '4-targets-saved.png') });
        const test = await win.evaluate((id) => window.wpship.testTarget(id), saved.value[0].id);
        console.log('test connection result:', JSON.stringify(test));
        if (!info.value.engine.wired && (test.ok || test.error.code !== 'ENGINE_NOT_WIRED')) problems.push('testTarget did not report ENGINE_NOT_WIRED');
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
}

if (problems.length) {
  console.error('Smoke test problems:\n' + problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log(`Smoke test passed. Screenshots in ${shots}`);
