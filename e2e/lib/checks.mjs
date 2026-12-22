// The end-to-end checks. Each check records pass, fail or untested with a
// detail line. Checks read real state from the target; the engine's own
// "success" answer is recorded but never trusted on its own.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ShipcoveClient, sign } from './client.mjs';
import { tamperPackage } from './tamper.mjs';

const OLD_HOST = 'localhost:8881';

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function httpsGet(url, caFile) {
  // curl keeps TLS verification on and trusts only the e2e CA.
  const out = spawnSync('curl', ['-sS', '--cacert', caFile, '-o', '-', '-w', '\n%{http_code}', url], { maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) return { status: 0, body: Buffer.alloc(0), error: out.stderr.toString() };
  const buf = out.stdout;
  const nl = buf.lastIndexOf(0x0a);
  return { status: Number(buf.subarray(nl + 1).toString()), body: buf.subarray(0, nl) };
}

const postKey = (p) => `${p.type}|${p.status}|${p.title}`;
const postSet = (snap) => snap.posts.map(postKey).sort();

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// A URL as json_encode writes it inside stored JSON: backslashes doubled
// first, then every slash escaped.
function jsonEscaped(url) {
  return url.replace(/\\/g, '\\\\').replace(/\//g, '\\/');
}

// Rewrites source URLs to target URLs the way a correct migration should,
// so expected values can be derived from the source snapshot.
function migrate(value, sourceUrl, targetUrl) {
  if (typeof value === 'string') {
    return value.split(sourceUrl).join(targetUrl).split(jsonEscaped(sourceUrl)).join(jsonEscaped(targetUrl));
  }
  if (Array.isArray(value)) return value.map((v) => migrate(v, sourceUrl, targetUrl));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, migrate(v, sourceUrl, targetUrl)]));
  }
  return value;
}

