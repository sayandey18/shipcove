import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as engine from '@shipcove/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventTranslator, PullEventTranslator, RealEngine, toHistoryEntry, type EngineModule } from '../src/main/engine/real';
import { AppError } from '../src/main/errors';
import { createHandlers } from '../src/main/handlers';
import { RunManager } from '../src/main/run-manager';
import { SettingsStore } from '../src/main/settings-store';
import { TargetsStore } from '../src/main/targets-store';
import { IPC } from '../src/shared/ipc';
import type { RunMessage } from '../src/shared/types';
import { fakeCipher, quietExtras } from './helpers/fakes';
import { PREVIEW_SKIPPED_MAX, type EngineEvent } from '../src/shared/types';

const T = '2026-12-14T10:00:00.000Z';
const target = { productionUrl: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: 'x'.repeat(43) };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-real-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

/** A folder that looks like a Studio site: WordPress core files plus the SQLite drop-in. */
async function makeSite(folder: string) {
  await mkdir(path.join(folder, 'wp-includes'), { recursive: true });
  await mkdir(path.join(folder, 'wp-content', 'database'), { recursive: true });
  await writeFile(path.join(folder, 'wp-load.php'), '<?php');
  await writeFile(path.join(folder, 'wp-includes', 'version.php'), "<?php\n$wp_version = '6.7.1';\n");
  await writeFile(path.join(folder, 'wp-config.php'), "<?php\n$table_prefix = 'wp_';\n");
  await writeFile(path.join(folder, 'wp-content', 'db.php'), '<?php // SQLite Database Integration drop-in');
  await writeFile(path.join(folder, 'wp-content', 'database', '.ht.sqlite'), '');
}

