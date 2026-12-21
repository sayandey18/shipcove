import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineAdapter } from '../src/main/engine/adapter';
import { AppError, registerSecret } from '../src/main/errors';
import { logFileName, logFileText } from '../src/main/log-file';
import { createHandlers, type HandlerDeps } from '../src/main/handlers';
import { LiveTreeStore } from '../src/main/live-tree-store';
import { RunManager } from '../src/main/run-manager';
import { MAX_PUBLISH_CHOICES, sanitizePublishChoices, sanitizePulls, SettingsStore, withPublishChoice } from '../src/main/settings-store';
import { TargetsStore } from '../src/main/targets-store';
import { IPC } from '../src/shared/ipc';
import type { RunMessage, StudioSite } from '../src/shared/types';
import { fakeCipher, SECRET, quietExtras } from './helpers/fakes';

const site: StudioSite = { id: 'site-1', name: 'My Site', path: '/sites/my-site', database: 'sqlite', source: 'studio' };
const targetInput = { name: 'Prod', productionUrl: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-h-'));
});
afterEach(async () => rm(dir, { recursive: true, force: true }));

function setup(engine: EngineAdapter, pickLogFile?: (name: string) => Promise<string | null>, extra: Partial<HandlerDeps> = {}) {
  const messages: RunMessage[] = [];
  const themes: string[] = [];
  const clipboardText = { value: '' };
  const runs = new RunManager((m) => messages.push(m));
  const handlers = createHandlers({
    engine,
    targets: new TargetsStore(path.join(dir, 'targets.json'), fakeCipher()),
    settings: new SettingsStore(path.join(dir, 'settings.json')),
    runs,
    appVersion: '0.1.0',
    platform: 'win32',
    workDir: path.join(dir, 'work'),
    pickFolder: async () => null,
    receiverZip: null,
    pickSaveFile: async () => null,
    ...(pickLogFile ? { pickLogFile } : {}),
    setWindowTheme: (theme) => themes.push(theme),
    readClipboardText: () => clipboardText.value,
    ...quietExtras(),
    ...extra,
  });
  const call = (channel: string, ...args: unknown[]) => handlers[channel]!(...args);
  const finished = () =>
    vi.waitFor(() => {
      const m = messages.find((x) => x.kind === 'finished');
      if (!m) throw new Error('not yet');
      return m;
    });
  return { call, messages, finished, runs, handlers, themes, clipboardText };
}

function fakeEngine(over: Partial<EngineAdapter> = {}): EngineAdapter {
  return {
    status: () => ({ wired: true, version: 'test' }),
    detectSites: async () => ({ sites: [site], searched: ['/sites'], warnings: [] }),
    testConnection: async () => ({ ok: true, checkedAt: 'now', message: 'Receiver plugin 1.0.0 reachable' }),
    deploy: async () => ({ deploymentId: 'dep1', backupId: 'b1' }),
    listHistory: async () => [],
    rollback: async () => ({ deploymentId: 'rb1' }),
    previewPublish: async () => ({ files: { count: 0, bytes: 0, byFolder: [], largest: [] }, skipped: [], skippedTotal: 0, database: { tables: 0, sqliteBytes: 0 }, keepGroups: [] }),
    resume: async () => ({ deploymentId: 'dep1' }),
    pull: async () => ({ exportId: 'exp1', sourceUrl: 'https://example.com', backupDir: '/nowhere/site-1', files: 1, tables: 1 }),
    restorePull: async () => undefined,
    cancelJob: async (_target, id) => ({ id, kind: 'deploy', status: 'cancelled', createdAt: 'now', backupAvailable: false }),
    ...over,
  };
}