export async function runChecks(ctx, checks) {
  const { engine, credentials, source, before, sourceUrl, targetUrl, caFile, log } = ctx;

  const check = (name, ok, detail = '') => {
    checks.push({ name, status: ok ? 'pass' : 'fail', detail });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
    return ok;
  };
  const untested = (name, detail) => {
    checks.push({ name, status: 'untested', detail });
    log(`UNTESTED ${name} — ${detail}`);
  };

  const receiverBasename = credentials.pluginBasename;

  // ---------------------------------------------------------------- deploy
  let deployResult;
  try {
    deployResult = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, preserveUsers: false });
    check('deploy: engine reports success', deployResult.ok === true, deployResult.summary || '');
  } catch (err) {
    const message = String(err.message || err);
    // Sites made by the SQLite plugin's legacy driver (v2.x) carry no MySQL
    // schema, and the engine's own converter refuses them; it needs Studio's
    // CLI for those. Without Studio here, the honest outcome is a clear
    // refusal that leaves production untouched.
    if (/^v2\./.test(ctx.sqlitePlugin || '') && message.startsWith('DB_UNSUPPORTED')) {
      const snap = ctx.snapshot('target-after-refused-deploy');
      const untouched = sameJson(postSet(snap), postSet(before)) && snap.options.blogdescription === before.options.blogdescription;
      check('legacy SQLite database: refused clearly without Studio CLI, production untouched', untouched, message);
      checks.push({ name: 'deploy of a legacy-driver SQLite site', status: 'known-limitation', detail: 'needs WordPress Studio\'s CLI, which cannot run in this Linux test (see docs/KNOWN-LIMITATIONS.md)' });
      log('KNOWN LIMITATION deploy of a legacy-driver SQLite site — needs Studio CLI');
      return;
    }
    check('deploy: engine reports success', false, message);
    untested('deploy: verification', 'deploy did not complete, so nothing to verify');
    untested('rollback', 'no deployment to roll back');
    return;
  }

  const after = ctx.snapshot('target-after-deploy');

  check('target still runs on MySQL', after.db_engine === 'mysql' && after.db_class === 'wpdb', `${after.db_engine}/${after.db_class}`);
  check('SQLite drop-in was not copied to production', after.files.sqlite_dropin_present === false);
  check('siteurl and home are the production URL', after.options.siteurl === targetUrl && after.options.home === targetUrl, `${after.options.siteurl} | ${after.options.home}`);
  check('site title and tagline come from Studio', after.options.blogname === source.options.blogname && after.options.blogdescription === source.options.blogdescription, `${after.options.blogname} | ${after.options.blogdescription}`);
  check('active theme matches Studio', after.options.template === source.options.template && after.options.stylesheet === source.options.stylesheet, `${after.options.template}/${after.options.stylesheet}`);
  check('child theme files arrived intact', after.files.child_theme_functions_sha256 === source.files.child_theme_functions_sha256);
  check('permalink structure matches Studio', after.options.permalink_structure === source.options.permalink_structure);
  check('custom plugin files present and active', after.files.fixture_plugin_present && after.options.active_plugins.includes('shipcove-e2e-fixture/shipcove-e2e-fixture.php'), after.options.active_plugins.join(', '));
  check('receiver plugin still active after deploy', after.options.active_plugins.includes(receiverBasename), receiverBasename);
  check('posts and pages match Studio exactly', sameJson(postSet(after), postSet(source)), `target: ${postSet(after).length}, source: ${postSet(source).length}`);
  check('production-only post was replaced', !after.posts.some((p) => p.title === 'Production-only post'));

  const srcHello = source.posts.find((p) => p.title === 'Hello from Studio');
  const dstHello = after.posts.find((p) => p.title === 'Hello from Studio');
  check('post content URLs rewritten (plain and JSON-escaped)', !!dstHello && dstHello.content === migrate(srcHello.content, sourceUrl, targetUrl), dstHello ? '' : 'post missing');
  check('post meta URLs rewritten', !!dstHello && dstHello.meta_url === migrate(srcHello.meta_url, sourceUrl, targetUrl));
  check('serialized post meta rewritten and still valid', !!dstHello && sameJson(dstHello.meta_arr, migrate(srcHello.meta_arr, sourceUrl, targetUrl)));
  check('featured image kept', !!dstHello && dstHello.has_thumbnail === true);
  check('serialized option still unserializes', after.serialized.unserializes === true);
  check('serialized option URLs rewritten', sameJson(after.serialized.value, migrate(source.serialized.value, sourceUrl, targetUrl)), JSON.stringify(after.serialized.value));

  const unicodeSrc = source.posts.find((p) => p.title.startsWith('Ünïcödé'));
  const unicodeDst = after.posts.find((p) => p.title === unicodeSrc.title);
  check('Unicode, emoji, quotes and backslashes survive SQLite→MySQL', !!unicodeDst && unicodeDst.content_sha1 === unicodeSrc.content_sha1);

  // PROTOCOL.md §6.2: every text column, GUIDs included.
  const leftover = after.needles[OLD_HOST];
  check('no Studio URL left anywhere in the database', leftover.rows === 0, JSON.stringify(leftover.where));

  check('every post author exists on production', after.orphan_authors === 0, `${after.orphan_authors} posts without an author`);
  check('users from Studio exist on production', source.users.every((u) => after.users.some((v) => v.login === u.login)), after.users.map((u) => u.login).join(', '));

  const mediaOk = source.media.every((m) => {
    const d = after.media.find((x) => x.file === m.file);
    return d && d.exists && d.sha256 === m.sha256 && d.subsizes_found === m.subsizes_total;
  });
  check('media files and generated sizes match byte for byte', mediaOk, after.media.map((m) => `${m.file}:${m.exists}`).join(', '));
  const big = source.media.find((m) => m.size > 2 * 1024 * 1024);
  check('a media file larger than PHP upload_max_filesize (2M) arrived', !!big && after.media.some((m) => m.file === big.file && m.sha256 === big.sha256), big ? `${big.size} bytes` : 'fixture missing');

  // Over HTTPS, as a visitor would.
  const page = httpsGet(`${targetUrl}/about-studio-source/`, caFile);
  check('page served over HTTPS with plugin shortcode working', page.status === 200 && page.body.toString().includes('marker-from-studio'), `HTTP ${page.status}`);
  const post = httpsGet(`${targetUrl}/hello-from-studio/`, caFile);
  check('pretty permalink resolves on production', post.status === 200 && !post.body.toString().includes(OLD_HOST), `HTTP ${post.status}`);
  // Production was on Plain permalinks with no WordPress block in .htaccess:
  // the deployment must write it, with the plugin's custom post type included,
  // and nobody pressing Save Changes under Settings → Permalinks.
  const book = httpsGet(`${targetUrl}/books/studio-field-guide/`, caFile);
  check('custom post type pretty link resolves with no manual flush', book.status === 200 && book.body.toString().includes('book-marker-from-studio'), `HTTP ${book.status}`);
  const books = httpsGet(`${targetUrl}/books/`, caFile);
  check('custom post type archive resolves with no manual flush', books.status === 200 && books.body.toString().includes('Studio Field Guide'), `HTTP ${books.status}`);
  const htaccess = ctx.readHtaccess('/var/www/html');
  check('.htaccess gets the WordPress block and keeps the host\'s own rules', htaccess.includes('# BEGIN WordPress') && htaccess.includes('RewriteBase /') && htaccess.includes('X-Shipcove-E2E-Custom'), htaccess.split('\n').filter((l) => /BEGIN|RewriteBase/.test(l)).join(' | '));
  if (big) {
    const file = httpsGet(`${targetUrl}/wp-content/uploads/${big.file}`, caFile);
    check('large media file served over HTTPS byte for byte', file.status === 200 && sha256(file.body) === big.sha256, `HTTP ${file.status}`);
  }

  // ------------------------------------------------------------- negatives
  // Run with an independent protocol client so a bug shared by the engine's
  // signer and the plugin's verifier can't make these pass.
  const client = new ShipcoveClient({ ...credentials, caFile });
  const unchangedSince = (name, ref) => {
    const snap = ctx.snapshot(name);
    return sameJson(postSet(snap), postSet(ref)) && snap.options.blogdescription === ref.options.blogdescription && sameJson(snap.files.plugins, ref.files.plugins);
  };
  const expectRefused = (name, res, status, code) =>
    check(name, res.status === status && res.data?.code === code, `HTTP ${res.status} ${res.data?.code || JSON.stringify(res.data).slice(0, 120)}`);

  try {
    const ok = await client.request('GET', '/status');
    check('signed status request is accepted', ok.status === 200 && ok.data.protocol === 1, `HTTP ${ok.status}`);
    expectRefused('wrong HMAC secret is refused', await client.request('GET', '/status', { overrides: { secret: 'x'.repeat(43) } }), 401, 'shipcove_bad_signature');
    expectRefused('unknown key ID is refused', await client.request('GET', '/status', { overrides: { keyId: 'wpk_0000000000000000' } }), 401, 'shipcove_bad_key');
    expectRefused('stale timestamp is refused', await client.request('GET', '/status', { overrides: { timestamp: Math.floor(Date.now() / 1000) - 3600 } }), 401, 'shipcove_clock_skew');
    const nonce = `e2e-replay-${Date.now()}`;
    const first = await client.request('GET', '/status', { overrides: { nonce } });
    const second = await client.request('GET', '/status', { overrides: { nonce } });
    check('replayed request is refused', first.status === 200 && second.status === 401 && second.data?.code === 'shipcove_replay', `first HTTP ${first.status}, replay HTTP ${second.status} ${second.data?.code || ''}`);
    // A signed request whose body was changed after signing.
    const forged = await client.request('POST', '/deployments', {
      json: { manifest: {}, totalSize: 1, sha256: '0'.repeat(64) },
      overrides: { signature: sign({ secret: credentials.secret, method: 'POST', path: '/shipcove/v1/deployments', timestamp: Math.floor(Date.now() / 1000), nonce: 'e2e-forged-body-nonce', body: Buffer.from('{}') }), nonce: 'e2e-forged-body-nonce' },
    });
    expectRefused('request body changed after signing is refused', forged, 401, 'shipcove_bad_signature');
    const insecure = ctx.httpInsideTarget('/wp-json/shipcove/v1/status');
    check('plain HTTP is refused', insecure.status === 403 && insecure.code === 'shipcove_https_required', `HTTP ${insecure.status} ${insecure.code || ''}`);
  } catch (err) {
    check('authentication negative cases ran', false, String(err.message || err));
  }

  if (!engine.buildPackage) {
    untested('tampered packages are refused', 'the engine adapter cannot write a package to disk');
  } else {
    try {
      const pkg = await engine.buildPackage({ sitePath: ctx.sitePath, sourceUrl, out: path.join(ctx.work, 'tamper') });
      for (const kind of ['flip-byte', 'modified-file', 'extra-file', 'path-traversal', 'outside-wp-content']) {
        const file = tamperPackage(pkg.file, kind, path.join(ctx.work, 'tamper'));
        const res = await client.upload(file, pkg.manifest, kind === 'flip-byte' ? { sha256Override: pkg.sha256 } : {});
        // Only a refusal for the right reason counts: a rate limit or a busy
        // server means the case did not really run.
        const VALIDATION = ['shipcove_checksum_mismatch', 'shipcove_invalid_package', 'shipcove_bad_manifest', 'shipcove_missing_chunks', 'shipcove_bad_chunk'];
        let refused = false;
        let detail = '';
        if (res.init.status !== 201) {
          refused = VALIDATION.includes(res.init.data?.code);
          detail = `init HTTP ${res.init.status} ${res.init.data?.code || ''}`;
        } else if (res.chunk) {
          refused = VALIDATION.includes(res.chunk.data?.code);
          detail = `chunk HTTP ${res.chunk.status} ${res.chunk.data?.code || ''}`;
        } else if (res.finalize.status !== 200) {
          refused = VALIDATION.includes(res.finalize.data?.code);
          detail = `finalize HTTP ${res.finalize.status} ${res.finalize.data?.code || ''} ${JSON.stringify(res.finalize.data?.data?.problems || '').slice(0, 160)}`;
        } else {
          // Accepted at finalize: it must still fail during apply without touching production.
          const applied = await client.applyUntilDone(res.id);
          refused = applied.data?.status === 'failed' && applied.data?.untouched === true;
          detail = `finalize accepted; apply ended ${applied.data?.status} untouched=${applied.data?.untouched}`;
        }
        if (res.id && !refused) await client.request('DELETE', `/deployments/${res.id}`);
        const unchanged = unchangedSince(`target-after-tamper-${kind}`, after);
        check(`tampered package (${kind}) is refused`, refused && unchanged, `${detail}${unchanged ? '' : ' — TARGET CHANGED'}`);
      }
    } catch (err) {
      check('tampered packages are refused', false, String(err.message || err));
    }
  }

  // ---------------------------------------------------------------- history
  try {
    const history = await client.request('GET', '/deployments');
    if (history.status !== 200) throw new Error(`history: HTTP ${history.status} ${history.data?.code || ''}`);
    const items = history.data?.items || [];
    const found = items.find((j) => j.id === deployResult.id);
    check('deployment history lists the deploy as completed', !!found && found.status === 'completed' && found.backup?.available === true, found ? `${found.status}, backup ${found.backup?.available}` : `${items.length} items, deploy ${deployResult.id} not found`);
  } catch (err) {
    check('deployment history lists the deploy', false, String(err.message || err));
  }

  // --------------------------------------------------------------- rollback
  try {
    const res = await engine.rollback({ targetUrl, credentials, deployment: deployResult });
    check('rollback: engine reports success', res.ok === true, res.summary || '');
  } catch (err) {
    check('rollback: engine reports success', false, String(err.message || err));
    return;
  }
  const rolled = ctx.snapshot('target-after-rollback');
  check('rollback restores posts and pages', sameJson(postSet(rolled), postSet(before)), `now: ${postSet(rolled).length}, before: ${postSet(before).length}`);
  check('rollback restores production-only post', rolled.posts.some((p) => p.title === 'Production-only post'));
  check('rollback restores options', rolled.options.blogname === before.options.blogname && rolled.options.blogdescription === before.options.blogdescription && rolled.options.siteurl === targetUrl && rolled.options.stylesheet === before.options.stylesheet, `${rolled.options.blogname} | ${rolled.options.stylesheet}`);
  check('rollback restores theme and plugin files', sameJson(rolled.files.themes, before.files.themes) && sameJson(rolled.files.plugins.filter((p) => p !== credentials.pluginFolder), before.files.plugins.filter((p) => p !== credentials.pluginFolder)), `${rolled.files.themes.join(',')} | ${rolled.files.plugins.join(',')}`);
  check('rollback removes deployed media', rolled.media.length === before.media.length, `${rolled.media.length} attachments`);
  check('receiver plugin still active after rollback', rolled.options.active_plugins.includes(receiverBasename));
  const home = httpsGet(`${targetUrl}/`, caFile);
  check('production site serves after rollback', home.status === 200, `HTTP ${home.status}`);

  fs.writeFileSync(path.join(ctx.work, 'deploy-result.json'), JSON.stringify(deployResult, null, 2));

  // -------------------------------------------- a publish left unfinished
  // The app closed after uploading: the job blocks every later publish until
  // it is finished (Resume) or cancelled (Cancel job) from History.
  await unfinishedJobScenario(ctx, check, untested, rolled);

  // ------------------------------------- deploy keeping production's users
  // The app's default: production's users and passwords stay as they are.
  await keepUsersScenario(ctx, check);

  // ------------------------------- deploy keeping production's comments
  await keepCommentsScenario(ctx, check);

  // ------------------------------------------ the "Don't publish" list
  await dontPublishScenario(ctx, check);

  // ------------------------------- files only, then the database only
  await scopeScenario(ctx, check);

  // --------------------------------- sending only the files that changed
  await changedFilesScenario(ctx, check);

  // ------------------------------------ pulling the live site into Studio
  await pullScenario(ctx, check);
}