describe('RealEngine with the real @shipcove/engine', () => {
  it('reports itself as wired with the engine version', () => {
    expect(new RealEngine().status()).toEqual({ wired: true, version: engine.ENGINE_VERSION });
  });

  it("finds sites from Studio's config.json and folders added by hand", async () => {
    const studioSite = path.join(dir, 'studio-site');
    const manualSite = path.join(dir, 'manual-site');
    await makeSite(studioSite);
    await makeSite(manualSite);
    await mkdir(path.join(dir, 'empty'));
    const configDir = path.join(dir, '.studio');
    await mkdir(configDir);
    await writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({
        version: 2,
        sites: [
          { id: '8c0e1d1e-2f43-4a4b-9a55-1d2f3a4b5c6d', name: 'Bakery', path: studioSite, port: 8881, phpVersion: '8.3', adminPassword: 'never-copied' },
        ],
      }),
    );
    vi.stubEnv('DEV_CONFIG_DIR', configDir);

    const result = await new RealEngine().detectSites({ extraPaths: [manualSite, path.join(dir, 'empty'), studioSite] });
    expect(result.sites).toHaveLength(2);
    expect(result.sites[0]).toMatchObject({
      id: '8c0e1d1e-2f43-4a4b-9a55-1d2f3a4b5c6d',
      name: 'Bakery',
      path: studioSite,
      localUrl: 'http://localhost:8881',
      phpVersion: '8.3',
      database: 'sqlite',
      source: 'studio',
    });
    expect(result.sites[1]).toMatchObject({ name: 'manual-site', path: manualSite, source: 'manual', database: 'sqlite' });
    expect(result.sites[1]?.id).toMatch(/^manual:[0-9a-f]{24}$/);
    expect(result.searched[0]).toContain('config.json');
    expect(result.warnings.some((w) => w.startsWith(path.join(dir, 'empty')))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('never-copied');
  });

  it('turns engine errors into app errors with a code, a hint and the server job id', async () => {
    const mod = {
      ...engine,
      connect: vi.fn(async () => {
        throw new engine.ShipcoveError('AUTH_FAILED', 'The site rejected the signature.', { status: 401 });
      }),
      deploy: vi.fn(async () => {
        throw new engine.ShipcoveError('DEPLOY_FAILED', 'The server could not finish: disk full. The live site was not changed.', {
          details: { deploymentId: '01jabcdefghijklmnopqrstuvw', step: 'extract', untouched: true },
        });
      }),
    } as unknown as EngineModule;
    const real = new RealEngine(mod);

    const test = real.testConnection(target);
    await expect(test).rejects.toBeInstanceOf(AppError);
    await expect(test).rejects.toMatchObject({ code: 'AUTH_FAILED', hint: expect.stringContaining('Settings → Shipcove') });

    const site = { id: 's', name: 'S', path: '/s', database: 'sqlite' as const, source: 'studio' as const };
    await expect(
      real.deploy({ site, target, options: { preserveUsers: false }, workDir: dir }, () => undefined, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'DEPLOY_FAILED', step: 'extract', hint: expect.stringContaining('01jabcdefghijklmnopqrstuvw') });
  });

  it('passes the connection, site, options and signal to deploy and reports the server deployment id', async () => {
    const deploy = vi.fn(async (opts: engine.DeployOptions) => {
      opts.onEvent?.({ type: 'phase', phase: 'detect', status: 'start', message: 'Inspecting S', time: T });
      return { deploymentId: '01jdeploy0000000000000000a', warnings: ['Skipped 2 cache files'], reused: { files: 0, bytes: 0 } } as unknown as engine.DeployResult;
    });
    const real = new RealEngine({ ...engine, deploy } as unknown as EngineModule);
    const events: EngineEvent[] = [];
    const signal = new AbortController().signal;
    const site = { id: 's', name: 'S', path: '/s', database: 'sqlite' as const, source: 'studio' as const, localUrl: 'http://localhost:8881' };
    const out = await real.deploy({ site, target, options: { preserveUsers: true }, workDir: dir }, (e) => events.push(e), signal);
    expect(out).toEqual({ deploymentId: '01jdeploy0000000000000000a', reusedFiles: 0 });
    expect(deploy).toHaveBeenCalledWith(
      expect.objectContaining({
        connection: { url: 'https://example.com', keyId: target.keyId, secret: target.secret },
        site: expect.objectContaining({ path: '/s', localUrl: 'http://localhost:8881' }),
        preserveUsers: true,
        signal,
      }),
    );
    expect(events).toContainEqual({ type: 'step', step: 'export', status: 'running' });
    expect(events).toContainEqual(expect.objectContaining({ type: 'log', level: 'warn', message: 'Skipped 2 cache files' }));
  });

  it('hands the remembered tree to the engine, returns the new one, and says how many files were reused', async () => {
    const SHA = (c: string) => c.repeat(64);
    const deploy = vi.fn(async (opts: engine.DeployOptions) => {
      // A changed-files publish that had to start over: the steps run again.
      opts.onEvent?.({ type: 'phase', phase: 'detect', status: 'start', message: 'Inspecting S', time: T });
      opts.onEvent?.({ type: 'step', phase: 'apply', step: 'extract', status: 'running', message: 'Unpacking', time: T });
      opts.onEvent?.({ type: 'step', phase: 'apply', step: 'extract', status: 'failed', message: 'changed', time: T });
      opts.onEvent?.({ type: 'phase', phase: 'detect', status: 'start', message: 'Inspecting S', time: T });
      return {
        deploymentId: '01jdeploy0000000000000000a',
        warnings: [],
        reused: { files: 41, bytes: 3 * 1024 * 1024 },
        liveTree: new Map([['wp-content/themes/t/style.css', SHA('b')]]),
      } as unknown as engine.DeployResult;
    });
    const real = new RealEngine({ ...engine, deploy } as unknown as EngineModule);
    const site = { id: 's', name: 'S', path: '/s', database: 'sqlite' as const, source: 'studio' as const };
    const events: EngineEvent[] = [];
    const out = await real.deploy(
      { site, target, options: { preserveUsers: false }, workDir: dir, liveTree: { 'wp-content/themes/t/style.css': SHA('a') } },
      (e) => events.push(e),
      new AbortController().signal,
    );
    expect(deploy.mock.calls[0]![0].liveTree).toEqual(new Map([['wp-content/themes/t/style.css', SHA('a')]]));
    expect(out).toEqual({ deploymentId: '01jdeploy0000000000000000a', liveTree: { 'wp-content/themes/t/style.css': SHA('b') }, reusedFiles: 41 });
    expect(events).toContainEqual(expect.objectContaining({ type: 'log', level: 'info', message: expect.stringContaining('41 unchanged files (3.0 MB) were copied from the live site') }));
    expect(events.filter((e) => e.type === 'step' && e.step === 'export' && e.status === 'running')).toHaveLength(2);

    // A damaged tree is not passed on at all, so every file is sent.
    await real.deploy({ site, target, options: { preserveUsers: false }, workDir: dir, liveTree: { 'wp-config.php': SHA('a') } }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[1]![0]).not.toHaveProperty('liveTree');
  });

  it('previews a publish from the site folder, warnings first, with a capped list of what is left out', async () => {
    const skipped = [
      ...Array.from({ length: 250 }, (_, i) => ({ archivePath: `wp-content/cache/${i}.html`, reason: 'cache' })),
      { archivePath: 'wp-content/uploads/shared', reason: 'it is a link to a folder or file outside the site folder', warn: true },
    ];
    const previewPackage = vi.fn(async () => ({
      files: { count: 2, bytes: 2048, byFolder: [{ folder: 'themes', count: 2, bytes: 2048 }], largest: [{ path: 'wp-content/themes/t/a.css', bytes: 2000 }] },
      skipped,
      database: { tables: ['wp_options', 'wp_posts'], sqliteBytes: 8192 },
      tablePrefix: 'wp_',
    }));
    const real = new RealEngine({ ...engine, previewPackage } as unknown as EngineModule);
    const site = { id: 's', name: 'S', path: '/sites/s', database: 'sqlite' as const, source: 'studio' as const };
    const out = await real.previewPublish(site);
    expect(previewPackage).toHaveBeenCalledWith({ sitePath: '/sites/s' });
    expect(out.files).toMatchObject({ count: 2, bytes: 2048 });
    expect(out.database).toEqual({ tables: 2, sqliteBytes: 8192 });
    expect(out.skippedTotal).toBe(251);
    expect(out.skipped).toHaveLength(PREVIEW_SKIPPED_MAX);
    expect(out.skipped[0]).toEqual({ path: 'wp-content/uploads/shared', reason: 'it is a link to a folder or file outside the site folder', warn: true });
  });

  it('passes the scope to the engine, and keeps no live data on a files-only publish', async () => {
    const deploy = vi.fn(async (opts: engine.DeployOptions) => {
      void opts;
      return { deploymentId: '01jdeploy0000000000000000a', warnings: [], reused: { files: 0, bytes: 0 } } as unknown as engine.DeployResult;
    });
    const site = { id: 's', name: 'S', path: '/sites/s', database: 'sqlite' as const, source: 'studio' as const };
    const real = new RealEngine({ ...engine, deploy } as unknown as EngineModule);
    await real.deploy({ site, target, options: { scope: 'files', preserveUsers: true, keepData: ['comments'] }, workDir: dir }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[0]![0]).toMatchObject({ scope: 'files', keepTables: [] });
    await real.deploy({ site, target, options: { scope: 'database', preserveUsers: false, keepData: ['comments'] }, workDir: dir }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[1]![0]).toMatchObject({ scope: 'database', preserveUsers: false, keepTables: ['commentmeta', 'comments'] });
    await real.deploy({ site, target, options: { preserveUsers: true }, workDir: dir }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[2]![0]).not.toHaveProperty('scope');
    expect(toHistoryEntry({ id: 'a', kind: 'deploy', scope: 'files', status: 'completed', step: null, progress: 1 }).scope).toBe('files');
    expect(toHistoryEntry({ id: 'a', kind: 'deploy', scope: 'full', status: 'completed', step: null, progress: 1 })).not.toHaveProperty('scope');
  });

  it("passes the Don't publish list to the build and the preview, and names the folders the live site keeps", async () => {
    const deploy = vi.fn(async (opts: engine.DeployOptions) => {
      void opts;
      return { deploymentId: '01jdeploy0000000000000000a', warnings: [], reused: { files: 0, bytes: 0 } } as unknown as engine.DeployResult;
    });
    const site = { id: 's', name: 'S', path: '/sites/s', database: 'sqlite' as const, source: 'studio' as const };
    await new RealEngine({ ...engine, deploy } as unknown as EngineModule).deploy(
      { site, target, options: { preserveUsers: true }, excludePatterns: ['*.psd'], workDir: dir },
      () => undefined,
      new AbortController().signal,
    );
    expect(deploy.mock.calls[0]![0]).toMatchObject({ build: { excludePatterns: ['*.psd'] } });

    const previewPackage = vi.fn(async () => ({
      files: { count: 0, bytes: 0, byFolder: [], largest: [] },
      skipped: [
        { archivePath: 'wp-content/uploads/', reason: engine.USER_EXCLUDED_REASON },
        { archivePath: 'wp-content/fonts/', reason: engine.DEPLOYIGNORE_REASON },
        { archivePath: 'wp-content/themes/t/a.psd', reason: engine.USER_EXCLUDED_REASON },
        { archivePath: 'wp-content/cache/', reason: 'cache, rebuilt on the server' },
      ],
      database: { tables: [], sqliteBytes: 1 },
      tablePrefix: 'wp_',
    }));
    const out = await new RealEngine({ ...engine, previewPackage } as unknown as EngineModule).previewPublish(site, undefined, ['*.psd']);
    expect(previewPackage).toHaveBeenCalledWith({ sitePath: '/sites/s', excludePatterns: ['*.psd'] });
    expect(out.keptLiveFolders).toEqual(['uploads', 'fonts']);
    expect(out.excludedByList).toBe(2);
  });

  it('turns the live data to keep into table names for the engine, and offers only what the site has', async () => {
    const deploy = vi.fn(async (opts: engine.DeployOptions) => {
      void opts;
      return { deploymentId: '01jdeploy0000000000000000a', warnings: [], reused: { files: 0, bytes: 0 } } as unknown as engine.DeployResult;
    });
    const real = new RealEngine({ ...engine, deploy } as unknown as EngineModule);
    const site = { id: 's', name: 'S', path: '/s', database: 'sqlite' as const, source: 'studio' as const };
    await real.deploy({ site, target, options: { preserveUsers: true, keepData: ['comments'] }, workDir: dir }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[0]![0]).toMatchObject({ preserveUsers: true, keepTables: ['commentmeta', 'comments'] });
    await real.deploy({ site, target, options: { preserveUsers: false }, workDir: dir }, () => undefined, new AbortController().signal);
    expect(deploy.mock.calls[1]![0]).toMatchObject({ keepTables: [] });

    const previewPackage = vi.fn(async () => ({
      files: { count: 0, bytes: 0, byFolder: [], largest: [] },
      skipped: [],
      database: { tables: ['wp_comments', 'wp_posts', 'wp_wc_orders'], sqliteBytes: 1 },
      tablePrefix: 'wp_',
    }));
    const withPreview = new RealEngine({ ...engine, previewPackage } as unknown as EngineModule);
    expect((await withPreview.previewPublish(site)).keepGroups).toEqual(['comments', 'orders']);
  });

  it('finishes an unfinished job without a package file and reports its id', async () => {
    const resume = vi.fn(async (opts: Parameters<typeof engine.resume>[0]) => {
      opts.onEvent?.({ type: 'step', phase: 'apply', step: 'swap', status: 'running', message: 'Switching', time: T });
      return { job: { id: '01jstuck000000000000000000', kind: 'deploy', status: 'completed' }, final: {} } as unknown as engine.RunJobResult;
    });
    const real = new RealEngine({ ...engine, resume } as unknown as EngineModule);
    const events: EngineEvent[] = [];
    const signal = new AbortController().signal;
    const out = await real.resume({ target, deploymentId: '01jstuck000000000000000000', workDir: dir }, (e) => events.push(e), signal);
    expect(out).toEqual({ deploymentId: '01jstuck000000000000000000' });
    const args = resume.mock.calls[0]![0];
    expect(args).toMatchObject({ deploymentId: '01jstuck000000000000000000', connection: { url: 'https://example.com', keyId: target.keyId, secret: target.secret }, signal });
    expect(args).not.toHaveProperty('packageFile');
    expect(events).toContainEqual({ type: 'step', step: 'swap', status: 'running', message: 'Switching' });
  });

  it('cancels a job and returns it as a history entry', async () => {
    const cancelDeployment = vi.fn(async () => ({ id: '01jstuck000000000000000000', kind: 'deploy', status: 'cancelled', createdAt: T } as engine.Job));
    const real = new RealEngine({ ...engine, cancelDeployment } as unknown as EngineModule);
    expect(await real.cancelJob(target, '01jstuck000000000000000000')).toMatchObject({ id: '01jstuck000000000000000000', status: 'cancelled', backupAvailable: false });
    expect(cancelDeployment).toHaveBeenCalledWith(expect.objectContaining({ deploymentId: '01jstuck000000000000000000' }));
  });

  it('points a busy site to History, where the unfinished job can be finished or cancelled', async () => {
    const connect = vi.fn(async () => {
      throw new engine.ShipcoveError('BUSY', 'Another deployment is in progress.');
    });
    await expect(new RealEngine({ ...engine, connect } as unknown as EngineModule).testConnection(target)).rejects.toMatchObject({
      code: 'BUSY',
      hint: expect.stringContaining('History'),
    });
  });

  it('summarises a successful connection test', async () => {
    const connect = vi.fn(async () => ({
      client: {},
      status: { pluginVersion: '1.0.0', siteUrl: 'https://example.com', wpVersion: '6.7', phpVersion: '8.2', https: true, diskFreeBytes: 7e9, limits: { maxPackageBytes: 512 * 1024 * 1024 } },
    }));
    const result = await new RealEngine({ ...engine, connect } as unknown as EngineModule).testConnection(target);
    expect(result).toMatchObject({ ok: true, pluginVersion: '1.0.0', wpVersion: '6.7', phpVersion: '8.2', maxUploadBytes: 512 * 1024 * 1024, diskFreeBytes: 7e9 });
  });

  it("records the server's free disk space as unknown when its host hides it", async () => {
    const connect = vi.fn(async () => ({
      client: {},
      status: { pluginVersion: '1.3.0', siteUrl: 'https://example.com', https: true, diskFreeBytes: null, limits: { maxPackageBytes: 1 } },
    }));
    expect((await new RealEngine({ ...engine, connect } as unknown as EngineModule).testConnection(target)).diskFreeBytes).toBeNull();
  });
});