describe('IPC handlers', () => {
  it('has a handler for every channel', () => {
    const { handlers } = setup(fakeEngine());
    for (const channel of Object.values(IPC)) expect(typeof handlers[channel]).toBe('function');
    expect(Object.keys(handlers).sort()).toEqual(Object.values(IPC).sort());
  });

  it('reports the engine version and passes engine errors through with their code', async () => {
    const testConnection = vi.fn(async () => {
      throw new AppError('AUTH_FAILED', 'The site rejected the signature.', 'Copy the connection string again.');
    });
    const { call } = setup(fakeEngine({ testConnection }));
    const info = (await call(IPC.appInfo)) as { engine: { wired: boolean; version: string } };
    expect(info.engine).toEqual({ wired: true, version: 'test' });
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.targetsTest, t.id)).rejects.toMatchObject({ code: 'AUTH_FAILED', hint: 'Copy the connection string again.' });
    const list = (await call(IPC.targetsList)) as Array<{ lastConnection?: { ok: boolean } }>;
    expect(list[0]?.lastConnection).toMatchObject({ ok: false, message: 'The site rejected the signature.' });
  });

  it('passes decrypted credentials only to the engine and records the test result', async () => {
    const testConnection = vi.fn(async () => ({ ok: true, checkedAt: 'now', message: 'ok' }));
    const { call } = setup(fakeEngine({ testConnection }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    const result = await call(IPC.targetsTest, t.id);
    expect(result).toMatchObject({ ok: true });
    expect(testConnection).toHaveBeenCalledWith({ productionUrl: 'https://example.com', keyId: targetInput.keyId, secret: SECRET }, expect.anything());
    const list = (await call(IPC.targetsList)) as Array<Record<string, unknown>>;
    expect(list[0]).toMatchObject({ lastConnection: { ok: true } });
    expect(JSON.stringify(list)).not.toContain(SECRET);
  });

  it('deploys only sites from the last detection, by id', async () => {
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const { call, finished } = setup(fakeEngine({ deploy }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false })).rejects.toMatchObject({ code: 'SITE_NOT_FOUND' });
    await call(IPC.sitesDetect);
    await expect(call(IPC.deployStart, '../x', t.id, { preserveUsers: false })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.deployStart, 'site-1', t.id, { preserveUsers: 'yes' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const run = (await call(IPC.deployStart, 'site-1', t.id, { preserveUsers: true })) as { runId: string; kind: string };
    expect(run.kind).toBe('deploy');
    const end = await finished();
    expect(end).toMatchObject({ runId: run.runId, outcome: { status: 'succeeded', deploymentId: 'dep1' } });
    expect(deploy.mock.calls[0]![0]).toMatchObject({ site, options: { preserveUsers: true } });
  });

  it('previews a publish only for sites from the last detection, by id', async () => {
    const previewPublish = vi.fn<EngineAdapter['previewPublish']>(async () => ({
      files: { count: 3, bytes: 300, byFolder: [{ folder: 'uploads', count: 3, bytes: 300 }], largest: [] },
      skipped: [],
      skippedTotal: 0,
      database: { tables: 12, sqliteBytes: 4096 },
      keepGroups: [],
    }));
    const { call } = setup(fakeEngine({ previewPublish }));
    await expect(call(IPC.publishPreview, 'site-1')).rejects.toMatchObject({ code: 'SITE_NOT_FOUND' });
    await call(IPC.sitesDetect);
    await expect(call(IPC.publishPreview, '../etc')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await call(IPC.publishPreview, 'site-1')).toMatchObject({ files: { count: 3 }, database: { tables: 12 } });
    // The path comes from main's own list, never from the page.
    expect(previewPublish.mock.calls[0]![0]).toEqual(site);
  });

  it('passes the live data to keep on to the engine, and refuses what it cannot keep', async () => {
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const { call, finished } = setup(fakeEngine({ deploy }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.sitesDetect);
    for (const bad of [{ keepData: 'comments' }, { keepData: ['comments', 'posts'] }, { keepData: [1] }, { keepData: ['comments', 'comments', 'forms', 'orders'] }]) {
      await expect(call(IPC.deployStart, 'site-1', t.id, { preserveUsers: true, ...bad })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    // Orders point at customer accounts, so they need the live users kept.
    await expect(call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false, keepData: ['orders'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await call(IPC.deployStart, 'site-1', t.id, { preserveUsers: true, keepData: ['comments', 'orders', 'comments'] });
    await finished();
    expect(deploy.mock.calls[0]![0].options).toEqual({ preserveUsers: true, keepData: ['comments', 'orders'] });
  });

  it('reports engine failures with code and step, and scrubs the secret', async () => {
    const deploy = vi.fn(async (_req, onEvent: (e: never) => void) => {
      onEvent({ type: 'log', level: 'info', message: `signing with ${SECRET}`, at: 'now' } as never);
      throw new AppError('shipcove_bad_signature', `Signature rejected for ${SECRET}`, 'Check the key', 'upload');
    });
    const { call, finished, messages } = setup(fakeEngine({ deploy }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.sitesDetect);
    await call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false });
    const end = await finished();
    expect(end).toMatchObject({ outcome: { status: 'failed', error: { code: 'shipcove_bad_signature', step: 'upload', hint: 'Check the key' } } });
    expect(JSON.stringify(messages)).not.toContain(SECRET);
  });

  it('allows one run at a time and cancels through the abort signal', async () => {
    const deploy = vi.fn(
      (_req: unknown, _on: unknown, signal: AbortSignal) =>
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    );
    const { call, finished } = setup(fakeEngine({ deploy }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.sitesDetect);
    const run = (await call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false })) as { runId: string };
    await vi.waitFor(() => expect(deploy).toHaveBeenCalled());
    await expect(call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false })).rejects.toMatchObject({ code: 'RUN_IN_PROGRESS' });
    await expect(call(IPC.targetsDelete, t.id)).rejects.toMatchObject({ code: 'RUN_IN_PROGRESS' });
    await call(IPC.runCancel, run.runId);
    expect(await finished()).toMatchObject({ outcome: { status: 'cancelled' } });
  });

  it('starts a rollback for a job id', async () => {
    const rollback = vi.fn<EngineAdapter['rollback']>(async () => ({ deploymentId: 'rb1' }));
    const { call, finished } = setup(fakeEngine({ rollback }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.rollbackStart, t.id, '01jf0000000000000000000000');
    expect(await finished()).toMatchObject({ outcome: { status: 'succeeded', deploymentId: 'rb1' } });
    expect(rollback.mock.calls[0]![0]).toMatchObject({ deploymentId: '01jf0000000000000000000000' });
  });

  it('finishes a job left unfinished on the server as a run, marked with the job it resumes', async () => {
    const resume = vi.fn<EngineAdapter['resume']>(async () => ({ deploymentId: '01jf0000000000000000000000' }));
    const { call, finished, messages } = setup(fakeEngine({ resume }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.jobResume, t.id, '01jf0000000000000000000000', 'upload')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.jobResume, t.id, '../x', 'deploy')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const run = (await call(IPC.jobResume, t.id, '01jf0000000000000000000000', 'rollback')) as { runId: string; kind: string; resumes: string };
    expect(run).toMatchObject({ kind: 'rollback', targetId: t.id, resumes: '01jf0000000000000000000000' });
    expect(await finished()).toMatchObject({ runId: run.runId, outcome: { status: 'succeeded', deploymentId: '01jf0000000000000000000000' } });
    expect(resume.mock.calls[0]![0]).toMatchObject({
      deploymentId: '01jf0000000000000000000000',
      target: { productionUrl: 'https://example.com', keyId: targetInput.keyId, secret: SECRET },
    });
    expect(JSON.stringify(messages)).not.toContain(SECRET);
  });

  it('cancels an unfinished job, but not while this app is running a job on the same site', async () => {
    const cancelJob = vi.fn<EngineAdapter['cancelJob']>(async (_c, id) => ({ id, kind: 'deploy', status: 'cancelled', createdAt: 'now', backupAvailable: false }));
    const deploy = vi.fn(
      (_req: unknown, _on: unknown, signal: AbortSignal) =>
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new AppError('CANCELLED', 'Cancelled.')))),
    );
    const { call, finished } = setup(fakeEngine({ cancelJob, deploy }));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    expect(await call(IPC.jobCancel, t.id, '01jf0000000000000000000000')).toMatchObject({ id: '01jf0000000000000000000000', status: 'cancelled' });
    expect(cancelJob).toHaveBeenCalledWith({ productionUrl: 'https://example.com', keyId: targetInput.keyId, secret: SECRET }, '01jf0000000000000000000000', expect.anything());
    await expect(call(IPC.jobCancel, t.id, 'bad id!')).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await call(IPC.sitesDetect);
    const run = (await call(IPC.deployStart, 'site-1', t.id, { preserveUsers: false })) as { runId: string };
    await vi.waitFor(() => expect(deploy).toHaveBeenCalled());
    await expect(call(IPC.jobCancel, t.id, '01jf0000000000000000000000')).rejects.toMatchObject({ code: 'RUN_IN_PROGRESS' });
    await expect(call(IPC.jobResume, t.id, '01jf0000000000000000000000', 'deploy')).rejects.toMatchObject({ code: 'RUN_IN_PROGRESS' });
    expect(cancelJob).toHaveBeenCalledTimes(1);
    await call(IPC.runCancel, run.runId);
    await finished();
  });

  it('validates manual site paths', async () => {
    const { call } = setup(fakeEngine());
    await expect(call(IPC.sitesAddPath, 'relative/path')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesAddPath, path.join(dir, 'missing'))).rejects.toMatchObject({ code: 'PATH_NOT_FOUND' });
    const result = (await call(IPC.sitesAddPath, dir)) as { manualPaths: string[] };
    expect(result.manualPaths).toEqual([dir]);
  });

  it('passes only the light or dark theme on to the window', async () => {
    const { call, themes } = setup(fakeEngine());
    await call(IPC.windowSetTheme, 'dark');
    await call(IPC.windowSetTheme, 'light');
    await expect(call(IPC.windowSetTheme, 'blue')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(themes).toEqual(['dark', 'light']);
  });

  it('hands the page a connection string from the clipboard, and nothing else', async () => {
    const { call, clipboardText } = setup(fakeEngine());
    expect(await call(IPC.clipboardReadConnection)).toEqual({ status: 'empty' });
    clipboardText.value = 'my bank password';
    expect(await call(IPC.clipboardReadConnection)).toEqual({ status: 'other' });
    clipboardText.value = '  shipcove1.eyJ2IjoxfQ \n';
    expect(await call(IPC.clipboardReadConnection)).toEqual({ status: 'found', text: 'shipcove1.eyJ2IjoxfQ' });
    clipboardText.value = `shipcove1.${'a'.repeat(5000)}`;
    expect(await call(IPC.clipboardReadConnection)).toEqual({ status: 'other' });
  });
});