// Pulling replaces a Studio site with the live site: its database (now at the
// Studio address), its themes, plugins and uploads, with Studio's own files
// kept and a copy of the Studio site from before. Runs on a copy of the
// source site, so the other scenarios keep theirs. The live site must not
// change at all.
async function pullScenario(ctx, check) {
  const { engine, credentials, sourceUrl, caFile } = ctx;
  if (typeof engine.pull !== 'function') {
    check('pull: the driver can pull', false, 'no pull() in this driver');
    return;
  }
  const client = new ShipcoveClient({ ...credentials, caFile });
  const site = path.join(ctx.work, 'pull-site');
  const root = '/e2e-work/pull-site';
  fs.rmSync(site, { recursive: true, force: true });
  fs.cpSync(ctx.sitePath, site, { recursive: true });
  // A helper Studio writes into mu-plugins; a pull must keep it.
  const helper = path.join(site, 'wp-content', 'mu-plugins', '0-sqlite.php');
  fs.writeFileSync(helper, '<?php // a Studio helper\n');
  const studioBefore = ctx.snapshotSourceSite('pull-site-before', root);
  const live = ctx.snapshot('target-before-pull');
  let res;
  try {
    res = await engine.pull({ sitePath: site, sourceUrl, credentials, backupRoot: path.join(ctx.work, 'pull-backups') });
    check('pull: reports success', res.ok !== false && !!res.backupDir, res.summary || '');
  } catch (err) {
    check('pull: reports success', false, String(err.message || err));
    return;
  }
  const pulled = ctx.snapshotSourceSite('pull-site-after', root);
  const plugins = (snap) => snap.files.plugins.filter((p) => p !== credentials.pluginFolder);
  check('pull: posts and pages are the live site\'s', sameJson(postSet(pulled), postSet(live)), `${pulled.posts.length} posts`);
  check('pull: the Studio site keeps its own address', pulled.options.siteurl === sourceUrl && pulled.options.home === sourceUrl, `${pulled.options.siteurl} | ${pulled.options.home}`);
  check('pull: no live address is left in the Studio database', pulled.needles['localhost:8443'].rows === 0, JSON.stringify(pulled.needles['localhost:8443']));
  check('pull: users and passwords are the live site\'s', sameJson(pulled.users.map(userKey).sort(), live.users.map(userKey).sort()));
  check('pull: settings are the live site\'s', pulled.options.blogname === live.options.blogname && pulled.options.stylesheet === live.options.stylesheet, pulled.options.blogname);
  check('pull: themes and plugins are the live site\'s, without the receiver plugin', sameJson(pulled.files.themes, live.files.themes) && sameJson(plugins(pulled), plugins(live)) && !fs.existsSync(path.join(site, 'wp-content', 'plugins', credentials.pluginFolder)), `${pulled.files.themes.join(',')} | ${pulled.files.plugins.join(',')}`);
  check('pull: the receiver plugin is not switched on in Studio', !pulled.options.active_plugins.includes(credentials.pluginBasename), pulled.options.active_plugins.join(','));
  check('pull: media files arrived', pulled.media.length === live.media.length && pulled.media.every((m) => m.exists), `${pulled.media.filter((m) => m.exists).length}/${pulled.media.length}`);
  check("pull: Studio's own files stay (SQLite drop-in, its integration, its helpers)", fs.existsSync(helper) && fs.existsSync(path.join(site, 'wp-content', 'db.php')) && fs.existsSync(path.join(site, 'wp-content', 'mu-plugins', 'sqlite-database-integration')));
  const after = ctx.snapshot('target-after-pull');
  check('pull: the live site is unchanged', sameJson(postSet(after), postSet(live)) && sameJson(after.files.themes, live.files.themes) && after.options.siteurl === live.options.siteurl);
  const job = await client.request('GET', `/exports/${res.exportId}`);
  check('pull: the export is deleted from the live server', job.data?.status === 'completed', `export ${job.data?.status}`);
  const history = await client.request('GET', '/deployments', { query: '?page=1&perPage=5' });
  check('pull: the export is not listed as a publish', !(history.data?.items || []).some((j) => j.kind === 'export'));
  try {
    await engine.restorePull({ backupDir: res.backupDir });
    const restored = ctx.snapshotSourceSite('pull-site-restored', root);
    check('pull: the kept copy puts the Studio site back', sameJson(postSet(restored), postSet(studioBefore)) && sameJson(restored.files.themes, studioBefore.files.themes) && restored.options.blogname === studioBefore.options.blogname);
  } catch (err) {
    check('pull: the kept copy puts the Studio site back', false, String(err.message || err));
  }
}

