import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canSendChangedOnly, deploy, mergeLiveTree } from '../src/deploy/orchestrator';
import { liveTreeFromJson, liveTreeToJson } from '../src/deploy/live-tree';
import { buildPackage } from '../src/package/builder';
import { verifyPackage } from '../src/package/verify';
import { listZip } from '../src/package/zip';
import type { EngineEvent } from '../src/events';
import { makeStudioSite, readAll } from './helpers/site';
import { json, startTestServer, TEST_KEY, TEST_SECRET, type TestServer } from './helpers/test-server';

const SHA = (c: string) => c.repeat(64);

describe('sending only changed files: the package', () => {
  let site: string;
  beforeAll(async () => {
    site = await makeStudioSite();
  });
  afterAll(async () => {
    await rm(site, { recursive: true, force: true });
  });
  const build = (reuseFrom?: Map<string, string>) =>
    buildPackage({ site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' }, dbStrategy: 'converter', scope: 'files', ...(reuseFrom ? { reuseFrom } : {}) });

  it('leaves unchanged files out of the zip, lists them in reuse.sha256, and sends changed and new ones', async () => {
    const first = await build();
    expect(first.reused).toEqual({ files: 0, bytes: 0 });
    expect(first.manifest.files.reuse).toBeUndefined();
    expect([...first.tree.keys()]).toContain('wp-content/themes/mytheme/style.css');
    await first.cleanup();

    await writeFile(path.join(site, 'wp-content/themes/mytheme/style.css'), '/* Theme Name: My Theme */\n/* changed */\n');
    await writeFile(path.join(site, 'wp-content/themes/mytheme/new.css'), 'body{}\n');
    const second = await build(first.tree);
    try {
      const names = (await listZip(second.file)).map((e) => e.name);
      expect(names).toContain('wp-content/themes/mytheme/style.css');
      expect(names).toContain('wp-content/themes/mytheme/new.css');
      expect(names).toContain('reuse.sha256');
      expect(names).not.toContain('wp-content/uploads/2026/12/photo.jpg');
      expect(names).not.toContain('wp-content/themes/mytheme/functions.php');

      const verified = await verifyPackage(second.file, { deep: true });
      expect([...verified.reuse.keys()].sort()).toEqual(
        [...first.tree.keys()].filter((p) => p !== 'wp-content/themes/mytheme/style.css').sort(),
      );
      expect(second.manifest.files).toMatchObject({ reuse: 'reuse.sha256', reuseCount: verified.reuse.size, count: 2 });
      expect(second.manifest.files.reuseBytes).toBe(second.reused.bytes);
      expect(second.reused.files).toBe(verified.reuse.size);
      // The tree is everything the publish puts live: sent and reused, with the new hashes.
      expect(second.tree.size).toBe(first.tree.size + 1);
      expect(second.tree.get('wp-content/themes/mytheme/style.css')).not.toBe(first.tree.get('wp-content/themes/mytheme/style.css'));
      const listed = (await readAll(second.file, ['reuse.sha256'])).get('reuse.sha256')!.toString();
      expect(listed).toMatch(/^[0-9a-f]{64} {2}wp-content\//);
    } finally {
      await second.cleanup();
    }
  });

  it('sends a file again when the remembered hash differs, and sends everything when nothing matches', async () => {
    const first = await build();
    await first.cleanup();
    const tree = new Map(first.tree);
    tree.set('wp-content/uploads/2026/12/photo.jpg', SHA('0'));
    const second = await build(tree);
    try {
      expect((await listZip(second.file)).map((e) => e.name)).toContain('wp-content/uploads/2026/12/photo.jpg');
      expect(second.reused.files).toBe(first.tree.size - 1);
    } finally {
      await second.cleanup();
    }
    const third = await build(new Map([['wp-content/elsewhere.txt', SHA('1')]]));
    try {
      expect(third.reused.files).toBe(0);
      expect((await listZip(third.file)).map((e) => e.name)).not.toContain('reuse.sha256');
    } finally {
      await third.cleanup();
    }
  });
});

describe('what the live site has', () => {
  it('replaces the folders a publish sent and keeps the rest', () => {
    const before = new Map([
      ['wp-content/themes/a/x.css', SHA('a')],
      ['wp-content/themes/old/y.css', SHA('b')],
      ['wp-content/uploads/p.jpg', SHA('c')],
      ['wp-content/index.php', SHA('d')],
    ]);
    const published = new Map([
      ['wp-content/themes/a/x.css', SHA('e')],
      ['wp-content/index.php', SHA('f')],
    ]);
    const after = mergeLiveTree(before, published, 'files');
    // themes/ was replaced whole, so the old theme is gone; uploads/ was not sent, so it stays.
    expect(Object.fromEntries(after)).toEqual({
      'wp-content/themes/a/x.css': SHA('e'),
      'wp-content/index.php': SHA('f'),
      'wp-content/uploads/p.jpg': SHA('c'),
    });
    expect(mergeLiveTree(before, new Map(), 'database')).toEqual(before);
    expect(mergeLiveTree(undefined, published, 'full')).toEqual(published);
  });

  it('only sends changed files to a plugin that can take them, with a remembered tree, and never for the database only', () => {
    const tree = new Map([['wp-content/index.php', SHA('a')]]);
    expect(canSendChangedOnly({ capabilities: ['delta-upload'] }, 'full', tree)).toBe(true);
    expect(canSendChangedOnly({ capabilities: ['delta-upload'] }, 'files', tree)).toBe(true);
    expect(canSendChangedOnly({ capabilities: ['delta-upload'] }, 'database', tree)).toBe(false);
    expect(canSendChangedOnly({ capabilities: ['files-only'] }, 'full', tree)).toBe(false);
    expect(canSendChangedOnly({ capabilities: ['delta-upload'] }, 'full', new Map())).toBe(false);
    expect(canSendChangedOnly({ capabilities: ['delta-upload'] }, 'full', undefined)).toBe(false);
  });

  it('saves and reads the tree, and treats a damaged file as empty', () => {
    const tree = new Map([
      ['wp-content/uploads/b.jpg', SHA('b')],
      ['wp-content/themes/a.css', SHA('a')],
    ]);
    const saved = liveTreeToJson(tree);
    expect(Object.keys(saved.files)).toEqual(['wp-content/themes/a.css', 'wp-content/uploads/b.jpg']);
    expect(liveTreeFromJson(JSON.parse(JSON.stringify(saved)))).toEqual(tree);
    expect(liveTreeFromJson(undefined).size).toBe(0);
    expect(liveTreeFromJson({ version: 2, files: saved.files }).size).toBe(0);
    expect(liveTreeFromJson({ version: 1, files: { 'wp-content/../wp-config.php': SHA('a') } }).size).toBe(0);
    expect(liveTreeFromJson({ version: 1, files: { 'wp-config.php': SHA('a') } }).size).toBe(0);
    expect(liveTreeFromJson({ version: 1, files: { 'wp-content/a': 'nothex' } }).size).toBe(0);
  });
});

describe('sending only changed files: the publish', () => {
  let server: TestServer;
  let site: string;
  let out: string;

  beforeAll(async () => {
    server = await startTestServer();
    site = await makeStudioSite();
    out = await mkdtemp(path.join(os.tmpdir(), 'shipcove-delta-'));
  }, 120_000);
  afterAll(async () => {
    await server.close();
    await rm(site, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  });

  /**
   * A receiver that keeps each uploaded package. `staleFirst` makes the first
   * apply fail the way plugin 1.3.0 does when a reused file changed live.
   */
  function fakeReceiver(capabilities: string[], staleFirst = false) {
    const packages: Buffer[] = [];
    let current: Buffer[] = [];
    let jobs = 0;
    server.setHandler((req, res) => {
      const route = req.route ?? '';
      const id = `job${jobs}`;
      if (route === '/shipcove/v1/status')
        return json(res, 200, {
          plugin: 'shipcove-receiver',
          pluginVersion: capabilities.includes('delta-upload') ? '1.3.0' : '1.2.0',
          protocol: 1,
          siteUrl: server.url,
          https: true,
          limits: { chunkSize: 64 * 1024 * 1024, maxPackageBytes: 1 << 30, maxUncompressedBytes: 1 << 30, maxEntries: 100000, maxSqlStatementBytes: 1 << 24, stepSeconds: 20 },
          diskFreeBytes: null,
          activeJob: null,
          capabilities,
        });
      if (route === '/shipcove/v1/deployments' && req.method === 'POST') {
        jobs += 1;
        current = [];
        return json(res, 201, { id: `job${jobs}`, status: 'uploading', chunkSize: 64 * 1024 * 1024, totalChunks: 1 });
      }
      if (route.includes('/chunks/')) {
        current.push(req.body);
        return json(res, 200, { chunk: 0, receivedChunks: 1, totalChunks: 1 });
      }
      if (route.endsWith('/finalize')) {
        packages.push(Buffer.concat(current));
        return json(res, 200, { id, status: 'uploaded' });
      }
      if (route.endsWith('/apply')) {
        if (staleFirst && jobs === 1) {
          return json(res, 200, {
            id, kind: 'deploy', status: 'failed', step: 'extract', progress: 0.2, done: true, untouched: true,
            errorCode: 'shipcove_delta_stale',
            error: 'wp-content/uploads/2026/12/photo.jpg changed on the live site since the last publish from this computer.',
          });
        }
        return json(res, 200, { id, kind: 'deploy', status: 'completed', step: 'cleanup', progress: 1, done: true });
      }
      if (route.startsWith('/shipcove/v1/deployments/job')) {
        const failed = staleFirst && route.endsWith('job1');
        return json(res, 200, { id: route.split('/').pop(), kind: 'deploy', status: failed ? 'failed' : 'completed', untouched: failed, errorCode: failed ? 'shipcove_delta_stale' : null, logs: [] });
      }
      return json(res, 404, { code: 'rest_no_route' });
    });
    return { packages, jobs: () => jobs };
  }
  const connection = () => ({ connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET }, client: { allowInsecure: true, retryBaseMs: 10 } });
  const sourceSite = () => ({ path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' });
  async function names(buf: Buffer, label: string): Promise<string[]> {
    const file = path.join(out, `${label}.zip`);
    await writeFile(file, buf);
    return (await listZip(file)).map((e) => e.name);
  }

  it('sends everything the first time, then only what changed, and returns what the live site has', async () => {
    const receiver = fakeReceiver(['chunked-upload', 'rollback', 'files-only', 'delta-upload']);
    const first = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' } });
    expect(first.reused.files).toBe(0);
    expect(first.liveTree?.size).toBeGreaterThan(3);
    await writeFile(path.join(site, 'wp-content/plugins/hello/hello.php'), '<?php\n/* Plugin Name: Hello 2 */\n');
    const second = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, liveTree: first.liveTree! });
    expect(second.reused.files).toBe(first.liveTree!.size - 1);
    expect(second.sentEverythingAgain).toBe(false);
    const sent = await names(receiver.packages[1]!, 'second');
    expect(sent.filter((n) => n.startsWith('wp-content/'))).toEqual(['wp-content/plugins/hello/hello.php']);
    expect(sent).toContain('database.sql');
    expect(second.liveTree?.get('wp-content/plugins/hello/hello.php')).not.toBe(first.liveTree?.get('wp-content/plugins/hello/hello.php'));
  });

  it('sends every file in a second deployment when the live site changed, and says so', async () => {
    const receiver = fakeReceiver(['chunked-upload', 'rollback', 'files-only', 'delta-upload'], true);
    const base = await buildPackage({ site: sourceSite(), dbStrategy: 'converter', scope: 'files' });
    await base.cleanup();
    const events: EngineEvent[] = [];
    const result = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, scope: 'files', liveTree: base.tree, onEvent: (e) => events.push(e) });
    expect(receiver.jobs()).toBe(2);
    expect(result.deploymentId).toBe('job2');
    expect(result.sentEverythingAgain).toBe(true);
    expect(result.reused.files).toBe(0);
    expect(await names(receiver.packages[0]!, 'stale-first')).toContain('reuse.sha256');
    expect(await names(receiver.packages[1]!, 'stale-second')).not.toContain('reuse.sha256');
    const messages = events.filter((e) => e.type === 'log').map((e) => (e as { message: string }).message);
    expect(messages.some((m) => m.includes('sending every file this time'))).toBe(true);
  });

  it('sends every file to a plugin that cannot take changed files only, and says why', async () => {
    const receiver = fakeReceiver(['chunked-upload', 'rollback', 'files-only']);
    const base = await buildPackage({ site: sourceSite(), dbStrategy: 'converter', scope: 'files' });
    await base.cleanup();
    const events: EngineEvent[] = [];
    const result = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, liveTree: base.tree, onEvent: (e) => events.push(e) });
    expect(result.reused.files).toBe(0);
    expect(await names(receiver.packages[0]!, 'old-plugin')).not.toContain('reuse.sha256');
    expect(events.some((e) => e.type === 'log' && (e as { message: string }).message.includes('needs Shipcove Receiver 1.3.0'))).toBe(true);
  });

  it('keeps the remembered tree as it was after a database-only publish', async () => {
    fakeReceiver(['chunked-upload', 'rollback', 'files-only', 'delta-upload']);
    const tree = new Map([['wp-content/themes/mytheme/style.css', SHA('a')]]);
    const result = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, scope: 'database', liveTree: tree });
    expect(result.liveTree).toEqual(tree);
  });
});