describe('EventTranslator', () => {
  it('groups local phases into export, package and upload, then follows the server steps', () => {
    const out: EngineEvent[] = [];
    const t = new EventTranslator((e) => out.push(e));
    const phase = (p: engine.Phase, status: 'start' | 'done') => t.handle({ type: 'phase', phase: p, status, message: `${p} ${status}`, time: T });
    phase('connect', 'start');
    phase('connect', 'done');
    phase('detect', 'start');
    phase('detect', 'done');
    phase('export-db', 'start');
    t.handle({ type: 'progress', phase: 'export-db', current: 50, total: 100, unit: 'bytes', time: T });
    t.handle({ type: 'progress', phase: 'collect-files', current: 10, total: 0, unit: 'files', time: T });
    phase('collect-files', 'done');
    phase('build-package', 'start');
    phase('verify-package', 'done');
    phase('init', 'start');
    t.handle({ type: 'progress', phase: 'upload', current: 3, total: 4, unit: 'chunks', time: T });
    t.handle({ type: 'step', phase: 'apply', step: 'preflight', status: 'running', message: 'Checking', time: T });
    t.handle({ type: 'progress', phase: 'apply', current: 40, total: 100, unit: 'percent', time: T });
    t.handle({ type: 'log', level: 'warn', message: 'Server: slow disk', phase: 'apply', time: T });
    t.handle({ type: 'step', phase: 'apply', step: 'preflight', status: 'done', message: 'Checking', time: T });
    t.handle({ type: 'error', code: 'DEPLOY_FAILED', message: 'boom', retryable: false, time: T });

    const steps = out.filter((e) => e.type === 'step').map((e) => (e.type === 'step' ? `${e.step}:${e.status}` : ''));
    expect(steps).toEqual([
      'export:running',
      'export:done',
      'package:running',
      'package:done',
      'upload:running',
      'upload:done',
      'preflight:running',
      'preflight:done',
    ]);
    const progress = out.filter((e) => e.type === 'progress');
    expect(progress).toEqual([
      { type: 'progress', step: 'export', current: 50, total: 100, unit: 'bytes' },
      { type: 'progress', step: 'upload', current: 3, total: 4 },
      { type: 'progress', step: 'preflight', current: 40, total: 100 },
    ]);
    expect(out).toContainEqual({ type: 'log', level: 'warn', message: 'Server: slow disk', at: T });
    expect(out).toContainEqual({ type: 'log', level: 'error', message: 'DEPLOY_FAILED: boom', at: T });
    expect(out.some((e) => e.type === 'error')).toBe(false);
  });
});