// A publish after a publish sends only the files that changed; the live site
// copies the rest from itself and checks each one. When a file on the live
// site was edited in between, nothing is changed by that first try and every
// file is sent instead. Runs the same way through the engine and the app,
// which both remember what the last publish put live.
async function changedFilesScenario(ctx, check) {
  const { engine, credentials, source, sourceUrl, targetUrl, caFile } = ctx;
  const client = new ShipcoveClient({ ...credentials, caFile });
  const theme = source.options.stylesheet;
  const local = (name) => path.join(ctx.sitePath, 'wp-content', 'themes', theme, name);
  const live = (name) => `themes/${theme}/${name}`;
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  const names = ['delta-changed.css', 'delta-stable.css', 'delta-gone.css', 'delta-new.css'];
  const write = (name, text) => fs.writeFileSync(local(name), text);
  const cleanup = () => names.forEach((n) => fs.rmSync(local(n), { force: true }));
  // The engine path always remembers; the app keeps its data between these publishes, as a person's would.
  const publish = async (label, remember = true) => {
    try {
      const res = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, scope: 'files', remember });
      check(`changed files: ${label} reports success`, res.ok === true, res.summary || '');
      return res;
    } catch (err) {
      check(`changed files: ${label} reports success`, false, String(err.message || err));
      return null;
    }
  };
  const sentAndReused = async (id) => {
    const job = await client.request('GET', `/deployments/${id}`, { query: '?logsAfter=0&logLimit=500' });
    const line = (job.data?.logs || []).map((l) => l.message).find((m) => /^Changed files only:/.test(m)) || '';
    const m = /(\d+) files were sent; (\d+) unchanged files/.exec(line);
    return m ? { sent: Number(m[1]), reused: Number(m[2]), line } : { sent: null, reused: 0, line: line || 'no "Changed files only" line in the server log' };
  };

  // 1. A publish that the next one can build on.
  write('delta-changed.css', '/* version 1 */\n');
  write('delta-stable.css', '/* never changes on this computer */\n');
  write('delta-gone.css', '/* removed before the next publish */\n');
  const first = await publish('first publish', false);
  if (!first) return cleanup();

  // 2. Change one file, add one, remove one: only the first two are sent.
  write('delta-changed.css', '/* version 2 */\n');
  write('delta-new.css', '/* new */\n');
  fs.rmSync(local('delta-gone.css'), { force: true });
  const second = await publish('publish of changed files');
  if (!second) return cleanup();
  const counts = await sentAndReused(second.id);
  check('changed files: only the changed and new files were uploaded, the rest was copied on the server', counts.sent !== null && counts.sent <= 3 && counts.reused > 20, counts.line);
  const after = ctx.snapshot('target-after-changed-files');
  check('changed files: the changed file has its new content', ctx.targetFileSha(live('delta-changed.css')) === sha('/* version 2 */\n'));
  check('changed files: the new file arrived', ctx.targetFileSha(live('delta-new.css')) === sha('/* new */\n'));
  check('changed files: the removed file is gone from the live site', ctx.targetFileSha(live('delta-gone.css')) === null);
  check('changed files: unchanged files are all still there, byte for byte', ctx.targetFileSha(live('delta-stable.css')) === sha('/* never changes on this computer */\n') && after.files.child_theme_functions_sha256 === source.files.child_theme_functions_sha256 && after.files.fixture_plugin_present === true && sameJson(after.files.plugins.filter((p) => p !== credentials.pluginFolder).sort(), source.files.plugins.filter((p) => p !== credentials.pluginFolder).sort()));
  const home = httpsGet(`${targetUrl}/`, caFile);
  check('changed files: the site serves', home.status === 200, `HTTP ${home.status}`);

  // 3. Someone edits a file on the live site; the next publish must not trust it.
  ctx.putTargetFile(live('delta-stable.css'), '/* edited on the live site */\n');
  write('delta-changed.css', '/* version 3 */\n');
  const third = await publish('publish after a live edit');
  if (!third) return cleanup();
  const list = await client.request('GET', '/deployments', { query: '?page=1&perPage=5' });
  const items = list.data?.items || [];
  const at = items.findIndex((j) => j.id === third.id);
  const firstTry = at >= 0 ? items[at + 1] : undefined;
  check('changed files: the first try stopped before changing anything, and said why', !!firstTry && firstTry.status === 'failed' && firstTry.errorCode === 'shipcove_delta_stale' && firstTry.untouched === true && firstTry.id !== second.id, firstTry ? `${firstTry.status} ${firstTry.errorCode} ${String(firstTry.error).slice(0, 160)}` : 'no first try in the history');
  const full = await sentAndReused(third.id);
  check('changed files: then every file was sent', full.sent === null && full.reused === 0, full.line);
  check('changed files: the live edit was replaced by the Studio file', ctx.targetFileSha(live('delta-stable.css')) === sha('/* never changes on this computer */\n') && ctx.targetFileSha(live('delta-changed.css')) === sha('/* version 3 */\n'));
  const home2 = httpsGet(`${targetUrl}/`, caFile);
  check('changed files: the site serves after sending everything', home2.status === 200, `HTTP ${home2.status}`);

  // 4. Rolling back that publish puts back exactly what was live, the live edit included.
  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: third });
    check('changed files: rollback puts back what was live before', rb.ok === true && ctx.targetFileSha(live('delta-stable.css')) === sha('/* edited on the live site */\n') && ctx.targetFileSha(live('delta-changed.css')) === sha('/* version 2 */\n') && ctx.targetFileSha(live('delta-new.css')) === sha('/* new */\n'), rb.summary || '');
  } catch (err) {
    check('changed files: rollback puts back what was live before', false, String(err.message || err));
  }
  cleanup();
}