describe('saving the activity log', () => {
  const lines = `2026-12-21T10:00:00Z [info] Exporting the database\n2026-12-21T10:00:05Z [warn] Server is slow`;

  it('asks where, with a name from the run, and writes the log with a short header', async () => {
    const asked: string[] = [];
    const dest = path.join(dir, 'saved.log');
    const { call } = setup(fakeEngine({}), async (name) => {
      asked.push(name);
      return dest;
    });
    expect(await call(IPC.logSave, lines, 'deploy', '2026-12-21T10:00:00.000Z')).toBe(dest);
    expect(asked[0]).toMatch(/^shipcove-publish-\d{4}-\d{2}-\d{2}-\d{4}\.log$/);
    const text = await readFile(dest, 'utf8');
    expect(text.split('\n').slice(0, 3)).toEqual(['Shipcove 0.1.0 activity log', 'Publish started 2026-12-21T10:00:00.000Z', 'Computer: win32']);
    expect(text).toContain('[warn] Server is slow\n');
  });

  it('writes nothing when the person cancels, and scrubs a secret that slipped in', async () => {
    const { call } = setup(fakeEngine({}), async () => null);
    expect(await call(IPC.logSave, lines, 'rollback', '2026-12-21T10:00:00Z')).toBeNull();
    const dest = path.join(dir, 'secret.log');
    const forget = registerSecret(SECRET);
    try {
      const { call: call2 } = setup(fakeEngine({}), async () => dest);
      await call2(IPC.logSave, `signed with ${SECRET}`, 'rollback', '2026-12-21T10:00:00Z');
      expect(await readFile(dest, 'utf8')).not.toContain(SECRET);
    } finally {
      forget();
    }
  });

  it('refuses anything but a log, a run kind and a time', async () => {
    const { call } = setup(fakeEngine({}), async () => path.join(dir, 'x.log'));
    for (const args of [[42, 'deploy', '2026-12-21T10:00:00Z'], [lines, 'publish', '2026-12-21T10:00:00Z'], [lines, 'deploy', 'yesterday'], ['x'.repeat(8 * 1024 * 1024 + 1), 'deploy', '2026-12-21T10:00:00Z']]) {
      await expect(call(IPC.logSave, ...args)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
  });

  it('says plainly when the folder can\'t be written', async () => {
    const { call } = setup(fakeEngine({}), async () => path.join(dir, 'no-such-folder', 'x.log'));
    await expect(call(IPC.logSave, lines, 'deploy', '2026-12-21T10:00:00Z')).rejects.toMatchObject({ code: 'LOG_SAVE_FAILED' });
  });
});

describe('log file helpers', () => {
  it('names the file after the kind of run and when it started', () => {
    const local = new Date(2026, 11, 21, 9, 5);
    expect(logFileName('deploy', local.toISOString())).toBe('shipcove-publish-2026-12-21-0905.log');
    expect(logFileName('rollback', local.toISOString())).toBe('shipcove-rollback-2026-12-21-0905.log');
  });

  it('adds the computer and the time it was saved, and one newline at the end', () => {
    const text = logFileText({ lines: 'a\r\nb', kind: 'rollback', startedAt: 'S', appVersion: '1.0.0', platform: 'linux', arch: 'x64', osVersion: 'Linux 6.8', savedAt: new Date('2026-12-21T10:00:00Z') });
    expect(text).toBe('Shipcove 1.0.0 activity log\nRollback started S\nComputer: Linux 6.8, x64\nSaved 2026-12-21T10:00:00.000Z\n\na\nb\n');
  });
});

describe('remembering the publish switches per target host', () => {
  it('starts with nothing, then gives back what was saved for that target only', async () => {
    const { call } = setup(fakeEngine({}));
    const a = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    const b = (await call(IPC.targetsCreate, { ...targetInput, name: 'Shop', productionUrl: 'https://shop.example.com' })) as { id: string };
    expect(await call(IPC.settingsPublishChoices, a.id)).toBeNull();
    expect(await call(IPC.settingsRememberPublishChoices, a.id, { preserveUsers: false })).toBe(true);
    await call(IPC.settingsRememberPublishChoices, b.id, { preserveUsers: true, keepData: ['comments', 'orders', 'comments'] });
    expect(await call(IPC.settingsPublishChoices, a.id)).toEqual({ preserveUsers: false });
    expect(await call(IPC.settingsPublishChoices, b.id)).toEqual({ preserveUsers: true, keepData: ['comments', 'orders'] });
    // Saving again replaces the earlier choice.
    await call(IPC.settingsRememberPublishChoices, a.id, { preserveUsers: true, keepData: ['forms'] });
    expect(await call(IPC.settingsPublishChoices, a.id)).toEqual({ preserveUsers: true, keepData: ['forms'] });
  });

  it('keeps the choices across restarts and forgets them with the target', async () => {
    const { call } = setup(fakeEngine({}));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.settingsRememberPublishChoices, t.id, { preserveUsers: false, keepData: ['comments'] });
    const onDisk = await new SettingsStore(path.join(dir, 'settings.json')).get();
    expect(onDisk.publishChoices[t.id]).toEqual({ preserveUsers: false, keepData: ['comments'] });
    await call(IPC.targetsDelete, t.id);
    expect(await call(IPC.settingsPublishChoices, t.id)).toBeNull();
  });

  it('refuses bad ids, unknown targets and choices a publish would refuse', async () => {
    const { call } = setup(fakeEngine({}));
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.settingsPublishChoices, '../x')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.settingsRememberPublishChoices, 'no-such-target', { preserveUsers: true })).rejects.toBeTruthy();
    for (const bad of [null, 'yes', { preserveUsers: 'no' }, { preserveUsers: true, keepData: ['posts'] }, { preserveUsers: false, keepData: ['orders'] }]) {
      await expect(call(IPC.settingsRememberPublishChoices, t.id, bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect(await call(IPC.settingsPublishChoices, t.id)).toBeNull();
  });
});

describe('publish choices on disk', () => {
  it('drops anything malformed and keeps the newest targets only', () => {
    expect(
      sanitizePublishChoices({
        good: { preserveUsers: false },
        withKeep: { preserveUsers: true, keepData: ['comments', 'posts', 'comments', 7] },
        ordersWithoutUsers: { preserveUsers: false, keepData: ['orders', 'forms'] },
        '../bad': { preserveUsers: true },
        noFlag: { keepData: ['comments'] },
        wrong: 'yes',
      }),
    ).toEqual({
      good: { preserveUsers: false },
      withKeep: { preserveUsers: true, keepData: ['comments'] },
      ordersWithoutUsers: { preserveUsers: false, keepData: ['forms'] },
    });
    expect(sanitizePublishChoices(['x'])).toEqual({});
    const many = Object.fromEntries(Array.from({ length: MAX_PUBLISH_CHOICES + 5 }, (_, i) => [`t${i}`, { preserveUsers: true }]));
    const kept = sanitizePublishChoices(many);
    expect(Object.keys(kept)).toHaveLength(MAX_PUBLISH_CHOICES);
    expect(kept.t0).toBeUndefined();
    expect(Object.keys(withPublishChoice(kept, 'new', { preserveUsers: false })).at(-1)).toBe('new');
    expect(Object.keys(withPublishChoice(kept, 'new', { preserveUsers: false }))).toHaveLength(MAX_PUBLISH_CHOICES);
  });
});

describe("a site's Don't publish list", () => {
  it('is empty at first, saves cleaned rules, and is sent with the preview and the publish', async () => {
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const previewPublish = vi.fn<EngineAdapter['previewPublish']>(async () => ({ files: { count: 0, bytes: 0, byFolder: [], largest: [] }, skipped: [], skippedTotal: 0, database: { tables: 0, sqliteBytes: 0 }, keepGroups: [] }));
    const { call, finished } = setup(fakeEngine({ deploy, previewPublish }));
    await call(IPC.sitesDetect);
    expect(await call(IPC.sitesExcludeRules, site.id)).toEqual([]);
    expect(await call(IPC.sitesSetExcludeRules, site.id, ['wp-content\\uploads\\backups\\', '*.psd', '*.psd'])).toEqual(['uploads/backups/', '*.psd']);
    expect(await call(IPC.sitesExcludeRules, site.id)).toEqual(['uploads/backups/', '*.psd']);

    await call(IPC.publishPreview, site.id);
    expect(previewPublish.mock.calls[0]![2]).toEqual(['/wp-content/uploads/backups/', '*.psd']);

    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.deployStart, site.id, t.id, { preserveUsers: true });
    await finished();
    expect(deploy.mock.calls[0]![0]).toMatchObject({ excludePatterns: ['/wp-content/uploads/backups/', '*.psd'] });

    // Emptying the list removes it; the next publish sends no patterns.
    expect(await call(IPC.sitesSetExcludeRules, site.id, [])).toEqual([]);
    expect((await new SettingsStore(path.join(dir, 'settings.json')).get()).excludeRules).toEqual({});
  });

  it('sends no patterns for a site without a list', async () => {
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const { call, finished } = setup(fakeEngine({ deploy }));
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.deployStart, site.id, t.id, { preserveUsers: true });
    await finished();
    expect(deploy.mock.calls[0]![0]).not.toHaveProperty('excludePatterns');
  });

  it('refuses rules it cannot use, too many rules, and sites it does not know', async () => {
    const { call } = setup(fakeEngine({}));
    await call(IPC.sitesDetect);
    await expect(call(IPC.sitesSetExcludeRules, site.id, ['../wp-config.php'])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesSetExcludeRules, site.id, ['*'])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesSetExcludeRules, site.id, [7])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesSetExcludeRules, site.id, 'uploads/')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesSetExcludeRules, site.id, Array.from({ length: 101 }, (_, i) => `f${i}`))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.sitesSetExcludeRules, 'other-site', ['*.psd'])).rejects.toMatchObject({ code: 'SITE_NOT_FOUND' });
    await expect(call(IPC.sitesExcludeRules, '../x')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await call(IPC.sitesExcludeRules, site.id)).toEqual([]);
  });
});