describe('PullEventTranslator', () => {
  it('walks the pull steps in order, closes skipped ones, and finishes them all', () => {
    const out: EngineEvent[] = [];
    const t = new PullEventTranslator((e) => out.push(e));
    const phase = (p: engine.Phase, status: 'start' | 'done') => t.handle({ type: 'phase', phase: p, status, message: `${p} ${status}`, time: T });
    phase('detect', 'start');
    phase('connect', 'start');
    phase('pull-export', 'start');
    t.handle({ type: 'progress', phase: 'pull-download', current: 5, total: 10, unit: 'bytes', time: T });
    t.handle({ type: 'progress', phase: 'pull-download', current: 5, total: 0, unit: 'bytes', time: T });
    phase('pull-extract', 'start');
    phase('pull-export', 'start');
    phase('pull-import', 'start');
    t.handle({ type: 'error', code: 'IMPORT_FAILED', message: 'nope', retryable: false, time: T });
    t.finish();

    const steps = out.filter((e) => e.type === 'step').map((e) => (e.type === 'step' ? `${e.step}:${e.status}` : ''));
    expect(steps).toEqual([
      'pull_check:running',
      'pull_check:done',
      'pull_export:running',
      'pull_export:done',
      'pull_download:running',
      'pull_download:done',
      'pull_unpack:running',
      'pull_unpack:done',
      'pull_backup:running',
      'pull_backup:done',
      'pull_import:running',
      'pull_import:done',
    ]);
    expect(out.filter((e) => e.type === 'progress')).toEqual([{ type: 'progress', step: 'pull_download', current: 5, total: 10, unit: 'bytes' }]);
    expect(out).toContainEqual({ type: 'log', level: 'error', message: 'IMPORT_FAILED: nope', at: T });
  });
});