// "What to publish": files only leaves the live database exactly as it is,
// and its rollback puts back only the files; database only leaves the live
// files as they are.
async function scopeScenario(ctx, check) {
  const { engine, credentials, source, sourceUrl, targetUrl, caFile } = ctx;
  const client = new ShipcoveClient({ ...credentials, caFile });
  const start = ctx.snapshot('target-before-files-only');
  ctx.addComment('Production-only post', 'Live visitor', 'marker-files-only-comment');
  const startComments = ctx.listComments();
  let res;
  try {
    res = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, scope: 'files' });
    check('files only: deploy reports success', res.ok === true, res.summary || '');
  } catch (err) {
    check('files only: deploy reports success', false, String(err.message || err));
    return;
  }
  const job = await client.request('GET', `/deployments/${res.id}`);
  check('files only: the server records it as a files-only publish with no database backup', job.data?.scope === 'files' && job.data?.backup?.database === false && !(job.data?.logs || []).some((l) => /Imported \d+ statements|Backing up \d+ production tables/.test(l.message)), `scope ${job.data?.scope}, backup.database ${job.data?.backup?.database}`);
  const after = ctx.snapshot('target-after-files-only');
  check('files only: theme and plugin files come from Studio', after.files.child_theme_functions_sha256 === source.files.child_theme_functions_sha256 && after.files.fixture_plugin_present === true);
  check('files only: the live database is untouched (posts, options, users, comments)', sameJson(postSet(after), postSet(start)) && after.options.blogname === start.options.blogname && after.options.blogdescription === start.options.blogdescription && sameJson(after.users.map(userKey).sort(), start.users.map(userKey).sort()) && sameJson(ctx.listComments().map(commentKey), startComments.map(commentKey)));
  check('files only: production admin password still works', ctx.checkLogin('admin', 'production-admin-password'));
  const home = httpsGet(`${targetUrl}/`, caFile);
  check('files only: the site serves', home.status === 200, `HTTP ${home.status}`);
  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: res });
    const rolled = ctx.snapshot('target-after-files-only-rollback');
    check('files only: rollback puts back the files and leaves the database as it is', rb.ok === true && sameJson(rolled.files.themes, start.files.themes) && rolled.files.fixture_plugin_present === start.files.fixture_plugin_present && sameJson(postSet(rolled), postSet(start)) && sameJson(ctx.listComments().map(commentKey), startComments.map(commentKey)), rb.summary || '');
    const rbJob = await client.request('GET', `/deployments/${rb.id || rb.job?.id}`);
    if (rbJob.status === 200) check('files only: the rollback is files-only too', rbJob.data?.scope === 'files', `scope ${rbJob.data?.scope}`);
  } catch (err) {
    check('files only: rollback puts back the files and leaves the database as it is', false, String(err.message || err));
  }

  // Database only.
  const dbStart = ctx.snapshot('target-before-database-only');
  let dbRes;
  try {
    dbRes = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, preserveUsers: true, scope: 'database' });
    check('database only: deploy reports success', dbRes.ok === true, dbRes.summary || '');
  } catch (err) {
    check('database only: deploy reports success', false, String(err.message || err));
    return;
  }
  const dbAfter = ctx.snapshot('target-after-database-only');
  check('database only: posts and pages come from Studio', sameJson(postSet(dbAfter), postSet(source)) && dbAfter.options.blogname === source.options.blogname);
  check('database only: the live files stay as they are', sameJson(dbAfter.files.themes, dbStart.files.themes) && sameJson(dbAfter.files.plugins, dbStart.files.plugins) && dbAfter.files.child_theme_functions_sha256 === dbStart.files.child_theme_functions_sha256);
  check('database only: no Studio URL left in the database', dbAfter.needles['localhost:8881'].rows === 0);
  const dbHome = httpsGet(`${targetUrl}/`, caFile);
  check('database only: the site serves', dbHome.status === 200, `HTTP ${dbHome.status}`);
  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: dbRes });
    const rolled = ctx.snapshot('target-after-database-only-rollback');
    check('database only: rollback restores the database', rb.ok === true && sameJson(postSet(rolled), postSet(dbStart)) && rolled.options.blogname === dbStart.options.blogname && sameJson(rolled.files.themes, dbStart.files.themes), rb.summary || '');
  } catch (err) {
    check('database only: rollback restores the database', false, String(err.message || err));
  }
}

