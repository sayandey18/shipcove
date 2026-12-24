import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isAllowedPath, pullSite, restorePull } from '../src/pull/pull';
import { listTar } from '../src/pull/tar';
import { makeStudioSite } from './helpers/site';
import { json, startTestServer, TEST_KEY, TEST_SECRET, type TestServer } from './helpers/test-server';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** A ustar archive like the receiver's, with pax headers for long names. */
function tar(entries: [string, Buffer | string][]): Buffer {
  const blocks: Buffer[] = [];
  const header = (name: string, size: number, type: string) => {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0, 'utf8');
    h.write('0000644\0', 100);
    h.write('0000000\0', 108);
    h.write('0000000\0', 116);
    h.write(size.toString(8).padStart(11, '0') + '\0', 124);
    h.write('00000000000\0', 136);
    h.write('        ', 148);
    h.write(type, 156);
    h.write('ustar\0' + '00', 257, 'binary');
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    return h;
  };
  const pad = (n: number) => Buffer.alloc((512 - (n % 512)) % 512);
  for (const [name, content] of entries) {
    const body = Buffer.from(content);
    if (Buffer.byteLength(name) > 100) {
      const rec = ` path=${name}\n`;
      let len = Buffer.byteLength(rec) + 1;
      while (String(len).length + Buffer.byteLength(rec) !== len) len++;
      const pax = Buffer.from(`${len}${rec}`);
      blocks.push(header('PaxHeader/x', pax.length, 'x'), pax, pad(pax.length));
    }
    blocks.push(header(name, body.length, '0'), body, pad(body.length));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

const LIVE_URL = 'https://live.example';
const LOCAL_URL = 'http://localhost:8881';

function exportArchive(over: { files?: [string, string][]; tamper?: boolean } = {}) {
  const files: [string, string][] = over.files ?? [
    ['wp-content/themes/livetheme/style.css', '/* Theme Name: Live */\n'],
    ['wp-content/plugins/akismet/akismet.php', '<?php\n'],
    ['wp-content/mu-plugins/live-mu.php', '<?php\n'],
    [`wp-content/uploads/2026/${'long-folder-name/'.repeat(8)}photo.jpg`, 'jpeg'],
  ];
  const sql = "DROP TABLE IF EXISTS `wp_options`;\nCREATE TABLE `wp_options` (option_id int);\n";
  const all: [string, string][] = [['database.sql', sql], ...files];
  const checksums = all.map(([n, c]) => `${sha(c)}  ${n}\n`).join('');
  const manifest = {
    schemaVersion: 1,
    kind: 'export',
    sourceUrl: LIVE_URL,
    targetUrl: LOCAL_URL,
    tablePrefix: 'wp_',
    dirs: ['themes', 'plugins', 'mu-plugins', 'uploads'],
    files: { count: files.length, bytes: files.reduce((s, [, c]) => s + c.length, 0) },
    db: { file: 'database.sql', tables: 1, bytes: sql.length },
    checksums: 'checksums.sha256',
    checksumsSha256: sha(checksums),
  };
  const entries: [string, string][] = [...all, ['checksums.sha256', checksums], ['manifest.json', JSON.stringify(manifest)]];
  if (over.tamper) entries[1] = [entries[1]![0], 'changed after the checksum'];
  return { data: tar(entries), checksumsSha256: sha(checksums), files: files.length };
}

describe('reading the export archive', () => {
  it('reads long names from pax headers and refuses other entry types', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-tar-'));
    const long = `wp-content/uploads/${'x/'.repeat(80)}a.txt`;
    await writeFile(path.join(dir, 'a.tar'), tar([['short.txt', 'one'], [long, 'two']]));
    const names: string[] = [];
    await listTar(path.join(dir, 'a.tar'), (e) => {
      names.push(e.name);
    });
    expect(names).toEqual(['short.txt', long]);
    const link = tar([['a', 'x']]);
    link[156] = '2'.charCodeAt(0);
    await writeFile(path.join(dir, 'b.tar'), link);
    await expect(listTar(path.join(dir, 'b.tar'), () => undefined)).rejects.toMatchObject({ code: 'PULL_FAILED' });
    await rm(dir, { recursive: true, force: true });
  });

  it('only lets a pull write the database and the folders a publish deploys', () => {
    expect(isAllowedPath('database.sql')).toBe(true);
    expect(isAllowedPath('wp-content/uploads/2026/a.jpg')).toBe(true);
    expect(isAllowedPath('wp-config.php')).toBe(false);
    expect(isAllowedPath('wp-content/db.php')).toBe(false);
    expect(isAllowedPath('wp-content/database/.ht.sqlite')).toBe(false);
    expect(isAllowedPath('wp-content/themes/../../x.php')).toBe(false);
    expect(isAllowedPath('/etc/passwd')).toBe(false);
    expect(isAllowedPath('wp-content/uploads/a:b.jpg')).toBe(false);
  });
});