describe('toHistoryEntry', () => {
  const job: engine.Job = { id: '01jdeploy0000000000000000a', kind: 'deploy', status: 'completed', step: null, progress: 1, createdAt: T };

  it('offers rollback only when the database and the files backup both exist', () => {
    expect(toHistoryEntry({ ...job, backup: { available: true, filesAvailable: true } }).backupAvailable).toBe(true);
    expect(toHistoryEntry({ ...job, backup: { available: true } }).backupAvailable).toBe(false);
    expect(toHistoryEntry({ ...job, backup: { available: true, filesAvailable: false } }).backupAvailable).toBe(false);
    expect(toHistoryEntry({ ...job, backup: null }).backupAvailable).toBe(false);
    expect(toHistoryEntry(job).backupAvailable).toBe(false);
  });

  it('keeps the fields the History screen shows', () => {
    expect(
      toHistoryEntry({ ...job, status: 'failed', error: 'disk full', reverted: true, rolledBackBy: null, sourceUrl: 'http://localhost:8881', targetUrl: 'https://example.com' }),
    ).toMatchObject({ status: 'failed', error: 'disk full', reverted: true, sourceUrl: 'http://localhost:8881', targetUrl: 'https://example.com', createdAt: T });
  });
});

describe('publishing through the IPC handlers with the real engine', () => {
  it('fails with a network error, never a success, when the live site cannot be reached', async () => {
    const site = path.join(dir, 'bakery');
    await makeSite(site);
    const configDir = path.join(dir, '.studio');
    await mkdir(configDir);
    await writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({ version: 2, sites: [{ id: '8c0e1d1e-2f43-4a4b-9a55-1d2f3a4b5c6d', name: 'Bakery', path: site, port: 8881 }] }),
    );
    vi.stubEnv('DEV_CONFIG_DIR', configDir);

    const messages: RunMessage[] = [];
    const handlers = createHandlers({
      // No retries, short timeout: nothing listens on port 9.
      engine: new RealEngine(engine, { retries: 0, timeoutMs: 5000 }),
      targets: new TargetsStore(path.join(dir, 'targets.json'), fakeCipher()),
      settings: new SettingsStore(path.join(dir, 'settings.json')),
      runs: new RunManager((m) => messages.push(m)),
      appVersion: '0.1.0',
      platform: process.platform,
      workDir: path.join(dir, 'work'),
      pickFolder: async () => null,
      receiverZip: null,
      pickSaveFile: async () => null,
      setWindowTheme: () => undefined,
      readClipboardText: () => '',
      ...quietExtras(),
    });
    const call = (channel: string, ...args: unknown[]) => handlers[channel]!(...args);

    const detected = (await call(IPC.sitesDetect)) as { sites: Array<{ id: string; name: string }> };
    expect(detected.sites.map((s) => s.name)).toEqual(['Bakery']);
    const t = (await call(IPC.targetsCreate, { name: 'Closed port', productionUrl: 'https://localhost:9', keyId: target.keyId, secret: target.secret })) as { id: string };

    await expect(call(IPC.targetsTest, t.id)).rejects.toMatchObject({ code: expect.stringMatching(/^(NETWORK|TIMEOUT)$/) });

    await call(IPC.deployStart, detected.sites[0]!.id, t.id, { preserveUsers: false });
    const finished = await vi.waitFor(
      () => {
        const m = messages.find((x) => x.kind === 'finished');
        if (!m) throw new Error('not yet');
        return m;
      },
      { timeout: 20_000 },
    );
    expect(finished).toMatchObject({ kind: 'finished', outcome: { status: 'failed', error: { code: expect.stringMatching(/^(NETWORK|TIMEOUT)$/) } } });
    expect(JSON.stringify(messages)).not.toContain(target.secret);
  }, 30_000);
});