// The site's "Don't publish" list: a file it names stays on this computer,
// and a whole folder it names (uploads) is left out of the package, so the
// live site keeps its own copy untouched.
async function dontPublishScenario(ctx, check) {
  const { engine, credentials, source, sourceUrl, targetUrl, caFile } = ctx;
  const theme = source.options.stylesheet;
  const psd = path.join(ctx.sitePath, 'wp-content', 'themes', theme, 'design-draft.psd');
  fs.writeFileSync(psd, 'not for the live site');
  ctx.putTargetFile('uploads/live-only/marker.txt', 'uploaded on the live site');
  const markerSha = ctx.targetFileSha('uploads/live-only/marker.txt');
  const start = ctx.snapshot('target-before-dont-publish');
  let res;
  try {
    res = await engine.deploy({
      sitePath: ctx.sitePath,
      sourceUrl,
      targetUrl,
      credentials,
      preserveUsers: true,
      exclude: { rules: ['*.psd', 'uploads/'], patterns: ['*.psd', '/wp-content/uploads/'], keptFolders: ['uploads'] },
    });
    check("don't publish: deploy reports success", res.ok === true, res.summary || '');
  } catch (err) {
    check("don't publish: deploy reports success", false, String(err.message || err));
    fs.rmSync(psd, { force: true });
    return;
  }
  const after = ctx.snapshot('target-after-dont-publish');
  check("don't publish: a file on the list is not on the live site", ctx.targetFileSha(`themes/${theme}/design-draft.psd`) === null);
  check("don't publish: the rest of the theme arrived", after.files.child_theme_functions_sha256 === source.files.child_theme_functions_sha256 && after.options.stylesheet === theme);
  check("don't publish: a folder on the list is left as it is on the live site", ctx.targetFileSha('uploads/live-only/marker.txt') === markerSha && !!markerSha);
  const studioOnly = source.media.find((m) => !start.media.some((s) => s.file === m.file));
  check("don't publish: nothing from the Studio site's uploads was sent", !studioOnly || ctx.targetFileSha(`uploads/${studioOnly.file}`) === null, studioOnly ? studioOnly.file : 'no Studio-only media file to look for');
  check("don't publish: posts and pages match Studio", sameJson(postSet(after), postSet(source)));
  const page = httpsGet(`${targetUrl}/about-studio-source/`, caFile);
  check("don't publish: published site serves", page.status === 200 && page.body.includes('marker-from-studio'), `HTTP ${page.status}`);
  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: res });
    const rolled = ctx.snapshot('target-after-dont-publish-rollback');
    check("don't publish: rollback restores the live site, its own uploads included", rb.ok === true && sameJson(postSet(rolled), postSet(start)) && ctx.targetFileSha('uploads/live-only/marker.txt') === markerSha && sameJson(rolled.files.themes, start.files.themes), rb.summary || '');
  } catch (err) {
    check("don't publish: rollback restores the live site, its own uploads included", false, String(err.message || err));
  } finally {
    fs.rmSync(psd, { force: true });
  }
}

