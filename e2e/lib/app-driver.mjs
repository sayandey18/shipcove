// Drives the real Shipcove desktop app (app/, built with `npm run build`) the way
// a person would: add the target host by pasting the connection string, pick
// the Studio site, press "Publish to live site", confirm, and later roll back from
// History. Used by `node e2e/run.mjs --via-app`, so every check in checks.mjs
// runs against a deployment the app made. Tampered-package checks still use
// the engine directly (the app has no way to send a tampered package, by design).
//
// Linux needs a display and a keyring (the app refuses to store secrets
// without real OS encryption): run under `dbus-run-session` with an unlocked
// gnome-keyring and `xvfb-run`; see e2e/scripts/with-desktop.sh.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const TARGET_NAME = 'E2E production';
const SITE_NAME = 'E2E Studio Source';
const PULL_SITE_NAME = 'E2E Pull Site';
// The app's labels for the "Also keep from the live site" switches.
const KEEP_LABELS = { comments: 'Comments', orders: 'WooCommerce orders', forms: 'Form entries' };
// The app's labels for "What to publish".
const SCOPE_LABELS = { full: 'Everything', files: 'Files only', database: 'Database only' };

export async function createAppAdapter({ root, work, caFile, phpVersion, engineAdapter }) {
  const appDir = path.join(root, 'app');
  const req = createRequire(path.join(appDir, 'package.json'));
  const { chromium } = req('playwright-core');
  const meta = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  if (!fs.existsSync(path.join(appDir, meta.main))) throw new Error(`app is not built (${meta.main} missing); run "npm run build" in app/`);

  const userData = path.join(work, 'app-userdata');
  const studioDir = path.join(work, 'app-studio');
  const shots = path.join(work, 'app-screens');
  fs.mkdirSync(shots, { recursive: true });
  let shot = 0;

  // The app is started as a normal process and reached over the DevTools
  // protocol. (Playwright's own Electron launcher forces Chromium's
  // "basic" password store, which the app rightly refuses to keep secrets in.)
  async function withApp(fn, extraEnv = {}) {
    const electronBin = req('electron');
    const args = ['--remote-debugging-port=0', `--user-data-dir=${userData}`];
    if (process.platform === 'linux') {
      // Chromium refuses its sandbox when run as root (containers). In CI the
      // app runs as a normal user with its sandbox on.
      if (process.getuid?.() === 0) args.push('--no-sandbox');
      args.push('--password-store=gnome-libsecret');
    }
    args.push(appDir);
    const child = spawn(electronBin, args, {
      env: { ...process.env, NODE_EXTRA_CA_CERTS: caFile, DEV_CONFIG_DIR: studioDir, ...extraEnv },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const log = fs.createWriteStream(path.join(work, 'app-stderr.log'), { flags: 'a' });
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('the app did not start within 30 s')), 30000);
      child.stderr.on('data', (d) => {
        log.write(d);
        buf += d;
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      child.on('exit', (code, signal) => reject(new Error(`the app exited early (code ${code}, signal ${signal}); see e2e/work/app-stderr.log: ${buf.slice(-400)}`)));
    });
    const browser = await chromium.connectOverCDP(wsUrl);
    const problems = [];
    try {
      let win;
      for (let i = 0; i < 100 && !win; i++) {
        win = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools:'));
        if (!win) await new Promise((r) => setTimeout(r, 200));
      }
      if (!win) throw new Error('the app opened no window');
      win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
      await win.waitForSelector('text=Publish to live site', { timeout: 20000 });
      const snap = async (name) => win.screenshot({ path: path.join(shots, `${String(++shot).padStart(2, '0')}-${name}.png`) }).catch(() => undefined);
      const result = await fn(win, snap);
      if (problems.length) throw new Error(problems.join('; '));
      return result;
    } finally {
      await browser.close().catch(() => undefined);
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.on('exit', r)));
      log.end();
    }
  }

  // Opens one of the app's pickers and chooses an option, unless it is already chosen.
  async function pick(win, trigger, optionName) {
    const button = win.getByRole('button', { name: trigger }).first();
    await button.click();
    const option = win.getByRole('option', { name: optionName, exact: true });
    if ((await option.getAttribute('aria-selected')) === 'true') await win.keyboard.press('Escape');
    else await option.click();
  }

  // Waits for the run the next click starts, through the app's own progress channel.
  const armOutcome = (win, timeoutMs) =>
    win.evaluate((t) => {
      window.__e2eOutcome = new Promise((resolve) => {
        const stop = window.shipcove.onRunMessage((m) => {
          if (m.kind === 'finished') {
            stop();
            resolve(m.outcome);
          }
        });
        setTimeout(() => resolve({ status: 'timeout' }), t);
      });
    }, timeoutMs);

  async function ensureTarget(win, snap, credentials) {
    const info = await win.evaluate(() => window.shipcove.appInfo());
    if (!info.ok || !info.value.engine.wired) throw new Error(`app reports the engine is not wired: ${JSON.stringify(info)}`);
    if (!info.value.storage.available) throw new Error('app reports secure storage is unavailable (no unlocked keyring?)');
    let targets = await win.evaluate(() => window.shipcove.listTargets());
    if (!targets.ok) throw new Error(`listTargets: ${JSON.stringify(targets)}`);
    if (targets.value.length === 0) {
      await win.getByRole('button', { name: 'Target hosts', exact: true }).click();
      await win.getByRole('button', { name: /^Add (your first )?target$/ }).first().click();
      // Paste the connection string the way Ctrl+V does on the paste box.
      await win.getByRole('group', { name: 'Paste the connection string' }).evaluate((el, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, credentials.connectionString);
      await win.getByText('Filled from connection string').waitFor({ timeout: 5000 });
      await win.getByLabel('Name').fill(TARGET_NAME);
      await snap('add-target');
      await win.getByRole('button', { name: 'Save target' }).click();
      await win.waitForTimeout(800);
      targets = await win.evaluate(() => window.shipcove.listTargets());
      if (!targets.ok || targets.value.length !== 1) throw new Error(`target was not saved: ${JSON.stringify(targets)}`);
      const t = targets.value[0];
      if ('secret' in t || 'secretEnc' in t) throw new Error('the shared secret reached the app window');
      if (t.productionUrl.replace(/\/$/, '') !== credentials.url.replace(/\/$/, '') || t.keyId !== credentials.keyId) {
        throw new Error(`pasted connection string filled the wrong values: ${t.productionUrl} ${t.keyId}`);
      }
      const test = await win.evaluate((id) => window.shipcove.testTarget(id), t.id);
      await snap('target-tested');
      if (!test.ok) throw new Error(`Test connection failed: ${JSON.stringify(test.error)}`);
    }
    return targets.value[0];
  }

  async function openPullDialog(win) {
    await win.getByRole('button', { name: 'Studio sites', exact: true }).click();
    // The sidebar lists the site too; the row on the Studio sites screen is the one with the button.
    const button = win.locator('li', { hasText: PULL_SITE_NAME }).getByRole('button', { name: 'Pull from live…' });
    await button.waitFor({ timeout: 30000 });
    await button.click();
    const dialog = win.getByRole('dialog');
    await dialog.waitFor({ timeout: 10000 });
    return dialog;
  }

  async function openHistoryRow(win, credentials, jobId) {
    const target = await ensureTarget(win, () => undefined, credentials);
    await win.getByRole('button', { name: 'History', exact: true }).click();
    await pick(win, /^(Target host: |Select a target host$)/, `${target.name} (${target.productionUrl})`);
    const row = win.locator('li', { hasText: jobId });
    await row.waitFor({ timeout: 30000 });
    return row;
  }

  return {
    describe: () => ({ ...engineAdapter.describe(), drivenBy: `${meta.name} ${meta.version} (Electron UI)` }),
    buildPackage: engineAdapter.buildPackage,

    // Studio sites → Pull from live…: replace a Studio site with the live site. The app finds
    // Studio's CLI through SHIPCOVE_STUDIO_CLI, pointed at e2e/studio-standin for this launch only.
    async pull({ sitePath, credentials, uploads = true }) {
      // A fresh app, as for a publish; Undo (restorePull) then uses the record this pull keeps.
      fs.rmSync(userData, { recursive: true, force: true });
      fs.mkdirSync(studioDir, { recursive: true });
      fs.writeFileSync(
        path.join(studioDir, 'config.json'),
        JSON.stringify({ version: 2, sites: [{ id: '5f0c6a3e-6c55-4d8a-9a34-0e2e2e000002', name: PULL_SITE_NAME, path: sitePath, port: 8881, phpVersion }] }),
      );
      return withApp(async (win, snap) => {
        const target = await ensureTarget(win, snap, credentials);
        const dialog = await openPullDialog(win);
        await dialog.getByLabel('Live site to pull from').selectOption({ label: `${target.name} (${target.productionUrl})` });
        const media = dialog.getByRole('switch', { name: "Bring the live site's media" });
        if ((await media.getAttribute('aria-checked')) !== String(uploads)) await media.click();
        await snap('pull-confirm');
        await armOutcome(win, 15 * 60 * 1000);
        await dialog.getByRole('button', { name: 'Replace the Studio site' }).click();
        const started = Date.now();
        const outcome = await win.evaluate(() => window.__e2eOutcome);
        await win.waitForTimeout(500);
        await snap('pull-finished');
        if (outcome.status !== 'succeeded') throw new Error(`app pull ended as ${outcome.status}: ${JSON.stringify(outcome).slice(0, 400)}`);
        if ((await dialog.getByRole('button', { name: 'Undo pull' }).count()) === 0) throw new Error('the finished pull offers no Undo pull');
        await dialog.getByRole('button', { name: 'Close' }).click();
        await win.getByRole('dialog').waitFor({ state: 'detached', timeout: 10000 });
        const record = Object.values(JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).pulls ?? {})[0];
        if (!record) throw new Error('the app kept no record of the copy for Undo');
        return {
          ok: true,
          exportId: outcome.deploymentId,
          backupDir: path.join(userData, 'pull-backups', record.folder),
          summary: `pulled from the app in ${((Date.now() - started) / 1000).toFixed(1)}s, export ${outcome.deploymentId}`,
        };
      }, { SHIPCOVE_STUDIO_CLI: path.join(root, 'e2e', 'studio-standin', 'cli', 'main.mjs') });
    },

    // Undo the last pull from the same dialog.
    async restorePull() {
      return withApp(async (win, snap) => {
        const dialog = await openPullDialog(win);
        const undo = dialog.getByRole('button', { name: 'Undo that pull' });
        await undo.waitFor({ timeout: 20000 });
        await undo.click();
        await dialog.getByText('The Studio site is back as it was before the pull.').waitFor({ timeout: 5 * 60 * 1000 });
        await snap('pull-undone');
        return { ok: true };
      });
    },

    // remember: keep the app's data from the last publish (target, settings and what that publish put
    // live), the way a person publishing again would; otherwise every publish starts from a fresh app.
    async deploy({ sitePath, credentials, preserveUsers = false, keepData = [], exclude, scope = 'full', remember = false }) {
      if (!remember) fs.rmSync(userData, { recursive: true, force: true });
      fs.mkdirSync(studioDir, { recursive: true });
      // A WordPress Studio config listing the source site, as Studio writes it.
      fs.writeFileSync(
        path.join(studioDir, 'config.json'),
        JSON.stringify({ version: 2, sites: [{ id: '5f0c6a3e-6c55-4d8a-9a34-0e2e2e000001', name: SITE_NAME, path: sitePath, port: 8881, phpVersion }] }),
      );
      return withApp(async (win, snap) => {
        const target = await ensureTarget(win, snap, credentials);
        if (exclude?.rules?.length) {
          // Studio sites → Don't publish…: type the list the way a person would.
          await win.getByRole('button', { name: 'Studio sites', exact: true }).click();
          const row = win.locator('li', { hasText: SITE_NAME });
          await row.getByRole('button', { name: "Don't publish…" }).click();
          const box = win.getByRole('dialog').getByLabel("Don't publish");
          await box.fill(exclude.rules.join('\n'));
          await win.waitForTimeout(400);
          await snap('dont-publish');
          await win.getByRole('button', { name: 'Save list' }).click();
          await win.getByRole('dialog').waitFor({ state: 'detached', timeout: 10000 });
        }
        await win.getByRole('button', { name: 'Publish', exact: true }).click();
        await pick(win, /^(Change|Choose) Studio site$/, SITE_NAME);
        await pick(win, /^(Change|Choose) target host$/, `${target.name} (${target.productionUrl})`);
        await snap('publish-ready');
        await win.getByRole('button', { name: 'Publish to live site' }).click();
        await armOutcome(win, 15 * 60 * 1000);
        // "Keep production's user accounts" (on before the first publish to a
        // target; after that the app starts with the last publish's switches).
        const dialog = win.getByRole('dialog');
        // "What to publish": Everything each time the dialog opens.
        const scopeRadio = dialog.getByRole('radio', { name: SCOPE_LABELS[scope], exact: true });
        if ((await scopeRadio.getAttribute('aria-checked')) !== 'true') await scopeRadio.click();
        if (scope === 'files') {
          // Users and live data are about the database, which a files-only publish leaves alone.
          if (await dialog.getByRole('switch', { name: "Keep production's user accounts" }).count()) throw new Error('the users switch is still shown for a files-only publish');
          await dialog.getByRole('status', { name: 'Checking what will be published' }).waitFor({ state: 'detached', timeout: 2 * 60 * 1000 });
          await snap('confirm-files-only');
          await dialog.getByRole('button', { name: 'Publish files now' }).click();
          const outcome = await win.evaluate(() => window.__e2eOutcome);
          await win.waitForTimeout(500);
          await snap('publish-files-finished');
          if (outcome.status !== 'succeeded') throw new Error(`app publish ended as ${outcome.status}: ${JSON.stringify(outcome).slice(0, 400)}`);
          return { ok: true, id: outcome.deploymentId, outcome, summary: `files-only publish from the app, deployment ${outcome.deploymentId}` };
        }
        const keepUsers = dialog.getByRole('switch', { name: "Keep production's user accounts" });
        if ((await keepUsers.getAttribute('aria-checked')) !== String(!!preserveUsers)) await keepUsers.click();
        // "Also keep from the live site": the switches appear once the preview
        // of the package has loaded. Set every one, since the app remembers them.
        await dialog.getByRole('status', { name: 'Checking what will be published' }).waitFor({ state: 'detached', timeout: 2 * 60 * 1000 });
        for (const [group, label] of Object.entries(KEEP_LABELS)) {
          const keep = dialog.getByRole('switch', { name: label });
          const want = keepData.includes(group);
          if (want) await keep.waitFor({ timeout: 2 * 60 * 1000 });
          else if ((await keep.count()) === 0) continue;
          if ((await keep.getAttribute('aria-checked')) !== String(want)) await keep.click();
        }
        // Let the switches finish their animation before the screenshot.
        if (keepData.length) await win.waitForTimeout(400);
        // The preview must say which whole folders the list leaves on the live site.
        for (const folder of exclude?.keptFolders ?? []) {
          const said = dialog.getByText(new RegExp(`The live site keeps its own .*${folder}`));
          if ((await said.count()) === 0) throw new Error(`the publish dialog did not say the live site keeps its own ${folder} folder`);
        }
        await snap(keepData.length ? 'confirm-keep-data' : preserveUsers ? 'confirm-keep-users' : 'confirm-replace-users');
        await win.getByRole('dialog').getByRole('button', { name: /^Publish (now|and replace users|database now|database and replace users)$/ }).click();
        const started = Date.now();
        const outcome = await win.evaluate(() => window.__e2eOutcome);
        await win.waitForTimeout(500);
        await snap('publish-finished');
        if (outcome.status !== 'succeeded') throw new Error(`app publish ended as ${outcome.status}: ${JSON.stringify(outcome).slice(0, 400)}`);
        return { ok: true, id: outcome.deploymentId, outcome, summary: `published from the app in ${((Date.now() - started) / 1000).toFixed(1)}s, deployment ${outcome.deploymentId}` };
      });
    },

    async rollback({ credentials, deployment }) {
      return withApp(async (win, snap) => {
        const target = await ensureTarget(win, snap, credentials);
        await win.getByRole('button', { name: 'History', exact: true }).click();
        await pick(win, /^(Target host: |Select a target host$)/, `${target.name} (${target.productionUrl})`);
        const row = win.locator('li', { hasText: deployment.id });
        await row.waitFor({ timeout: 30000 });
        await snap('history');
        await row.getByRole('button', { name: 'Roll back' }).click();
        await armOutcome(win, 15 * 60 * 1000);
        await win.getByRole('dialog').getByRole('button', { name: 'Roll back now' }).click();
        const outcome = await win.evaluate(() => window.__e2eOutcome);
        await win.waitForTimeout(500);
        await snap('rollback-finished');
        return { ok: outcome.status === 'succeeded', outcome, summary: `rollback from the app ended as ${outcome.status}` };
      });
    },

    // A job left unfinished on the server, finished with History's Resume button.
    async resume({ credentials, deploymentId }) {
      return withApp(async (win, snap) => {
        const row = await openHistoryRow(win, credentials, deploymentId);
        await snap('history-unfinished');
        await row.getByRole('button', { name: 'Resume', exact: true }).click();
        await armOutcome(win, 15 * 60 * 1000);
        await win.getByRole('dialog').getByRole('button', { name: 'Resume now' }).click();
        const outcome = await win.evaluate(() => window.__e2eOutcome);
        await win.waitForTimeout(500);
        await snap('resume-finished');
        return { ok: outcome.status === 'succeeded', id: outcome.deploymentId, status: outcome.status === 'succeeded' ? 'completed' : outcome.status, outcome, summary: `resume from the app ended as ${outcome.status}` };
      });
    },

    // The same, removed with History's Cancel job button.
    async cancel({ credentials, deploymentId }) {
      return withApp(async (win, snap) => {
        const row = await openHistoryRow(win, credentials, deploymentId);
        await row.getByRole('button', { name: 'Cancel job', exact: true }).click();
        await win.getByRole('dialog').getByRole('button', { name: 'Cancel job', exact: true }).click();
        await win.getByRole('dialog').waitFor({ state: 'detached', timeout: 30000 });
        await row.getByText('cancelled', { exact: true }).waitFor({ timeout: 30000 });
        await snap('cancel-finished');
        return { ok: true, id: deploymentId, status: 'cancelled', summary: `cancelled ${deploymentId} from the app` };
      });
    },
  };
}
