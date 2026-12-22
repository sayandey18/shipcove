import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkScope, deploy, DEPLOY_STEPS, DEPLOY_STEPS_FILES, ROLLBACK_STEPS_FILES, runJob, stepsFor } from '../src/deploy/orchestrator';
import { EventBus, type EngineEvent } from '../src/events';
import type { ShipcoveClient } from '../src/http/client';
import type { ApplyResponse } from '../src/http/types';
import { json, startTestServer, TEST_KEY, TEST_SECRET, type TestServer } from './helpers/test-server';
import { makeStudioSite } from './helpers/site';
import { listZip } from '../src/package/zip';

describe('what a publish replaces', () => {
  it('runs no database step for a files-only job', () => {
    expect(stepsFor('deploy', 'files')).toEqual(['preflight', 'extract', 'swap', 'cleanup']);
    expect(stepsFor('rollback', 'files')).toEqual(['preflight', 'swap', 'cleanup']);
    expect(stepsFor('deploy', 'database')).toEqual(DEPLOY_STEPS);
    expect(stepsFor('deploy', 'full')).toEqual(DEPLOY_STEPS);
  });

  it('asks for Receiver 1.3.0 for a files-only publish, and refuses live data to keep with it', () => {
    expect(() => checkScope('files', [], { capabilities: ['chunked-upload'], pluginVersion: '1.2.0' })).toThrow(
      expect.objectContaining({ code: 'PROTOCOL_MISMATCH', message: expect.stringContaining('1.3.0 or newer; this site has 1.2.0') }),
    );
    expect(() => checkScope('files', ['comments'], { capabilities: ['files-only'], pluginVersion: '1.3.0' })).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(() => checkScope('files', [], { capabilities: ['files-only'], pluginVersion: '1.3.0' })).not.toThrow();
    // A database-only publish works with any plugin: a package without files leaves the folders alone.
    expect(() => checkScope('database', ['comments'], { capabilities: [], pluginVersion: '1.0.0' })).not.toThrow();
  });

  it('reports the files-only steps in order, and never a database step', async () => {
    const answers: Partial<ApplyResponse>[] = [{ step: 'extract' }, { step: 'cleanup' }, { step: 'cleanup', status: 'completed', done: true }];
    let n = 0;
    const client = {
      async apply() {
        return { id: 'j', kind: 'deploy', status: 'applying', progress: 0, done: false, ...answers[Math.min(n++, answers.length - 1)] } as ApplyResponse;
      },
      async getDeployment() {
        throw new Error('offline');
      },
    } as unknown as ShipcoveClient;
    const bus = new EventBus();
    const events: EngineEvent[] = [];
    bus.on((e) => events.push(e));
    await runJob({ client, bus, jobId: 'j', phase: 'apply', scope: 'files' });
    const done = events.filter((e) => e.type === 'step' && e.status === 'done').map((e) => (e as { step: string }).step);
    expect(done).toEqual([...DEPLOY_STEPS_FILES]);
    expect(ROLLBACK_STEPS_FILES).not.toContain('db_import');
  });
});

describe('deploying files only or the database only', () => {
  let server: TestServer;
  let site: string;
  let out: string;

  beforeAll(async () => {
    server = await startTestServer();
    site = await makeStudioSite();
    out = await mkdtemp(path.join(os.tmpdir(), 'shipcove-scope-'));
  }, 120_000);
  afterAll(async () => {
    await server.close();
    await rm(site, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  });

  /** A receiver that keeps the uploaded package and completes the job at the first apply. */
  function fakeReceiver(capabilities: string[]) {
    const created: { manifest: { db?: unknown }; options: Record<string, unknown> }[] = [];
    const chunks: Buffer[] = [];
    server.setHandler((req, res) => {
      const route = req.route ?? '';
      if (route === '/shipcove/v1/status')
        return json(res, 200, {
          plugin: 'shipcove-receiver',
          pluginVersion: capabilities.includes('files-only') ? '1.3.0' : '1.2.0',
          protocol: 1,
          siteUrl: server.url,
          https: true,
          limits: { chunkSize: 64 * 1024 * 1024, maxPackageBytes: 1 << 30, maxUncompressedBytes: 1 << 30, maxEntries: 100000, maxSqlStatementBytes: 1 << 24, stepSeconds: 20 },
          diskFreeBytes: null,
          activeJob: null,
          capabilities,
        });
      if (route === '/shipcove/v1/deployments' && req.method === 'POST') {
        const body = JSON.parse(req.body.toString()) as { totalSize: number; manifest: { db?: unknown }; options: Record<string, unknown> };
        created.push(body);
        return json(res, 201, { id: 'job1', status: 'uploading', chunkSize: 64 * 1024 * 1024, totalChunks: 1 });
      }
      if (route.includes('/chunks/')) {
        chunks.push(req.body);
        return json(res, 200, { chunk: 0, receivedChunks: 1, totalChunks: 1 });
      }
      if (route.endsWith('/finalize')) return json(res, 200, { id: 'job1', status: 'uploaded' });
      if (route.endsWith('/apply')) return json(res, 200, { id: 'job1', kind: 'deploy', status: 'completed', step: 'cleanup', progress: 1, done: true });
      if (route === '/shipcove/v1/deployments/job1') return json(res, 200, { id: 'job1', kind: 'deploy', scope: 'files', status: 'completed', logs: [] });
      return json(res, 404, { code: 'rest_no_route' });
    });
    return { created, chunks };
  }
  const connection = () => ({ connection: { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET }, client: { allowInsecure: true, retryBaseMs: 10 } });
  const sourceSite = () => ({ path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' });

  it('sends a package without a database and without user or keep options', async () => {
    const { created, chunks } = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users', 'keep-tables', 'files-only']);
    const result = await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, scope: 'files', preserveUsers: true });
    expect(result.status).toBe('completed');
    expect(created[0]!.manifest).not.toHaveProperty('db');
    expect(created[0]!.options).toEqual({ preserveUsers: false });
    const file = path.join(out, 'sent-files.zip');
    await (await import('node:fs/promises')).writeFile(file, Buffer.concat(chunks));
    expect((await listZip(file)).map((e) => e.name)).not.toContain('database.sql');
  });

  it('sends only the database for a database-only publish, to any plugin version', async () => {
    const { created, chunks } = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users']);
    await deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, scope: 'database', preserveUsers: true });
    expect(created[0]!.manifest).toHaveProperty('db');
    expect(created[0]!.options).toEqual({ preserveUsers: true });
    const file = path.join(out, 'sent-db.zip');
    await (await import('node:fs/promises')).writeFile(file, Buffer.concat(chunks));
    expect((await listZip(file)).map((e) => e.name).sort()).toEqual(['checksums.sha256', 'database.sql', 'manifest.json']);
  });

  it('stops before building anything when the plugin is too old for files only', async () => {
    const { created } = fakeReceiver(['chunked-upload', 'rollback', 'preserve-users', 'keep-tables']);
    await expect(deploy({ ...connection(), site: sourceSite(), build: { dbStrategy: 'converter' }, scope: 'files' })).rejects.toMatchObject({ code: 'PROTOCOL_MISMATCH' });
    expect(created).toHaveLength(0);
  });
});