function uploadDetail(res) {
  const step = res.finalize ? 'finalize' : res.chunk ? 'chunk' : 'init';
  const r = res[step];
  return `${step} HTTP ${r?.status} ${r?.data?.code || ''} ${r?.data?.message || ''}`.trim();
}

async function unfinishedJobScenario(ctx, check, untested, start) {
  const { engine, credentials, sourceUrl, targetUrl, caFile } = ctx;
  // A fresh client: the rollback put production back on plain permalinks, so the REST route has to be found again.
  const client = new ShipcoveClient({ ...credentials, caFile });
  if (!engine.buildPackage || !engine.resume || !engine.cancel) {
    untested('unfinished publish can be resumed or cancelled', 'the engine adapter cannot build a package or resume and cancel jobs');
    return;
  }
  let pkg;
  try {
    pkg = await engine.buildPackage({ sitePath: ctx.sitePath, sourceUrl, out: path.join(ctx.work, 'unfinished') });
  } catch (err) {
    check('unfinished publish: package built', false, String(err.message || err));
    return;
  }
  // Uploaded and finalized, then left alone, like an app that quit before applying.
  const leftCancel = await client.upload(pkg.file, pkg.manifest, { options: { preserveUsers: true } });
  check('unfinished publish: upload left waiting on the server', leftCancel.finalize?.status === 200, uploadDetail(leftCancel));
  if (!leftCancel.id) return;
  const busy = await client.request('POST', '/deployments', { json: { manifest: pkg.manifest, totalSize: pkg.bytes, sha256: pkg.sha256 } });
  check('unfinished publish: a new publish is turned down while it waits', busy.status === 409 && busy.data?.code === 'shipcove_busy', `HTTP ${busy.status} ${busy.data?.code || ''}`);
  try {
    const res = await engine.cancel({ credentials, deploymentId: leftCancel.id });
    const status = await client.request('GET', '/status');
    check('unfinished publish: Cancel job cancels it and frees the site', res.ok === true && status.data?.activeJob == null, `${res.summary}; active job ${JSON.stringify(status.data?.activeJob ?? null)}`);
  } catch (err) {
    check('unfinished publish: Cancel job cancels it and frees the site', false, String(err.message || err));
  }
  const afterCancel = ctx.snapshot('target-after-unfinished-cancel');
  check('unfinished publish: cancelling leaves the live site as it was', sameJson(postSet(afterCancel), postSet(start)) && afterCancel.options.blogdescription === start.options.blogdescription);

  // The same again, this time finished with Resume.
  const leftResume = await client.upload(pkg.file, pkg.manifest, { options: { preserveUsers: true } });
  if (!leftResume.id || leftResume.finalize?.status !== 200) {
    check('unfinished publish: second upload left waiting', false, uploadDetail(leftResume));
    return;
  }
  let resumed;
  try {
    resumed = await engine.resume({ credentials, deploymentId: leftResume.id });
    check('unfinished publish: Resume finishes it', resumed.ok === true && resumed.id === leftResume.id, resumed.summary || '');
  } catch (err) {
    check('unfinished publish: Resume finishes it', false, String(err.message || err));
    return;
  }
  const finished = ctx.snapshot('target-after-unfinished-resume');
  check('unfinished publish: the resumed publish is live', sameJson(postSet(finished), postSet(ctx.source)) && finished.options.home === targetUrl, `${finished.posts.length} posts`);
  const home = httpsGet(`${targetUrl}/`, caFile);
  check('unfinished publish: site serves after Resume', home.status === 200, `HTTP ${home.status}`);
  // Put the site back for the scenarios that follow.
  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: { id: leftResume.id } });
    const back = ctx.snapshot('target-after-unfinished-rollback');
    check('unfinished publish: the resumed publish rolls back like any other', rb.ok === true && sameJson(postSet(back), postSet(start)), rb.summary || '');
  } catch (err) {
    check('unfinished publish: the resumed publish rolls back like any other', false, String(err.message || err));
  }
}

