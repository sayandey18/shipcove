import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandlers, type HandlerDeps, type UpdatesControl } from '../src/main/handlers';
import { autostartEntry, autostartFile, createLoginItem, LOGIN_ARG, quoteExec } from '../src/main/login-item';
import { RunManager } from '../src/main/run-manager';
import { SettingsStore } from '../src/main/settings-store';
import { TargetsStore } from '../src/main/targets-store';
import { detectUpdateSupport } from '../src/main/update-support';
import { classifyUpdateError, UpdateService, type UpdaterBackend } from '../src/main/updater';
import { IPC } from '../src/shared/ipc';
import { DEFAULT_PREFERENCES, parsePreferenceChange, sanitizePreferences } from '../src/shared/preferences';
import { releaseNotesToText, type UpdateState } from '../src/shared/updates';
import { fakeCipher, quietExtras } from './helpers/fakes';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-settings-'));
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ preferences */

describe('preferences', () => {
  it('fills every missing or wrong value with its default', () => {
    expect(sanitizePreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(sanitizePreferences({ theme: 'purple', launchAtLogin: 'yes', confirmRemovals: false })).toEqual({ ...DEFAULT_PREFERENCES, confirmRemovals: false });
    expect(sanitizePreferences({ theme: 'dark' }).theme).toBe('dark');
  });

  it('defaults to the system theme, update checks on, test releases on, and asking before removing', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({ theme: 'system', autoCheckUpdates: true, includePrereleases: true, confirmRemovals: true, launchAtLogin: false, minimizeToTray: false });
  });

  it('accepts a change only when every key and value is valid', () => {
    expect(parsePreferenceChange({ theme: 'light', minimizeToTray: true })).toEqual({ theme: 'light', minimizeToTray: true });
    expect(parsePreferenceChange({ theme: 'light', evil: true })).toBeNull();
    expect(parsePreferenceChange({ minimizeToTray: 'true' })).toBeNull();
    expect(parsePreferenceChange({})).toBeNull();
    expect(parsePreferenceChange([])).toBeNull();
    expect(parsePreferenceChange(null)).toBeNull();
  });
});

