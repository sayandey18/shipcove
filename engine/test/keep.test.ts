import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPackage, type BuiltPackage } from '../src/package/builder';
import { checkKeepTables, deploy } from '../src/deploy/orchestrator';
import { KEEP_GROUPS, keepGroupsFor, keepTablesFor } from '../src/deploy/keep';
import { json, startTestServer, TEST_KEY, TEST_SECRET, type TestServer } from './helpers/test-server';
import { makeStudioSite } from './helpers/site';

describe('groups of tables to keep from the live site', () => {
  it('offers a group only when the site has its tables', () => {
    expect(keepGroupsFor(['wp_posts', 'wp_comments', 'wp_commentmeta'], 'wp_')).toEqual(['comments']);
    expect(keepGroupsFor(['wp_comments', 'wp_wc_orders', 'wp_gf_entry'], 'wp_')).toEqual(['comments', 'orders', 'forms']);
    expect(keepGroupsFor(['wp_comments', 'wp_frm_items'], 'wp_')).toEqual(['comments', 'forms']);
    // Another site's tables in the same database don't count.
    expect(keepGroupsFor(['other_wc_orders', 'wp_posts'], 'wp_')).toEqual([]);
  });

  it('turns chosen groups into a sorted list of table names', () => {
    expect(keepTablesFor(['comments'])).toEqual(['commentmeta', 'comments']);
    expect(keepTablesFor(['forms', 'nonsense'])).toEqual([...KEEP_GROUPS.find((g) => g.id === 'forms')!.tables].sort());
    expect(keepTablesFor([])).toEqual([]);
    const all = keepTablesFor(['comments', 'orders', 'forms']);
    expect(new Set(all).size).toBe(all.length);
    // Never a table the server refuses to keep.
    for (const core of ['options', 'posts', 'postmeta', 'users', 'usermeta', 'terms']) expect(all).not.toContain(core);
  });

  it('marks only the orders group as needing the live user accounts', () => {
    expect(KEEP_GROUPS.filter((g) => g.needsUsers).map((g) => g.id)).toEqual(['orders']);
  });
});

describe('checking keepTables against the server', () => {
  const status = { capabilities: ['chunked-upload', 'keep-tables'], pluginVersion: '1.2.0' };

  it('asks for a newer plugin when the server lacks the capability', () => {
    expect(() => checkKeepTables(['comments'], false, { capabilities: ['chunked-upload'], pluginVersion: '1.1.1' })).toThrow(
      expect.objectContaining({ code: 'PROTOCOL_MISMATCH', message: expect.stringContaining('1.2.0 or newer; this site has 1.1.1') }),
    );
    // Nothing to keep, nothing to check.
    expect(() => checkKeepTables([], false, { capabilities: [], pluginVersion: '1.0.0' })).not.toThrow();
  });

  it('needs the users kept when orders are kept', () => {
    expect(() => checkKeepTables(keepTablesFor(['orders']), false, status)).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(() => checkKeepTables(keepTablesFor(['orders']), true, status)).not.toThrow();
    expect(() => checkKeepTables(keepTablesFor(['comments', 'forms']), false, status)).not.toThrow();
  });
});

describe('deploying with keepTables', () => {
  let server: TestServer;
  let site: string;
  let built: BuiltPackage;
  let out: string;

  beforeAll(async () => {
    server = await startTestServer();
    site = await makeStudioSite();
    out = await mkdtemp(path.join(os.tmpdir(), 'shipcove-keep-'));
    built = await buildPackage({ site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' }, outFile: path.join(out, 'p.zip'), dbStrategy: 'converter' });
  }, 120_000);
  afterAll(async () => {
    await server.close();
    await built?.cleanup();
    await rm(site, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  });

  /** A server that accepts one deployment and completes it at the first apply. */
  function fakeReceiver(capabilities: string[]) {
    const created: unknown[] = [];
    server.setHandler((req, res) => {
      const route = req.route ?? '';
      if (route === '/shipcove/v1/status')
        return json(res, 200, {
          plugin: 'shipcove-receiver',
          pluginVersion: capabilities.includes('keep-tables') ? '1.2.0' : '1.1.1',
          protocol: 1,
          siteUrl: server.url,
          wpVersion: '6.9',
          phpVersion: '8.3',
          https: true,
          limits: { chunkSize: 8 * 1024 * 1024, maxPackageBytes: 1 << 30, maxUncompressedBytes: 1 << 30, maxEntries: 100000, maxSqlStatementBytes: 1 << 24, stepSeconds: 20 },
          diskFreeBytes: null,
          activeJob: null,
          capabilities,
        });
      if (route === '/shipcove/v1/deployments' && req.method === 'POST') {
        const body = JSON.parse(req.body.toString()) as { totalSize: number };
        created.push(body);
        return json(res, 201, { id: 'job1', status: 'uploading', chunkSize: 8 * 1024 * 1024, totalChunks: Math.ceil(body.totalSize / (8 * 1024 * 1024)) });
      }
      if (route.includes('/chunks/')) return json(res, 200, { chunk: 0, receivedChunks: 1, totalChunks: 1 });
      if (route.endsWith('/finalize')) return json(res, 200, { id: 'job1', status: 'uploaded' });
      if (route.endsWith('/apply')) return json(res, 200, { id: 'job1', kind: 'deploy', status: 'completed', step: 'cleanup', progress: 1, done: true });
      if (route === '/shipcove/v1/deployments/job1') return json(res, 200, { id: 'job1', kind: 'deploy', status: 'completed', logs: [] });
      return json(res, 404, { code: 'rest_no_route' });
    });
    return created;
  }

  it('sends the tables to keep with the new deployment', async () => {
    const created = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users', 'keep-tables']);
    const result = await deploy({
      connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET },
      client: { allowInsecure: true, retryBaseMs: 10 },
      packageFile: built.file,
      preserveUsers: true,
      keepTables: keepTablesFor(['comments', 'orders']),
    });
    expect(result.status).toBe('completed');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ options: { preserveUsers: true, keepTables: keepTablesFor(['comments', 'orders']) } });
  });

  it('leaves keepTables out when there is nothing to keep, so older plugins see the same request as before', async () => {
    const created = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users']);
    await deploy({ connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET }, client: { allowInsecure: true, retryBaseMs: 10 }, packageFile: built.file });
    expect(created[0]).toMatchObject({ options: { preserveUsers: false } });
    expect((created[0] as { options: object }).options).not.toHaveProperty('keepTables');
  });

  it('stops before uploading when the plugin is too old to keep tables', async () => {
    const created = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users']);
    await expect(
      deploy({
        connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET },
        client: { allowInsecure: true, retryBaseMs: 10 },
        packageFile: built.file,
        keepTables: ['comments'],
      }),
    ).rejects.toMatchObject({ code: 'PROTOCOL_MISMATCH' });
    expect(created).toHaveLength(0);
  });
});