const userKey = (u) => `${u.id}|${u.login}|${u.email}|${[...u.roles].sort().join(',')}|${u.pass_sha}`;

async function keepUsersScenario(ctx, check) {
  const { engine, credentials, source, sourceUrl, targetUrl, caFile } = ctx;
  const start = ctx.snapshot('target-before-keep-users');
  let res;
  try {
    res = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, preserveUsers: true });
    check('keep users: deploy reports success', res.ok === true, res.summary || '');
  } catch (err) {
    check('keep users: deploy reports success', false, String(err.message || err));
    return;
  }
  const after = ctx.snapshot('target-after-keep-users');
  check('keep users: posts and pages match Studio', sameJson(postSet(after), postSet(source)), `target: ${after.posts.length}, source: ${source.posts.length}`);
  check('keep users: production accounts, emails, roles and passwords unchanged', sameJson(after.users.map(userKey).sort(), start.users.map(userKey).sort()), after.users.map((u) => u.login).join(', '));
  check('keep users: Studio-only account not added', !after.users.some((u) => u.login === 'studio-editor'));
  check('keep users: production admin password still works', ctx.checkLogin('admin', 'production-admin-password'));
  check('keep users: Studio admin password does not work on production', !ctx.checkLogin('admin', 'e2e-admin-password'));
  check('keep users: production editor can still sign in', ctx.checkLogin('prod-editor', 'prod-editor-password'));
  check('keep users: every post author exists on production', after.orphan_authors === 0, `${after.orphan_authors} posts without an author`);
  check('keep users: site URL is production', after.options.home === targetUrl && after.options.siteurl === targetUrl, after.options.home);
  const home = httpsGet(`${targetUrl}/`, caFile);
  const page = httpsGet(`${targetUrl}/about-studio-source/`, caFile);
  check('keep users: site serves over HTTPS', home.status === 200 && page.status === 200 && page.body.includes('marker-from-studio'), `home HTTP ${home.status}, page HTTP ${page.status}`);

  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: res });
    check('keep users: rollback reports success', rb.ok === true, rb.summary || '');
  } catch (err) {
    check('keep users: rollback reports success', false, String(err.message || err));
    return;
  }
  const rolled = ctx.snapshot('target-after-keep-users-rollback');
  check('keep users: rollback restores production content and accounts', sameJson(postSet(rolled), postSet(start)) && sameJson(rolled.users.map(userKey).sort(), start.users.map(userKey).sort()));
}

const commentKey = (c) => `${c.id}|${c.author}|${c.content}`;

// "Also keep from the live site: Comments". Comments left on production stay
// as they are, the Studio site's comments are not published, and a comment
// whose post is not in the published site is kept with a warning.
async function keepCommentsScenario(ctx, check) {
  const { engine, credentials, sourceUrl, targetUrl, caFile } = ctx;
  ctx.addComment('Production-only post', 'Live visitor', 'marker-live-comment');
  const start = ctx.listComments();
  const startPosts = postSet(ctx.snapshot('target-before-keep-comments'));
  let res;
  try {
    res = await engine.deploy({ sitePath: ctx.sitePath, sourceUrl, targetUrl, credentials, preserveUsers: true, keepData: ['comments'] });
    check('keep comments: deploy reports success', res.ok === true, res.summary || '');
  } catch (err) {
    check('keep comments: deploy reports success', false, String(err.message || err));
    return;
  }
  const after = ctx.listComments();
  check('keep comments: production comments unchanged', sameJson(after.map(commentKey), start.map(commentKey)), after.map((c) => c.author).join(', '));
  const live = after.find((c) => c.content === 'marker-live-comment');
  check('keep comments: live visitor comment kept', !!live);
  if (live && live.post_title === null) {
    // Its post was production-only, so the published site has no post with
    // that ID. The engine reports the receiver's warning (the app shows it in
    // its log, which this check does not read).
    if (Array.isArray(res.warnings)) {
      check('keep comments: warns about comments whose post is not published', res.warnings.some((w) => /Kept from the live site: \d+ comment/.test(w)), res.warnings.join(' | '));
    }
  } else if (live) {
    // A different Studio post took that ID: the comment shows with it, its
    // comment count includes the comment, and the publish warns about it.
    check('keep comments: post comment count recounted', live.post_count >= 1, `${live.post_title}: ${live.post_count}`);
    if (Array.isArray(res.warnings)) {
      check('keep comments: warns about comments that now show with a different post', res.warnings.some((w) => /Kept from the live site: \d+ comment\(s\) on live posts/.test(w)), res.warnings.join(' | '));
    }
  }
  const page = httpsGet(`${targetUrl}/about-studio-source/`, caFile);
  check('keep comments: published site serves', page.status === 200 && page.body.includes('marker-from-studio'), `HTTP ${page.status}`);

  try {
    const rb = await engine.rollback({ targetUrl, credentials, deployment: res });
    check('keep comments: rollback reports success', rb.ok === true, rb.summary || '');
  } catch (err) {
    check('keep comments: rollback reports success', false, String(err.message || err));
    return;
  }
  check('keep comments: rollback restores production posts and comments', sameJson(postSet(ctx.snapshot('target-after-keep-comments-rollback')), startPosts) && sameJson(ctx.listComments().map(commentKey), start.map(commentKey)));
}