describe('settings file', () => {
  it('keeps preferences and the last selection across restarts', async () => {
    const file = path.join(dir, 'settings.json');
    const a = new SettingsStore(file);
    await a.update((s) => ({ ...s, preferences: { ...s.preferences, theme: 'dark', confirmRemovals: false }, preferencesSaved: true, lastSelection: { siteId: 's1', targetId: 't1' } }));
    const b = await new SettingsStore(file).get();
    expect(b.preferences.theme).toBe('dark');
    expect(b.preferences.confirmRemovals).toBe(false);
    expect(b.preferencesSaved).toBe(true);
    expect(b.lastSelection).toEqual({ siteId: 's1', targetId: 't1' });
  });

  it("doesn't write default preferences before one is saved, and keeps older settings", async () => {
    const file = path.join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({ manualSitePaths: ['/sites/a'] }));
    const store = new SettingsStore(file);
    expect((await store.get()).preferencesSaved).toBe(false);
    await store.update((s) => ({ ...s, manualSitePaths: [...s.manualSitePaths, '/sites/b'] }));
    const onDisk = JSON.parse(await readFile(file, 'utf8'));
    expect(onDisk.preferences).toBeUndefined();
    expect(onDisk.manualSitePaths).toEqual(['/sites/a', '/sites/b']);
  });

  it('drops a malformed selection and survives a broken file', async () => {
    const file = path.join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({ lastSelection: { siteId: '../../etc', targetId: 7 } }));
    expect((await new SettingsStore(file).get()).lastSelection).toEqual({});
    await writeFile(file, '{ not json');
    expect((await new SettingsStore(file).get()).preferences).toEqual(DEFAULT_PREFERENCES);
  });

  it('moves a corrupt settings file aside instead of overwriting it silently', async () => {
    const file = path.join(dir, 'settings.json');
    await writeFile(file, '{ not json');
    const store = new SettingsStore(file);
    expect((await store.get()).preferences).toEqual(DEFAULT_PREFERENCES);
    const kept = (await readdir(dir)).filter((n) => n.startsWith('settings.json.corrupt-'));
    expect(kept).toHaveLength(1);
    expect(await readFile(path.join(dir, kept[0]!), 'utf8')).toBe('{ not json');
    // Saving afterwards writes a fresh file and leaves the kept copy alone.
    await store.update((s) => ({ ...s, manualSitePaths: ['/sites/a'] }));
    expect(JSON.parse(await readFile(file, 'utf8')).manualSitePaths).toEqual(['/sites/a']);
    expect(await readFile(path.join(dir, kept[0]!), 'utf8')).toBe('{ not json');
  });

  it('treats JSON that is not an object as corrupt too', async () => {
    const file = path.join(dir, 'settings.json');
    await writeFile(file, 'null');
    expect((await new SettingsStore(file).get()).preferences).toEqual(DEFAULT_PREFERENCES);
    expect((await readdir(dir)).some((n) => n.startsWith('settings.json.corrupt-'))).toBe(true);
  });

  it('starts from the defaults without moving anything when there is no settings file yet', async () => {
    const file = path.join(dir, 'settings.json');
    expect((await new SettingsStore(file).get()).preferences).toEqual(DEFAULT_PREFERENCES);
    expect(await readdir(dir)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ handlers */

function handlersWith(over: Partial<HandlerDeps> = {}) {
  const extras = quietExtras();
  const loginCalls: boolean[] = [];
  const trayCalls: boolean[] = [];
  const configured: unknown[] = [];
  const settings = new SettingsStore(path.join(dir, 'settings.json'));
  const handlers = createHandlers({
    engine: {
      status: () => ({ wired: true, version: 'test' }),
      detectSites: async () => ({ sites: [], searched: [], warnings: [] }),
      testConnection: async () => ({ ok: true, checkedAt: 'now', message: '' }),
      deploy: async () => ({}),
      listHistory: async () => [],
      rollback: async () => ({}),
      previewPublish: async () => {
        throw new Error('not used');
      },
      resume: async () => ({}),
      pull: async () => {
        throw new Error('not used');
      },
      restorePull: async () => undefined,
      cancelJob: async () => {
        throw new Error('not used');
      },
    },
    targets: new TargetsStore(path.join(dir, 'targets.json'), fakeCipher()),
    settings,
    runs: new RunManager(() => undefined),
    appVersion: '0.7.0',
    platform: 'linux',
    workDir: dir,
    pickFolder: async () => null,
    receiverZip: null,
    pickSaveFile: async () => null,
    setWindowTheme: () => undefined,
    readClipboardText: () => '',
    ...extras,
    updates: { ...extras.updates, configure: (p) => configured.push(p) },
    loginItem: { supported: true, set: async (v) => void loginCalls.push(v) },
    tray: { supported: true, apply: (v) => void trayCalls.push(v) },
    ...over,
  });
  const call = (channel: string, ...args: unknown[]) => handlers[channel]!(...args);
  return { call, loginCalls, trayCalls, configured, settings };
}

describe('settings channels', () => {
  it('saves a preference and applies start at sign-in, the tray and update choices', async () => {
    const h = handlersWith();
    const view = (await h.call(IPC.settingsSet, { launchAtLogin: true, minimizeToTray: true, includePrereleases: false })) as { preferences: Record<string, unknown> };
    expect(view.preferences).toMatchObject({ launchAtLogin: true, minimizeToTray: true, includePrereleases: false });
    expect(h.loginCalls).toEqual([true]);
    expect(h.trayCalls).toEqual([true]);
    expect(h.configured).toHaveLength(1);
    // Saving the same value again doesn't touch the sign-in entry.
    await h.call(IPC.settingsSet, { launchAtLogin: true });
    expect(h.loginCalls).toEqual([true]);
  });

  it('refuses unknown keys, wrong types and features this copy lacks', async () => {
    const h = handlersWith({ loginItem: { supported: false, set: async () => undefined }, tray: { supported: false, apply: () => undefined } });
    await expect(h.call(IPC.settingsSet, { theme: 'neon' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(h.call(IPC.settingsSet, { manualSitePaths: ['/'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(h.call(IPC.settingsSet, { launchAtLogin: true })).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
    await expect(h.call(IPC.settingsSet, { minimizeToTray: true })).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
    expect((await h.settings.get()).preferencesSaved).toBe(false);
  });

  it("doesn't save the change when the sign-in entry can't be written", async () => {
    const h = handlersWith({ loginItem: { supported: true, set: async () => Promise.reject(new Error('read-only folder')) } });
    await expect(h.call(IPC.settingsSet, { launchAtLogin: true })).rejects.toMatchObject({ code: 'LOGIN_ITEM_FAILED' });
    expect((await h.settings.get()).preferences.launchAtLogin).toBe(false);
  });

  it('remembers the selection only while that preference is on, and forgets it when turned off', async () => {
    const h = handlersWith();
    await h.call(IPC.settingsRememberSelection, { siteId: 'site-1', targetId: 'target-1' });
    expect((await h.settings.get()).lastSelection).toEqual({ siteId: 'site-1', targetId: 'target-1' });
    await h.call(IPC.settingsSet, { rememberLastSelection: false });
    expect((await h.settings.get()).lastSelection).toEqual({});
    await h.call(IPC.settingsRememberSelection, { siteId: 'site-2' });
    expect((await h.settings.get()).lastSelection).toEqual({});
  });

  it('refuses a selection with bad ids or extra keys', async () => {
    const h = handlersWith();
    await expect(h.call(IPC.settingsRememberSelection, { siteId: '../x' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(h.call(IPC.settingsRememberSelection, { path: '/etc' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(h.call(IPC.settingsRememberSelection, 'site-1')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('passes update actions to the updater', async () => {
    const calls: string[] = [];
    const state: UpdateState = { currentVersion: '0.7.0', installKind: 'deb', canInstall: true, status: { kind: 'idle' }, installBlocked: false };
    const updates: UpdatesControl = {
      state: () => (calls.push('state'), state),
      check: async () => (calls.push('check'), state),
      download: async () => (calls.push('download'), state),
      cancelDownload: () => (calls.push('cancel'), state),
      install: () => void calls.push('install'),
      configure: () => undefined,
    };
    const h = handlersWith({ updates });
    for (const c of [IPC.updatesState, IPC.updatesCheck, IPC.updatesDownload, IPC.updatesCancel, IPC.updatesInstall]) await h.call(c);
    expect(calls).toEqual(['state', 'check', 'download', 'cancel', 'install']);
  });
});

/* ------------------------------------------------------------------ install kind */

describe('which copies can update themselves', () => {
  const probe = (over: Partial<Parameters<typeof detectUpdateSupport>[0]> = {}) => ({
    platform: 'win32',
    isPackaged: true,
    env: {},
    resourcesPath: '/app/resources',
    exists: (f: string) => f.endsWith('app-update.yml'),
    readText: () => null,
    ...over,
  });

  it('the Windows installer, the AppImage and the .deb can', () => {
    expect(detectUpdateSupport(probe())).toEqual({ installKind: 'nsis', canInstall: true });
    expect(detectUpdateSupport(probe({ platform: 'linux', env: { APPIMAGE: '/home/u/Shipcove.AppImage' } }))).toEqual({ installKind: 'appimage', canInstall: true });
    expect(detectUpdateSupport(probe({ platform: 'linux', readText: (f) => (f.endsWith('package-type') ? 'deb\n' : null) }))).toEqual({ installKind: 'deb', canInstall: true });
  });

  it('a development build, a build without update information, or another package type cannot', () => {
    expect(detectUpdateSupport(probe({ isPackaged: false })).canInstall).toBe(false);
    expect(detectUpdateSupport(probe({ exists: () => false })).canInstall).toBe(false);
    const rpm = detectUpdateSupport(probe({ platform: 'linux', readText: () => 'rpm' }));
    expect(rpm).toMatchObject({ installKind: 'none', canInstall: false });
    expect(rpm.reason).toBeTruthy();
    expect(detectUpdateSupport(probe({ platform: 'darwin' })).canInstall).toBe(false);
  });
});

/* ------------------------------------------------------------------ start at sign-in */

describe('start at sign-in', () => {
  const base = () => {
    const written: Record<string, string> = {};
    const removed: string[] = [];
    const win: unknown[] = [];
    return {
      written,
      removed,
      win,
      deps: {
        platform: 'linux',
        isPackaged: true,
        execPath: '/opt/Shipcove/shipcove',
        env: {} as Record<string, string | undefined>,
        homeDir: '/home/ana',
        setLoginItemSettings: (s: unknown) => void win.push(s),
        writeFile: async (f: string, t: string) => void (written[f] = t),
        removeFile: async (f: string) => void removed.push(f),
      },
    };
  };

  it('writes and removes an XDG autostart entry on Linux', async () => {
    const b = base();
    const item = createLoginItem(b.deps);
    expect(item.supported).toBe(true);
    await item.set(true);
    const file = '/home/ana/.config/autostart/shipcove.desktop';
    expect(b.written[file]).toContain(`Exec="/opt/Shipcove/shipcove" ${LOGIN_ARG}`);
    expect(b.written[file]).toContain('[Desktop Entry]');
    await item.set(false);
    expect(b.removed).toEqual([file]);
  });

  it('starts the AppImage file, not its temporary mount, and honours XDG_CONFIG_HOME', async () => {
    const b = base();
    b.deps.env = { APPIMAGE: '/home/ana/Apps/Shipcove-0.7.0-x86_64.AppImage', XDG_CONFIG_HOME: '/home/ana/.cfg' };
    await createLoginItem(b.deps).set(true);
    expect(b.written['/home/ana/.cfg/autostart/shipcove.desktop']).toContain('Exec="/home/ana/Apps/Shipcove-0.7.0-x86_64.AppImage"');
    expect(autostartFile({ XDG_CONFIG_HOME: 'relative' }, '/home/ana')).toBe('/home/ana/.config/autostart/shipcove.desktop');
  });

  it('quotes awkward paths the way the desktop entry standard asks', () => {
    expect(quoteExec('/opt/My Apps/ship"cove$')).toBe('"/opt/My Apps/ship\\\\"cove\\\\$"');
    expect(quoteExec('/apps/100%')).toBe('"/apps/100%%"');
    expect(() => quoteExec('/apps/x\nExec=evil')).toThrow();
    expect(autostartEntry('/x').split('\n').filter((l) => l.startsWith('Exec='))).toHaveLength(1);
  });

  it('uses the Run key on Windows, with the background argument', async () => {
    const b = base();
    const item = createLoginItem({ ...b.deps, platform: 'win32', execPath: 'C:\\Shipcove\\Shipcove.exe' });
    await item.set(true);
    await item.set(false);
    expect(b.win).toEqual([
      { openAtLogin: true, args: [LOGIN_ARG] },
      { openAtLogin: false, args: [] },
    ]);
  });

  it('is not offered in a development build', () => {
    expect(createLoginItem({ ...base().deps, isPackaged: false }).supported).toBe(false);
  });
});

/* ------------------------------------------------------------------ updater */

interface FakeBackend extends UpdaterBackend {
  progress: (p: { percent: number; transferred: number; total: number; bytesPerSecond: number }) => void;
  error: (e: unknown) => void;
  prerelease: boolean[];
  installs: Array<[boolean, boolean]>;
  cancels: number;
  nextCheck: () => Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string; releaseNotes?: unknown; files?: Array<{ url: string; size?: number }> } } | null>;
  finishDownload: (() => void) | null;
  failDownload: ((e: unknown) => void) | null;
}

function fakeBackend(): FakeBackend {
  let onProgress: (p: never) => void = () => undefined;
  let onError: (e: unknown) => void = () => undefined;
  const b: FakeBackend = {
    prerelease: [],
    installs: [],
    cancels: 0,
    finishDownload: null,
    failDownload: null,
    nextCheck: async () => ({ isUpdateAvailable: false, updateInfo: { version: '0.7.0' } }),
    setAllowPrerelease: (v) => void b.prerelease.push(v),
    checkForUpdates: () => b.nextCheck(),
    downloadUpdate: () =>
      new Promise((resolve, reject) => {
        b.finishDownload = () => resolve(['/tmp/x']);
        b.failDownload = reject;
      }),
    newCancelToken: () => ({
      cancel: () => {
        b.cancels++;
        b.failDownload?.(new Error('cancelled'));
      },
    }),
    quitAndInstall: (s, f) => void b.installs.push([s, f]),
    onProgress: (l) => void (onProgress = l as never),
    onError: (l) => void (onError = l),
    progress: (p) => onProgress(p as never),
    error: (e) => onError(e),
  };
  return b;
}

function service(opts: { kind?: 'nsis' | 'deb' | 'none'; running?: () => boolean } = {}) {
  const backend = fakeBackend();
  const sent: UpdateState[] = [];
  let quitting = false;
  const kind = opts.kind ?? 'nsis';
  const svc = new UpdateService({
    support: kind === 'none' ? { installKind: 'none', canInstall: false, reason: 'dev build' } : { installKind: kind, canInstall: true },
    currentVersion: '0.6.1',
    backend: () => backend,
    isRunActive: opts.running ?? (() => false),
    send: (s) => void sent.push(s),
    beforeInstall: () => void (quitting = true),
    now: () => new Date('2026-12-19T12:00:00Z'),
  });
  return { svc, backend, sent, quitting: () => quitting };
}

const AVAILABLE = {
  isUpdateAvailable: true,
  updateInfo: {
    version: '0.7.0',
    releaseDate: '2026-12-20T10:00:00Z',
    releaseNotes: '<h2>New</h2><ul><li>Settings &amp; updates</li></ul><script>alert(1)</script>',
    files: [
      { url: 'Shipcove-Setup-0.7.0.exe', size: 123_000_000 },
      { url: 'Shipcove-0.7.0-amd64.deb', size: 99_000_000 },
    ],
  },
};

describe('app updates', () => {
  it('finds a new version and downloads nothing until asked', async () => {
    const { svc, backend } = service();
    backend.nextCheck = async () => AVAILABLE;
    const state = await svc.check();
    expect(state.status).toMatchObject({ kind: 'available', release: { version: '0.7.0', size: 123_000_000, url: 'https://github.com/sayandey18/shipcove/releases/tag/v0.7.0' } });
    if (state.status.kind === 'available') {
      expect(state.status.release.notes).toContain('• Settings & updates');
      expect(state.status.release.notes).not.toContain('alert');
    }
    expect(backend.finishDownload).toBeNull();
    expect(state.lastCheckedAt).toBe('2026-12-19T12:00:00.000Z');
  });

  it('picks the file size of the package this install would download', async () => {
    const { svc, backend } = service({ kind: 'deb' });
    backend.nextCheck = async () => AVAILABLE;
    const s = await svc.check();
    expect(s.status.kind === 'available' && s.status.release.size).toBe(99_000_000);
  });

  it('says up to date, or no release found, without calling it an error', async () => {
    const a = service();
    expect((await a.svc.check()).status).toEqual({ kind: 'up-to-date', checkedAt: '2026-12-19T12:00:00.000Z' });
    const b = service();
    b.backend.nextCheck = async () => Promise.reject(new Error('Cannot find latest.yml in the latest release artifacts (https://github.com/x/y/releases/download/v0.6.1/latest.yml): HttpError: 404'));
    expect((await b.svc.check()).status.kind).toBe('no-release');
    const c = service();
    c.backend.nextCheck = async () => null;
    expect((await c.svc.check()).status.kind).toBe('no-release');
  });

  it('reports a network failure with what to do', async () => {
    const { svc, backend } = service();
    backend.nextCheck = async () => Promise.reject(Object.assign(new Error('getaddrinfo ENOTFOUND github.com'), { code: 'ENOTFOUND' }));
    const s = await svc.check();
    expect(s.status).toMatchObject({ kind: 'error', during: 'check', code: 'UPDATE_NETWORK' });
    expect(s.status.kind === 'error' && s.status.hint).toMatch(/internet connection/);
  });

  it('shows download progress, then ready to install', async () => {
    const { svc, backend, sent } = service();
    backend.nextCheck = async () => AVAILABLE;
    await svc.check();
    const done = svc.download();
    await Promise.resolve();
    expect(svc.state().status.kind).toBe('downloading');
    backend.progress({ percent: 46.4, transferred: 57, total: 123, bytesPerSecond: 4 });
    const s = svc.state().status;
    expect(s.kind === 'downloading' && s.progress.percent).toBe(46.4);
    backend.finishDownload!();
    expect((await done).status.kind).toBe('downloaded');
    expect(sent.some((x) => x.status.kind === 'downloading')).toBe(true);
  });

  it('goes back to "available" when the download is cancelled', async () => {
    const { svc, backend } = service();
    backend.nextCheck = async () => AVAILABLE;
    await svc.check();
    const done = svc.download();
    await Promise.resolve();
    svc.cancelDownload();
    expect(backend.cancels).toBe(1);
    expect((await done).status.kind).toBe('available');
  });

  it('keeps the release so a failed download can be tried again', async () => {
    const { svc, backend } = service();
    backend.nextCheck = async () => AVAILABLE;
    await svc.check();
    const done = svc.download();
    await Promise.resolve();
    backend.failDownload!(new Error('sha512 checksum mismatch, expected abc, got def'));
    const s = (await done).status;
    expect(s).toMatchObject({ kind: 'error', during: 'download', code: 'UPDATE_CHECKSUM', release: { version: '0.7.0' } });
    const again = svc.download();
    await Promise.resolve();
    backend.finishDownload!();
    expect((await again).status.kind).toBe('downloaded');
  });

  it("refuses to download before an update was found, and won't install before it is downloaded", async () => {
    const { svc } = service();
    await expect(svc.download()).rejects.toMatchObject({ code: 'UPDATE_NOT_AVAILABLE' });
    expect(() => svc.install()).toThrow(expect.objectContaining({ code: 'UPDATE_NOT_READY' }));
  });

  it('never restarts while a publish or rollback is running', async () => {
    let running = true;
    const { svc, backend, quitting } = service({ running: () => running });
    backend.nextCheck = async () => AVAILABLE;
    await svc.check();
    const done = svc.download();
    await Promise.resolve();
    backend.finishDownload!();
    await done;
    expect(svc.state().installBlocked).toBe(true);
    expect(() => svc.install()).toThrow(expect.objectContaining({ code: 'RUN_IN_PROGRESS' }));
    expect(backend.installs).toEqual([]);
    running = false;
    svc.install();
    expect(backend.installs).toEqual([[true, true]]);
    expect(quitting()).toBe(true);
  });

  it('reports a failed install and keeps the downloaded release', async () => {
    const { svc, backend } = service({ kind: 'deb' });
    backend.nextCheck = async () => AVAILABLE;
    await svc.check();
    const done = svc.download();
    await Promise.resolve();
    backend.finishDownload!();
    await done;
    svc.install();
    backend.error(new Error('pkexec: Request dismissed'));
    expect(svc.state().status).toMatchObject({ kind: 'error', during: 'install', code: 'UPDATE_INSTALL_FAILED' });
  });

  it('passes the test-release choice on, and checks on a schedule only while automatic checks are on', async () => {
    vi.useFakeTimers();
    const backend = fakeBackend();
    let checks = 0;
    backend.nextCheck = async () => {
      checks++;
      return { isUpdateAvailable: false, updateInfo: { version: '0.6.1' } };
    };
    const svc = new UpdateService({
      support: { installKind: 'nsis', canInstall: true },
      currentVersion: '0.6.1',
      backend: () => backend,
      isRunActive: () => false,
      send: () => undefined,
      firstCheckDelayMs: 1000,
      checkIntervalMs: 60_000,
    });
    svc.configure({ autoCheckUpdates: true, includePrereleases: false });
    expect(backend.prerelease).toEqual([false]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(checks).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(checks).toBe(2);
    svc.configure({ autoCheckUpdates: false, includePrereleases: true });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(checks).toBe(2);
    svc.dispose();
  });

  it("never checks or creates the updater in a copy that can't update itself", async () => {
    let made = 0;
    const svc = new UpdateService({
      support: { installKind: 'none', canInstall: false, reason: 'dev build' },
      currentVersion: '0.6.1',
      backend: () => (made++, fakeBackend()),
      isRunActive: () => false,
      send: () => undefined,
    });
    svc.configure({ autoCheckUpdates: true, includePrereleases: true });
    await expect(svc.check()).rejects.toMatchObject({ code: 'UPDATE_UNSUPPORTED' });
    expect(made).toBe(0);
    expect(svc.state()).toMatchObject({ canInstall: false, unsupportedReason: 'dev build' });
    svc.dispose();
  });

  it('classifies other errors without showing raw messages', () => {
    expect(classifyUpdateError(new Error('HttpError: 403 Forbidden rate limit exceeded'), 'check').code).toBe('UPDATE_RATE_LIMITED');
    const other = classifyUpdateError(new Error('something odd at /tmp/x'), 'download');
    expect(other).toMatchObject({ code: 'UPDATE_DOWNLOAD_FAILED', noRelease: false });
    expect(other.message + (other.hint ?? '')).not.toContain('/tmp/x');
  });
});

describe('release notes', () => {
  it('turns GitHub HTML into plain text and never keeps markup', () => {
    const text = releaseNotesToText('<h2>Fixed</h2><p>Publishing &lt;b&gt; works</p><ul><li>One</li><li>Two</li></ul><img src=x onerror=alert(1)>');
    expect(text).toBe('Fixed\nPublishing <b> works\n\n• One\n• Two');
    expect(releaseNotesToText([{ version: '1', note: '<p>A</p>' }, { version: '2', note: null }])).toBe('A');
    expect(releaseNotesToText(null)).toBe('');
    expect(releaseNotesToText('<p>Hi</p><scr<script>x</script>ipt>alert(1)</script>')).not.toMatch(/<script/i);
    expect(releaseNotesToText('x'.repeat(10_000), 100)).toHaveLength(101);
  });
});