describe('pulling the live site into a Studio site', () => {
  let server: TestServer;
  let work: string;
  let site: string;
  let cliDir: string;
  let calls: string[];
  let deleted: string[];
  let current: ReturnType<typeof exportArchive>;
  let damageChunk = false;

  beforeAll(async () => {
    server = await startTestServer();
    work = await mkdtemp(path.join(os.tmpdir(), 'shipcove-pull-test-'));
    // A stand-in for Studio's CLI: records its arguments, and fails when asked to.
    cliDir = path.join(work, 'studio');
    await mkdir(path.join(cliDir, 'cli'), { recursive: true });
    await writeFile(
      path.join(cliDir, 'cli', 'main.mjs'),
      `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(path.join(work, 'cli-calls.txt'))}, JSON.stringify(process.argv.slice(2)) + '\\n');\nif (process.env.SHIPCOVE_TEST_IMPORT_MISSING) { console.error('Error: Unknown argument: import'); process.exit(1); }\nif (process.env.SHIPCOVE_TEST_IMPORT_FAILS) { console.error('Error: the import broke'); process.exit(1); }\nif (process.env.SHIPCOVE_TEST_IMPORT_HOLD) { fs.writeFileSync(${JSON.stringify(path.join(work, 'import-ready.txt'))}, '1'); while (!fs.existsSync(${JSON.stringify(path.join(work, 'import-release.txt'))})) { await new Promise((r) => setTimeout(r, 25)); } }\n`,
    );
  });
  afterAll(async () => {
    await server.close();
    await rm(work, { recursive: true, force: true });
  });
  beforeEach(async () => {
    site = await makeStudioSite();
    calls = [];
    deleted = [];
    damageChunk = false;
    current = exportArchive();
    await rm(path.join(work, 'cli-calls.txt'), { force: true });
    await rm(path.join(work, 'import-ready.txt'), { force: true });
    await rm(path.join(work, 'import-release.txt'), { force: true });
    delete process.env.SHIPCOVE_TEST_IMPORT_FAILS;
    delete process.env.SHIPCOVE_TEST_IMPORT_MISSING;
    delete process.env.SHIPCOVE_TEST_IMPORT_HOLD;
    receiver(['chunked-upload', 'rollback', 'files-only', 'delta-upload', 'export']);
  });
  afterEach(async () => {
    // Never leave a held mock import running if a test failed mid-way.
    await writeFile(path.join(work, 'import-release.txt'), '1').catch(() => undefined);
  });

  function receiver(capabilities: string[]) {
    let runs = 0;
    server.setHandler((req, res) => {
      const route = req.route ?? '';
      calls.push(`${req.method} ${route}`);
      if (route === '/shipcove/v1/status')
        return json(res, 200, {
          plugin: 'shipcove-receiver',
          pluginVersion: capabilities.includes('export') ? '1.3.0' : '1.2.0',
          protocol: 1,
          siteUrl: LIVE_URL,
          https: true,
          limits: { chunkSize: 1 << 20, maxPackageBytes: 1 << 30, maxUncompressedBytes: 1 << 30, maxEntries: 100000, maxSqlStatementBytes: 1 << 24, stepSeconds: 20 },
          diskFreeBytes: null,
          activeJob: null,
          capabilities,
        });
      if (route === '/shipcove/v1/exports' && req.method === 'POST') {
        const body = JSON.parse(req.body.toString()) as Record<string, unknown>;
        expect(body).toEqual({ targetUrl: LOCAL_URL, tablePrefix: 'wp_', uploads: true });
        return json(res, 201, { id: 'exp1', kind: 'export', status: 'exporting', step: '', progress: 0, done: false });
      }
      if (route.endsWith('/run')) {
        runs += 1;
        if (runs < 2) return json(res, 200, { id: 'exp1', kind: 'export', status: 'exporting', step: 'pack', progress: 0.5, done: false, lastLogId: 0 });
        return json(res, 200, {
          id: 'exp1', kind: 'export', status: 'exported', step: 'finish', progress: 1, done: true,
          archive: { bytes: current.data.length, checksumsSha256: current.checksumsSha256, files: current.files, filesBytes: 0, tables: 1, dbBytes: 0, dirs: [] },
        });
      }
      if (route.endsWith('/download')) {
        const url = new URL(req.url ?? '', 'http://x');
        const offset = Number(url.searchParams.get('offset'));
        const length = Number(url.searchParams.get('length'));
        const part = current.data.subarray(offset, offset + Math.min(length, 7000));
        return json(res, 200, { offset, length: part.length, total: current.data.length, sha256: damageChunk ? sha('x') : sha(part), data: part.toString('base64') });
      }
      if (route === '/shipcove/v1/exports/exp1' && req.method === 'DELETE') {
        deleted.push('exp1');
        return json(res, 200, { id: 'exp1', kind: 'export', status: 'completed', done: true });
      }
      if (route.startsWith('/shipcove/v1/exports/exp1')) return json(res, 200, { id: 'exp1', kind: 'export', status: 'exporting', logs: [] });
      return json(res, 404, { code: 'rest_no_route' });
    });
  }

  const pull = (over: Record<string, unknown> = {}) =>
    pullSite({
      connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET },
      client: { allowInsecure: true, retryBaseMs: 10 },
      site: { path: site, localUrl: LOCAL_URL, name: 'My Site' },
      backupRoot: path.join(work, 'backups'),
      workDir: work,
      cli: { override: path.join(cliDir, 'cli', 'main.mjs') },
      ...over,
    });

  it('swaps in the live folders, keeps Studio\'s own must-use files and a copy of the site, and imports the database with Studio', async () => {
    const result = await pull();
    const content = path.join(site, 'wp-content');
    expect(await readFile(path.join(content, 'themes/livetheme/style.css'), 'utf8')).toBe('/* Theme Name: Live */\n');
    expect(existsSync(path.join(content, 'themes/mytheme'))).toBe(false);
    expect(existsSync(path.join(content, 'plugins/akismet/akismet.php'))).toBe(true);
    expect(existsSync(path.join(content, 'mu-plugins/live-mu.php'))).toBe(true);
    // Studio's loader and its SQLite integration are kept; the site's own must-use file came from the live site.
    expect(existsSync(path.join(content, 'mu-plugins/99-studio-loader.php'))).toBe(true);
    expect(existsSync(path.join(content, 'mu-plugins/sqlite-database-integration/load.php'))).toBe(true);
    expect(existsSync(path.join(content, 'mu-plugins/my-mu.php'))).toBe(false);
    // The drop-in and the database folder are never touched by the swap.
    expect(existsSync(path.join(content, 'db.php'))).toBe(true);
    const cliCalls = (await readFile(path.join(work, 'cli-calls.txt'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as string[]);
    expect(cliCalls).toHaveLength(1);
    expect(cliCalls[0]).toHaveLength(4);
    expect(cliCalls[0]![0]).toBe('import');
    expect(cliCalls[0]![1]).toMatch(/shipcove-pull-[^/\\]+[/\\]staging[/\\]database\.sql$/);
    expect(cliCalls[0]![2]).toBe('--path');
    expect(cliCalls[0]![3]).toBe(site);
    expect(deleted).toEqual(['exp1']);
    expect(result).toMatchObject({ sourceUrl: LIVE_URL, localUrl: LOCAL_URL, files: 4, tables: 1, dirs: ['themes', 'plugins', 'mu-plugins', 'uploads'] });
    // The copy holds the old folders and the database.
    expect(existsSync(path.join(result.backupDir, 'wp-content/themes/mytheme/style.css'))).toBe(true);
    expect(existsSync(path.join(result.backupDir, 'database/.ht.sqlite'))).toBe(true);

    await restorePull(result.backupDir);
    expect(existsSync(path.join(content, 'themes/mytheme/style.css'))).toBe(true);
    expect(existsSync(path.join(content, 'themes/livetheme'))).toBe(false);
    expect(existsSync(path.join(content, 'mu-plugins/my-mu.php'))).toBe(true);
    expect(existsSync(path.join(result.backupDir, 'wp-content/themes/mytheme/style.css'))).toBe(true);
  });

  it('makes its work folder when it does not exist yet', async () => {
    const result = await pull({ workDir: path.join(work, 'not', 'there', 'yet') });
    expect(result.files).toBe(4);
    expect(existsSync(path.join(work, 'not', 'there', 'yet'))).toBe(true);
  });

  it('puts the Studio site back as it was when the import fails', async () => {
    process.env.SHIPCOVE_TEST_IMPORT_FAILS = '1';
    const before = await snapshot(site);
    await expect(pull()).rejects.toMatchObject({ code: 'IMPORT_FAILED', message: expect.stringContaining('the import broke') });
    expect(await snapshot(site)).toEqual(before);
  });

  it('reports when Studio is too old to import, and puts the site back', async () => {
    process.env.SHIPCOVE_TEST_IMPORT_MISSING = '1';
    const before = await snapshot(site);
    await expect(pull()).rejects.toMatchObject({ code: 'IMPORT_UNSUPPORTED', message: expect.stringContaining('import') });
    expect(await snapshot(site)).toEqual(before);
  });

  it('keeps the swap in place and restores only after the import exits, when stopped', async () => {
    process.env.SHIPCOVE_TEST_IMPORT_HOLD = '1';
    const controller = new AbortController();
    const before = await snapshot(site);
    let settled = false;
    const promise = pull({ signal: controller.signal });
    void promise.then(
      () => (settled = true),
      () => (settled = true),
    );
    await waitFor(() => existsSync(path.join(work, 'import-ready.txt')), 5000);
    controller.abort();
    // The import is still holding; give the abort a moment to be handled.
    await sleep(80);
    expect(settled).toBe(false);
    expect(await snapshot(site)).not.toEqual(before); // still swapped, not restored
    await writeFile(path.join(work, 'import-release.txt'), '1');
    await expect(promise).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(await snapshot(site)).toEqual(before); // restored after the import exited
  });

  it('changes nothing when a downloaded piece is damaged, and deletes the export on the server', async () => {
    damageChunk = true;
    const before = await snapshot(site);
    await expect(pull()).rejects.toMatchObject({ code: 'PULL_FAILED', message: expect.stringContaining('damaged') });
    expect(await snapshot(site)).toEqual(before);
    expect(deleted).toEqual(['exp1']);
  });

  it('changes nothing when a file does not match its checksum, or the export holds a path a pull never writes', async () => {
    const before = await snapshot(site);
    current = exportArchive({ tamper: true });
    await expect(pull()).rejects.toMatchObject({ code: 'PULL_FAILED' });
    current = exportArchive({ files: [['wp-config.php', '<?php // live secrets']] });
    await expect(pull()).rejects.toMatchObject({ code: 'PULL_FAILED', message: expect.stringContaining('wp-config.php') });
    expect(await snapshot(site)).toEqual(before);
    expect(existsSync(path.join(site, 'wp-config.php'))).toBe(true);
  });

  it('asks for Receiver 1.3.0 before anything happens', async () => {
    receiver(['chunked-upload', 'rollback']);
    await expect(pull()).rejects.toMatchObject({ code: 'PROTOCOL_MISMATCH', message: expect.stringContaining('1.3.0') });
    expect(calls.some((c) => c.includes('/exports'))).toBe(false);
  });
});

/** Every file under the site, with its SHA-256. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else out[path.relative(root, p)] = sha(await readFile(p));
    }
  };
  await walk(root);
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(cond: () => boolean, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting');
    await sleep(20);
  }
}
