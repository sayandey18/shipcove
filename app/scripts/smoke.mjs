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
    if (label === 'Studio sites') {
      // The "Don't publish" list: a rule that can't be used is refused, a good one is saved for this site.
      await win.getByRole('button', { name: "Don't publish…" }).first().click();
      const box = win.getByRole('dialog').getByLabel("Don't publish");
      await box.waitFor({ timeout: 5000 }).catch(() => problems.push("the Don't publish dialog did not open"));
      await box.fill('../wp-config.php');
      if (!(await win.getByRole('button', { name: 'Save list' }).isDisabled())) problems.push("a Don't publish rule outside wp-content could be saved");
      await box.fill('uploads/backups/\n*.psd');
      await win.waitForTimeout(400);
      await win.screenshot({ path: path.join(shots, '2b-dont-publish.png') });
      await win.getByRole('button', { name: 'Save list' }).click();
      await win.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => problems.push("the Don't publish dialog did not close after saving"));
      const rules = await win.evaluate(async () => {
        const detected = await window.shipcove.detectSites();
        const id = detected.ok ? detected.value.sites[0]?.id : undefined;
        return id ? window.shipcove.excludeRules(id) : null;
      });
      console.log("Don't publish list after save:", JSON.stringify(rules));
      if (!rules?.ok || JSON.stringify(rules.value) !== JSON.stringify(['uploads/backups/', '*.psd'])) problems.push("the Don't publish list was not saved");

      // Pull from live: with no target host yet the dialog asks for one and offers nothing to press.
      await win.getByRole('button', { name: 'Pull from live…' }).first().click();
      const pull = win.getByRole('dialog');
      await pull.getByText('Add a target host first').waitFor({ timeout: 5000 }).catch(() => problems.push('the Pull dialog did not open, or did not ask for a target host'));
      if (!(await pull.getByRole('button', { name: 'Replace the Studio site' }).isDisabled())) problems.push('a pull could be started with no target host');
      await win.waitForTimeout(400);
      await win.screenshot({ path: path.join(shots, '2c-pull.png') });
      await pull.getByRole('button', { name: 'Cancel' }).click();
      await win.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => problems.push('the Pull dialog did not close'));
    }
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
        // "What to publish": Files only hides the database switches and renames the button; Everything brings them back.
        const confirm = win.getByRole('dialog');
        await confirm.getByRole('radio', { name: 'Files only', exact: true }).click();
        await win.waitForTimeout(200);
        if (await confirm.getByRole('switch', { name: "Keep production's user accounts" }).count()) problems.push('the users switch is shown for a files-only publish');
        if (!(await confirm.getByRole('button', { name: 'Publish files now' }).count())) problems.push('a files-only publish has no "Publish files now" button');
        await win.screenshot({ path: path.join(shots, '6b-confirm-files-only.png') });
        await confirm.getByRole('radio', { name: 'Everything', exact: true }).click();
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

  // Settings: General, Updates and About, and a preference that is saved by the main process.
  await win.getByRole('button', { name: 'Settings', exact: true }).click();
  await win.getByRole('heading', { name: 'General', exact: true }).waitFor({ timeout: 5000 }).catch(() => problems.push('Settings › General did not open'));
  await win.waitForTimeout(300);
  await win.screenshot({ path: path.join(shots, '8-settings-general.png') });
  const askSwitch = win.getByRole('switch', { name: 'Ask before removing things' });
  if ((await askSwitch.getAttribute('aria-checked')) !== 'true') problems.push('"Ask before removing things" is not on by default');
  await askSwitch.click();
  await win.waitForTimeout(300);
  const afterToggle = await win.evaluate(() => window.shipcove.getSettings());
  if (!afterToggle.ok || afterToggle.value.preferences.confirmRemovals !== false) problems.push(`turning a setting off was not saved: ${JSON.stringify(afterToggle)}`);
  await askSwitch.click();
  await win.getByRole('button', { name: 'Dark theme' }).click();
  await win.waitForTimeout(300);
  if (!(await win.evaluate(() => document.documentElement.classList.contains('dark')))) problems.push('the dark theme did not apply');
  await win.screenshot({ path: path.join(shots, '9-settings-general-dark.png') });
  await win.getByRole('radio', { name: 'System' }).click();
  await win.waitForTimeout(200);
  const themeSaved = await win.evaluate(() => window.shipcove.getSettings());
  if (!themeSaved.ok || themeSaved.value.preferences.theme !== 'system') problems.push('choosing the System theme was not saved');

  await win.getByRole('button', { name: 'Updates', exact: true }).click();
  await win.waitForTimeout(300);
  const update = await win.evaluate(() => window.shipcove.updateState());
  console.log('update state:', JSON.stringify(update));
  if (!update.ok) problems.push(`updateState failed: ${update.error.message}`);
  // A development build can't replace itself, and says so instead of offering to install.
  else if (!process.env.SHIPCOVE_SMOKE_PACKAGED && update.value.canInstall) problems.push('a development build says it can install updates');
  await win.screenshot({ path: path.join(shots, '10-settings-updates.png') });

  await win.getByRole('button', { name: 'About', exact: true }).click();
  await win.getByText('GNU General Public License v2.0 or later').waitFor({ timeout: 5000 }).catch(() => problems.push('Settings › About did not open'));
  await win.screenshot({ path: path.join(shots, '11-settings-about.png') });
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
