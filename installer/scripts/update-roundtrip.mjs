#!/usr/bin/env node
// Updates an installed copy of Shipcove the way a user does, through the app's
// own Check, Download and Restart buttons (the same IPC calls the page makes),
// from a local update feed instead of GitHub Releases, and checks that the
// copy that starts afterwards is the new version.
//
//   node installer/scripts/update-roundtrip.mjs \
//     --app <installed Shipcove.exe, or the shipcove binary of an extracted AppImage> \
//     --feed <folder with latest.yml / latest-linux.yml and the new installer> \
//     --expect <version the feed offers> \
//     [--kind nsis|appimage] [--port 47621]
//
// The installed copy must already read its updates from
// http://127.0.0.1:<port>/ (installer/scripts/use-local-update-feed.mjs).
// Exit code 0 when the update was found, downloaded, verified by
// electron-updater and handed to the installer; checking the result is the
// caller's next step (launch the new copy, compare versions).

import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const exe = path.resolve(args.app ?? '');
const feed = path.resolve(args.feed ?? '');
const expect = args.expect;
const kind = args.kind;
const port = Number(args.port ?? 47621);
if (!existsSync(exe) || !existsSync(feed) || !expect) {
  console.error('usage: update-roundtrip.mjs --app <exe> --feed <folder> --expect <version> [--kind nsis|appimage] [--port 47621]');
  process.exit(2);
}

const require = createRequire(path.join(ROOT, 'app', 'package.json'));
const { _electron: electron } = require('playwright-core');

// A static file server with byte ranges, like GitHub's download host, so
// electron-updater can also try its differential (blockmap) download.
const requests = [];
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  const file = path.join(feed, name);
  requests.push(`${req.method} /${name} ${req.headers.range ?? ''}`.trim());
  if (!file.startsWith(feed + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  const size = statSync(file).size;
  const range = /^bytes=(.+)$/.exec(req.headers.range ?? '');
  if (!range) {
    res.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
    return;
  }
  const parts = range[1].split(',').map((r) => {
    const [a, b] = r.trim().split('-');
    const start = a === '' ? size - Number(b) : Number(a);
    const end = a === '' || b === '' ? size - 1 : Math.min(Number(b), size - 1);
    return { start, end };
  });
  if (parts.some((p) => !(p.start >= 0 && p.start <= p.end))) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    return;
  }
  if (parts.length === 1) {
    const { start, end } = parts[0];
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  const boundary = `shipcove${Date.now()}`;
  res.writeHead(206, { 'Content-Type': `multipart/byteranges; boundary=${boundary}` });
  (async () => {
    for (const { start, end } of parts) {
      res.write(`--${boundary}\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${start}-${end}/${size}\r\n\r\n`);
      for await (const chunk of createReadStream(file, { start, end })) res.write(chunk);
      res.write('\r\n');
    }
    res.end(`--${boundary}--\r\n`);
  })().catch(() => res.destroy());
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
console.log(`Update feed: http://127.0.0.1:${port}/ serving ${feed}`);

const problems = [];
const log = [];
const userData = mkdtempSync(path.join(os.tmpdir(), 'shipcove-update-'));
const launchArgs = [`--user-data-dir=${userData}`];
// Chromium refuses its sandbox when run as root (containers); CI runs as a normal user.
if (process.getuid?.() === 0) launchArgs.push('--no-sandbox');

const app = await electron.launch({ executablePath: exe, args: launchArgs, env: { ...process.env }, timeout: 60000 });
const proc = app.process();
proc.stdout?.on('data', (d) => log.push(String(d)));
proc.stderr?.on('data', (d) => log.push(String(d)));
const exited = new Promise((resolve) => proc.once('exit', (code) => resolve(code)));

/** Waits until the main process reports one of the given update states. */
async function waitFor(win, kinds, timeoutMs) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const s = await win.evaluate(() => window.shipcove.updateState());
    if (!s.ok) throw new Error(`updateState failed: ${JSON.stringify(s.error)}`);
    if (kinds.includes(s.value.status.kind)) return s.value;
    if (s.value.status.kind === 'error') throw new Error(`update ${s.value.status.during} failed: ${s.value.status.code} ${s.value.status.message}`);
    if (Date.now() > until) throw new Error(`timed out waiting for ${kinds.join('/')}, last state ${s.value.status.kind}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

let handedOver = false;
try {
  const win = await app.firstWindow();
  win.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await win.waitForSelector('text=Publish to live site', { timeout: 30000 });

  const before = await win.evaluate(() => window.shipcove.updateState());
  if (!before.ok) throw new Error(`updateState failed: ${JSON.stringify(before.error)}`);
  console.log(`Installed copy: ${before.value.currentVersion} (${before.value.installKind})`);
  if (!before.value.canInstall) throw new Error(`this copy can't update itself: ${before.value.unsupportedReason ?? 'no reason given'}`);
  if (kind && before.value.installKind !== kind) throw new Error(`expected install kind ${kind}, got ${before.value.installKind}`);
  if (before.value.currentVersion === expect) throw new Error(`the installed copy is already ${expect}; the feed must offer a newer version`);

  const checked = await win.evaluate(() => window.shipcove.checkForUpdates());
  if (!checked.ok) throw new Error(`checkForUpdates failed: ${JSON.stringify(checked.error)}`);
  const status = checked.value.status;
  if (status.kind !== 'available') throw new Error(`the update check ended as ${status.kind}${status.code ? ` (${status.code})` : ''}, expected an available update`);
  if (status.release.version !== expect) throw new Error(`the feed offered ${status.release.version}, expected ${expect}`);
  console.log(`Found ${status.release.version}`);

  const downloaded = await win.evaluate(() => window.shipcove.downloadUpdate());
  if (!downloaded.ok) throw new Error(`downloadUpdate failed: ${JSON.stringify(downloaded.error)}`);
  await waitFor(win, ['downloaded'], 10 * 60 * 1000);
  console.log('Downloaded and verified by electron-updater');

  // Restart to install: the app quits, the installer replaces it and starts the new copy.
  await win.evaluate(() => window.shipcove.installUpdate()).catch(() => undefined);
  const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('timeout'), 120000))]);
  if (code === 'timeout') throw new Error('the app did not quit to install the update');
  handedOver = true;
  console.log(`The app quit to install the update (exit code ${code})`);
} catch (error) {
  problems.push(error instanceof Error ? error.message : String(error));
} finally {
  if (!handedOver) await app.close().catch(() => undefined);
  server.close();
  rmSync(userData, { recursive: true, force: true });
}

console.log(`Feed requests:\n${requests.map((r) => `  ${r}`).join('\n')}`);
const updaterLines = log.join('').split(/\r?\n/).filter((l) => l.includes('[updater]'));
console.log(`Updater log:\n${updaterLines.map((l) => `  ${l}`).join('\n')}`);
if (problems.length) {
  console.error('Update round trip failed:\n' + problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log('Update round trip: handed over to the installer');