describe('publishing files only or the database only', () => {
  it('passes the scope to the engine, plans the right steps, and never remembers it', async () => {
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const { call, finished, messages } = setup(fakeEngine({ deploy }));
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    const started = (await call(IPC.deployStart, site.id, t.id, { scope: 'files', preserveUsers: true })) as { scope?: string };
    expect(started.scope).toBe('files');
    await finished();
    expect(deploy.mock.calls[0]![0].options).toEqual({ scope: 'files', preserveUsers: true });
    messages.length = 0;
    const full = (await call(IPC.deployStart, site.id, t.id, { scope: 'full', preserveUsers: true })) as { scope?: string };
    expect(full).not.toHaveProperty('scope');
    await finished();
    expect(deploy.mock.calls[1]![0].options).toEqual({ preserveUsers: true });

    await call(IPC.settingsRememberPublishChoices, t.id, { scope: 'database', preserveUsers: false, keepData: ['comments'] });
    expect(await call(IPC.settingsPublishChoices, t.id)).toEqual({ preserveUsers: false, keepData: ['comments'] });
  });

  it('refuses an unknown scope, and live data to keep with a files-only publish', async () => {
    const { call } = setup(fakeEngine({}));
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.deployStart, site.id, t.id, { scope: 'themes', preserveUsers: true })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.deployStart, site.id, t.id, { scope: 'files', preserveUsers: true, keepData: ['comments'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('sending only the files that changed', () => {
  const SHA = (c: string) => c.repeat(64);

  it('remembers what each publish put live and hands it to the next publish of the same site', async () => {
    const liveTrees = new LiveTreeStore(path.join(dir, 'live-trees'));
    let n = 0;
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: `dep${++n}`, liveTree: { 'wp-content/themes/t/style.css': SHA(String(n)) } }));
    const { call, finished, messages } = setup(fakeEngine({ deploy }), undefined, { liveTrees });
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };

    await call(IPC.deployStart, site.id, t.id, { preserveUsers: false });
    await finished();
    expect(deploy.mock.calls[0]![0]).not.toHaveProperty('liveTree');
    messages.length = 0;
    await call(IPC.deployStart, site.id, t.id, { preserveUsers: false });
    await finished();
    expect(deploy.mock.calls[1]![0].liveTree).toEqual({ 'wp-content/themes/t/style.css': SHA('1') });
    expect(await liveTrees.get(t.id, site.id)).toEqual({ 'wp-content/themes/t/style.css': SHA('2') });

    // A database-only publish sends no files; the engine carries the tree over to the next publish.
    messages.length = 0;
    await call(IPC.deployStart, site.id, t.id, { scope: 'database', preserveUsers: false });
    await finished();
    expect(deploy.mock.calls[2]![0].liveTree).toEqual({ 'wp-content/themes/t/style.css': SHA('2') });

    // Another site's tree is never used for this one.
    expect(await liveTrees.get(t.id, 'other-site')).toBeUndefined();
  });

  it('sends every file when the setting is off', async () => {
    const liveTrees = new LiveTreeStore(path.join(dir, 'live-trees'));
    const deploy = vi.fn<EngineAdapter['deploy']>(async () => ({ deploymentId: 'dep1' }));
    const { call, finished } = setup(fakeEngine({ deploy }), undefined, { liveTrees });
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await liveTrees.set(t.id, site.id, { 'wp-content/index.php': SHA('a') });
    await call(IPC.settingsSet, { sendChangedFilesOnly: false });
    await call(IPC.deployStart, site.id, t.id, { preserveUsers: false });
    await finished();
    expect(deploy.mock.calls[0]![0]).not.toHaveProperty('liveTree');
  });

  it('forgets a target after a rollback, a resumed job, or removing the target', async () => {
    const liveTrees = new LiveTreeStore(path.join(dir, 'live-trees'));
    const { call, finished, messages } = setup(fakeEngine(), undefined, { liveTrees });
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    const remember = () => liveTrees.set(t.id, site.id, { 'wp-content/index.php': SHA('a') });

    await remember();
    await call(IPC.rollbackStart, t.id, '01jf0000000000000000000000');
    await finished();
    expect(await liveTrees.get(t.id, site.id)).toBeUndefined();

    await remember();
    messages.length = 0;
    await call(IPC.jobResume, t.id, '01jf0000000000000000000000', 'deploy');
    await finished();
    expect(await liveTrees.get(t.id, site.id)).toBeUndefined();

    await remember();
    await call(IPC.targetsDelete, t.id);
    expect(await liveTrees.get(t.id, site.id)).toBeUndefined();
  });

  it('reads a damaged or foreign file as nothing remembered', async () => {
    const liveTrees = new LiveTreeStore(path.join(dir, 'live-trees'));
    await liveTrees.set('target-1', 'site-1', { 'wp-content/index.php': SHA('a') });
    expect(await liveTrees.get('target-1', 'site-1')).toEqual({ 'wp-content/index.php': SHA('a') });
    expect(await liveTrees.get('target-1', 'site-2')).toBeUndefined();
    expect(await liveTrees.get('target-2', 'site-1')).toBeUndefined();
    const files = await readdir(path.join(dir, 'live-trees'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{32}\.json$/);
    await writeFile(path.join(dir, 'live-trees', files[0]!), '{not json');
    expect(await liveTrees.get('target-1', 'site-1')).toBeUndefined();
  });
});

describe('pulling a live site into a Studio site', () => {
  const backupRoot = () => path.join(dir, 'pull-backups');

  it('pulls, remembers the copy for Undo, and keeps only the newest copy', async () => {
    let n = 0;
    const pull = vi.fn<EngineAdapter['pull']>(async (req) => {
      const backupDir = path.join(req.backupRoot, `site-1-${++n}`);
      await mkdir(backupDir, { recursive: true });
      return { exportId: 'exp1', sourceUrl: 'https://example.com', backupDir, files: 3, tables: 12 };
    });
    const { call, finished, messages } = setup(fakeEngine({ pull }), undefined, { pullBackupRoot: backupRoot() });
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    expect(await call(IPC.pullUndoInfo, site.id)).toBeNull();

    const started = (await call(IPC.pullStart, site.id, t.id, { uploads: false })) as { kind: string; siteId: string };
    expect(started).toMatchObject({ kind: 'pull', siteId: site.id });
    expect(await finished()).toMatchObject({ outcome: { status: 'succeeded', deploymentId: 'exp1' } });
    expect(pull.mock.calls[0]![0]).toMatchObject({ uploads: false, backupRoot: backupRoot(), site: { id: site.id } });
    expect(pull.mock.calls[0]![0].target.secret).toBe(SECRET);
    expect(await call(IPC.pullUndoInfo, site.id)).toMatchObject({ sourceUrl: 'https://example.com' });

    messages.length = 0;
    await call(IPC.pullStart, site.id, t.id, { uploads: true });
    await finished();
    expect(await readdir(backupRoot())).toEqual(['site-1-2']);
  });

  it('undoes the last pull with the kept copy, then has nothing left to undo', async () => {
    const restorePull = vi.fn<EngineAdapter['restorePull']>(async () => undefined);
    const pull = vi.fn<EngineAdapter['pull']>(async (req) => {
      const backupDir = path.join(req.backupRoot, 'site-1-a');
      await mkdir(backupDir, { recursive: true });
      return { exportId: 'exp1', sourceUrl: 'https://example.com', backupDir, files: 1, tables: 1 };
    });
    const { call, finished } = setup(fakeEngine({ pull, restorePull }), undefined, { pullBackupRoot: backupRoot() });
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.pullStart, site.id, t.id, { uploads: true });
    await finished();
    expect(await call(IPC.pullUndo, site.id)).toBe(true);
    expect(restorePull).toHaveBeenCalledWith(path.join(backupRoot(), 'site-1-a'));
    expect(await call(IPC.pullUndoInfo, site.id)).toBeNull();
    expect(await readdir(backupRoot())).toEqual([]);
    await expect(call(IPC.pullUndo, site.id)).rejects.toMatchObject({ code: 'BACKUP_GONE' });
  });

  it('keeps no Undo record when the pull fails', async () => {
    const pull = vi.fn<EngineAdapter['pull']>(async () => {
      throw new AppError('IMPORT_FAILED', 'Studio could not import the database.');
    });
    const { call, finished } = setup(fakeEngine({ pull }), undefined, { pullBackupRoot: backupRoot() });
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await call(IPC.pullStart, site.id, t.id, { uploads: true });
    expect(await finished()).toMatchObject({ outcome: { status: 'failed' } });
    expect(await call(IPC.pullUndoInfo, site.id)).toBeNull();
  });

  it('refuses bad options, a MySQL site, and a copy kept outside its folder', async () => {
    const mysql: StudioSite = { ...site, id: 'site-2', database: 'mysql' };
    const elsewhere = vi.fn<EngineAdapter['pull']>(async () => ({ exportId: 'exp1', sourceUrl: 'https://example.com', backupDir: '/somewhere/else', files: 1, tables: 1 }));
    const { call, finished } = setup(
      fakeEngine({ pull: elsewhere, detectSites: async () => ({ sites: [site, mysql], searched: [], warnings: [] }) }),
      undefined,
      { pullBackupRoot: backupRoot() },
    );
    await call(IPC.sitesDetect);
    const t = (await call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(call(IPC.pullStart, site.id, t.id, { uploads: 'yes' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.pullStart, site.id, t.id, { uploads: true, extra: 1 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(call(IPC.pullStart, mysql.id, t.id, { uploads: true })).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
    await call(IPC.pullStart, site.id, t.id, { uploads: true });
    expect(await finished()).toMatchObject({ outcome: { status: 'failed' } });
    expect(await call(IPC.pullUndoInfo, site.id)).toBeNull();
  });

  it('is turned off without a folder for the copies', async () => {
    const bare = setup(fakeEngine());
    await bare.call(IPC.sitesDetect);
    const t2 = (await bare.call(IPC.targetsCreate, targetInput)) as { id: string };
    await expect(bare.call(IPC.pullStart, site.id, t2.id, { uploads: true })).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
  });

  it('reads only safe pull records from disk', () => {
    expect(
      sanitizePulls({
        'site-1': { folder: 'site-1-2026', at: '2026-12-22T00:00:00Z', sourceUrl: 'https://example.com' },
        'site-2': { folder: '../escape', at: 'x', sourceUrl: 'https://example.com' },
        'site-3': { folder: '.hidden', at: 'x', sourceUrl: 'https://example.com' },
        'site-4': { folder: 'ok', at: 5, sourceUrl: 'https://example.com' },
        '../bad': { folder: 'ok', at: 'x', sourceUrl: 'https://example.com' },
      }),
    ).toEqual({ 'site-1': { folder: 'site-1-2026', at: '2026-12-22T00:00:00Z', sourceUrl: 'https://example.com' } });
    expect(sanitizePulls('nope')).toEqual({});
  });
});
