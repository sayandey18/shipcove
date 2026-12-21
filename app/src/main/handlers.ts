import { promises as fs } from 'node:fs';
import path from 'node:path';
import { AppError, registerSecret, toErrorPayload } from './errors';
import { isPlainObject, isValidId, LIMITS } from '../shared/validation';
import type { AppInfo, ClipboardConnection, DetectResult, SettingsView, WindowTheme } from '../shared/ipc';
import { parsePreferenceChange, type Preferences } from '../shared/preferences';
import type { UpdateState } from '../shared/updates';
import { IPC } from '../shared/ipc';
import { KEEP_GROUP_INFO, PUBLISH_SCOPES, type ConnectionResult, type DeployOptions, type KeepGroupId, type PublishScope, type RunKind, type StudioSite, type TargetInput } from '../shared/types';
import type { EngineAdapter, TargetCredentials } from './engine/adapter';
import type { RunManager } from './run-manager';
import { logFileName, logFileText, MAX_LOG_CHARS } from './log-file';
import { sanitizeSelection, withExcludeRules, withPublishChoice, type SettingsStore } from './settings-store';
import { cleanRule, MAX_EXCLUDE_RULES, toEnginePatterns } from '../shared/exclusions';
import type { LoginItem } from './login-item';
import type { TargetsStore } from './targets-store';
import type { LiveTreeStore } from './live-tree-store';

export interface HandlerDeps {
  engine: EngineAdapter;
  targets: TargetsStore;
  settings: SettingsStore;
  runs: RunManager;
  appVersion: string;
  platform: string;
  workDir: string;
  /** What the last publish put on each target, so the next one sends only changed files. */
  liveTrees?: LiveTreeStore;
  /** Where a pull keeps its copy of the Studio site from before; pulling is off without it. */
  pullBackupRoot?: string;
  /** Opens a native folder picker; null when cancelled. */
  pickFolder: () => Promise<string | null>;
  /** The receiver plugin ZIP the installer ships, if this build has one. */
  receiverZip: string | null;
  /** Opens a native save dialog; null when cancelled. */
  pickSaveFile: (defaultName: string) => Promise<string | null>;
  /** Opens a native save dialog for an activity log; null when cancelled. Missing where saving isn't possible. */
  pickLogFile?: (defaultName: string) => Promise<string | null>;
  /** Colours the window's title bar for the app's light or dark theme. */
  setWindowTheme: (theme: WindowTheme) => void;
  /** The clipboard's plain text. */
  readClipboardText: () => string | Promise<string>;
  /** App updates (main/updater.ts). */
  updates: UpdatesControl;
  /** Start at sign-in (main/login-item.ts). */
  loginItem: LoginItem;
  /** Whether this system can show a tray icon, and turning the tray on or off. */
  tray: { supported: boolean; apply: (enabled: boolean) => void };
  /** Shown on the About tab. */
  electronVersion?: string;
  arch?: string;
  osVersion?: string;
}

/** What the handlers need from UpdateService. */
export interface UpdatesControl {
  state(): UpdateState;
  check(): Promise<UpdateState>;
  download(): Promise<UpdateState>;
  cancelDownload(): UpdateState;
  install(): void;
  configure(prefs: Pick<Preferences, 'autoCheckUpdates' | 'includePrereleases'>): void;
}

type Handler = (...args: unknown[]) => Promise<unknown>;

/**
 * Every IPC handler, as plain functions so they can be tested without Electron.
 * Arguments come from the renderer and are treated as untrusted: each handler
 * checks types and sizes before using them.
 */
export function createHandlers(deps: HandlerDeps): Record<string, Handler> {
  /** Sites from the last detection, so deploy takes an id and never a path from the renderer. */
  const knownSites = new Map<string, StudioSite>();

  const detect = async (): Promise<DetectResult> => {
    const { manualSitePaths } = await deps.settings.get();
    const result = await deps.engine.detectSites({ extraPaths: manualSitePaths });
    knownSites.clear();
    for (const site of result.sites) knownSites.set(site.id, site);
    return { ...result, manualPaths: manualSitePaths };
  };

  /** Decrypts a target's secret for the duration of one engine call. */
  const withCredentials = async <T>(targetId: string, use: (c: TargetCredentials) => Promise<T>): Promise<T> => {
    const creds = await deps.targets.credentials(targetId);
    const forget = registerSecret(creds.secret);
    try {
      return await use(creds);
    } catch (error) {
      // Redact while the secret is still registered; after `forget` it no longer would be.
      if ((error as { name?: string })?.name === 'AbortError') throw error;
      const p = toErrorPayload(error);
      throw new AppError(p.code, p.message, p.hint, p.step);
    } finally {
      forget();
    }
  };

  /** A site's "Don't publish" list as the engine's patterns. */
  const excludePatternsFor = async (siteId: string): Promise<string[]> => toEnginePatterns((await deps.settings.get()).excludeRules[siteId] ?? []);

  const knownSite = (siteId: string): StudioSite => {
    const site = knownSites.get(siteId);
    if (!site) throw new AppError('SITE_NOT_FOUND', 'That site is no longer in the list. Refresh the sites and pick it again.');
    return site;
  };

  const settingsView = async (): Promise<SettingsView> => {
    const s = await deps.settings.get();
    return {
      preferences: s.preferences,
      preferencesSaved: s.preferencesSaved,
      lastSelection: s.lastSelection,
      supports: { launchAtLogin: deps.loginItem.supported, tray: deps.tray.supported },
    };
  };

  return {
    [IPC.appInfo]: async (): Promise<AppInfo> => ({
      version: deps.appVersion,
      platform: deps.platform,
      ...(deps.electronVersion ? { electronVersion: deps.electronVersion } : {}),
      ...(deps.arch ? { arch: deps.arch } : {}),
      ...(deps.osVersion ? { osVersion: deps.osVersion } : {}),
      engine: deps.engine.status(),
      storage: await deps.targets.storageStatus(),
    }),

    [IPC.sitesDetect]: async () => detect(),

    [IPC.sitesAddPath]: async (rawPath) => {
      const folder = await checkFolder(rawPath);
      await deps.settings.update((s) => ({
        ...s,
        manualSitePaths: s.manualSitePaths.includes(folder) ? s.manualSitePaths : [...s.manualSitePaths, folder],
      }));
      return detect();
    },

    [IPC.sitesRemovePath]: async (rawPath) => {
      const p = stringArg(rawPath, 'path', LIMITS.pathMax);
      await deps.settings.update((s) => ({ ...s, manualSitePaths: s.manualSitePaths.filter((x) => x !== p) }));
      return detect();
    },

    [IPC.sitesPickFolder]: async () => deps.pickFolder(),

    [IPC.sitesExcludeRules]: async (rawSite) => {
      const siteId = idArg(rawSite);
      return (await deps.settings.get()).excludeRules[siteId] ?? [];
    },

    [IPC.sitesSetExcludeRules]: async (rawSite, rawRules) => {
      const siteId = idArg(rawSite);
      knownSite(siteId);
      const rules = excludeRulesArg(rawRules);
      await deps.settings.update((s) => ({ ...s, excludeRules: withExcludeRules(s.excludeRules, siteId, rules) }));
      return rules;
    },

    [IPC.targetsList]: async () => deps.targets.list(),

    [IPC.targetsCreate]: async (input) => deps.targets.create(targetInputArg(input)),

    [IPC.targetsUpdate]: async (id, input) => {
      const targetId = idArg(id);
      if (deps.runs.current()?.targetId === targetId)
        throw new AppError('RUN_IN_PROGRESS', "This target can't be edited while a publish or rollback is running on it.");
      return deps.targets.update(targetId, targetInputArg(input));
    },

    [IPC.targetsDelete]: async (id) => {
      const targetId = idArg(id);
      if (deps.runs.current()?.targetId === targetId)
        throw new AppError('RUN_IN_PROGRESS', "This target can't be removed while a publish or rollback is running on it.");
      await deps.targets.remove(targetId);
      await deps.liveTrees?.forget(targetId).catch(() => undefined);
      await deps.settings.update((s) => ({ ...s, publishChoices: withPublishChoice(s.publishChoices, targetId, null) })).catch(() => undefined);
      return true;
    },

    [IPC.targetsTest]: async (id) => {
      const targetId = idArg(id);
      let result: ConnectionResult;
      try {
        result = await withCredentials(targetId, (c) => deps.engine.testConnection(c, AbortSignal.timeout(30_000)));
      } catch (error) {
        // Remember the failure too, so the list never shows an older success.
        const payload = toErrorPayload(error);
        await deps.targets
          .recordConnection(targetId, { ok: false, checkedAt: new Date().toISOString(), message: payload.message })
          .catch(() => undefined);
        throw error;
      }
      await deps.targets.recordConnection(targetId, result);
      return result;
    },

    [IPC.deployStart]: async (siteId, targetId, options) => {
      const sid = idArg(siteId);
      const tid = idArg(targetId);
      const opts = deployOptionsArg(options);
      const site = knownSite(sid);
      await deps.targets.get(tid); // fails early if the target is gone
      // Read from this computer's settings, never from the page.
      const excludePatterns = await excludePatternsFor(sid);
      // The database steps are left out of a files-only run's step list.
      const scope = opts.scope && opts.scope !== 'full' ? { scope: opts.scope } : {};
      const { sendChangedFilesOnly } = (await deps.settings.get()).preferences;
      // A database-only publish sends no files, but the engine still carries the tree over for the next publish.
      const liveTree = sendChangedFilesOnly ? await deps.liveTrees?.get(tid, sid) : undefined;
      return deps.runs.start(
        'deploy',
        tid,
        sid,
        async (onEvent, signal) => {
          const outcome = await withCredentials(tid, (target) =>
            deps.engine.deploy(
              { site, target, options: opts, ...(excludePatterns.length ? { excludePatterns } : {}), workDir: deps.workDir, ...(liveTree ? { liveTree } : {}) },
              onEvent,
              signal,
            ),
          );
          // Remember what is live now for the next publish; a failure here only means the next one sends everything.
          if (outcome.liveTree) await deps.liveTrees?.set(tid, sid, outcome.liveTree).catch(() => undefined);
          return outcome;
        },
        scope,
      );
    },

    [IPC.publishPreview]: async (siteId) => {
      const site = knownSite(idArg(siteId));
      const excludePatterns = await excludePatternsFor(site.id);
      return deps.engine.previewPublish(site, AbortSignal.timeout(120_000), excludePatterns.length ? excludePatterns : undefined);
    },

    [IPC.runCancel]: async (runId) => {
      deps.runs.cancel(idArg(runId));
      return true;
    },

    [IPC.historyList]: async (targetId) => {
      const tid = idArg(targetId);
      return withCredentials(tid, (c) => deps.engine.listHistory(c, AbortSignal.timeout(30_000)));
    },

    [IPC.pluginSaveZip]: async () => {
      const source = deps.receiverZip;
      if (!source || !(await fs.stat(source).then((s) => s.isFile(), () => false)))
        throw new AppError(
          'PLUGIN_ZIP_MISSING',
          "This build doesn't include the receiver plugin ZIP.",
          'The installed app bundles it (Windows installer, Linux .deb or AppImage). In a development build, make it with installer/scripts/build-plugin-zip.sh.',
        );
      const dest = await deps.pickSaveFile('shipcove-receiver.zip');
      if (!dest) return null;
      await fs.copyFile(source, dest);
      return dest;
    },

    [IPC.logSave]: async (rawLines, rawKind, rawStartedAt) => {
      if (typeof rawLines !== 'string' || rawLines.length > MAX_LOG_CHARS) throw new AppError('INVALID_INPUT', 'Invalid log.');
      if (rawKind !== 'deploy' && rawKind !== 'rollback') throw new AppError('INVALID_INPUT', 'Invalid log.');
      if (typeof rawStartedAt !== 'string' || rawStartedAt.length > 40 || Number.isNaN(Date.parse(rawStartedAt))) throw new AppError('INVALID_INPUT', 'Invalid log.');
      if (!deps.pickLogFile) throw new AppError('UNSUPPORTED', "The log can't be saved from here.", 'Use Copy the log instead.');
      const dest = await deps.pickLogFile(logFileName(rawKind, rawStartedAt));
      if (!dest) return null;
      const text = logFileText({
        lines: rawLines,
        kind: rawKind,
        startedAt: rawStartedAt,
        appVersion: deps.appVersion,
        platform: deps.platform,
        ...(deps.arch ? { arch: deps.arch } : {}),
        ...(deps.osVersion ? { osVersion: deps.osVersion } : {}),
      });
      try {
        await fs.writeFile(dest, text, 'utf8');
      } catch (error) {
        throw new AppError('LOG_SAVE_FAILED', "Couldn't save the log there.", `Pick another folder. (${(error as NodeJS.ErrnoException).code ?? 'error'})`);
      }
      return dest;
    },

    [IPC.windowSetTheme]: async (theme) => {
      if (theme !== 'light' && theme !== 'dark') throw new AppError('INVALID_INPUT', 'Invalid theme.');
      deps.setWindowTheme(theme);
      return true;
    },

    [IPC.clipboardReadConnection]: async (): Promise<ClipboardConnection> => {
      const text = (await deps.readClipboardText()).trim();
      if (!text) return { status: 'empty' };
      // Only a connection string crosses to the page; anything else on the clipboard stays here.
      if (!text.startsWith('shipcove1.') || text.length > 4096) return { status: 'other' };
      return { status: 'found', text };
    },

    [IPC.settingsGet]: async () => settingsView(),

    [IPC.settingsSet]: async (raw) => {
      const change = parsePreferenceChange(raw);
      if (!change) throw new AppError('INVALID_INPUT', 'Invalid settings.');
      if (change.launchAtLogin && !deps.loginItem.supported)
        throw new AppError('NOT_SUPPORTED', 'Starting Shipcove at sign-in isn’t available in this copy of Shipcove.');
      if (change.minimizeToTray && !deps.tray.supported)
        throw new AppError('NOT_SUPPORTED', 'This system can’t show Shipcove in the tray.');
      const before = (await deps.settings.get()).preferences;
      if (change.launchAtLogin !== undefined && change.launchAtLogin !== before.launchAtLogin) {
        try {
          await deps.loginItem.set(change.launchAtLogin);
        } catch (error) {
          throw new AppError(
            'LOGIN_ITEM_FAILED',
            change.launchAtLogin ? 'Couldn’t set Shipcove to start when you sign in.' : 'Couldn’t stop Shipcove from starting when you sign in.',
            error instanceof Error ? error.message : undefined,
          );
        }
      }
      const saved = await deps.settings.update((s) => ({
        ...s,
        preferences: { ...s.preferences, ...change },
        preferencesSaved: true,
        // Turning "remember" off forgets the last choice too.
        lastSelection: change.rememberLastSelection === false ? {} : s.lastSelection,
      }));
      if (change.minimizeToTray !== undefined) deps.tray.apply(saved.preferences.minimizeToTray);
      if (change.autoCheckUpdates !== undefined || change.includePrereleases !== undefined) deps.updates.configure(saved.preferences);
      return settingsView();
    },

    [IPC.settingsPublishChoices]: async (raw) => {
      const targetId = idArg(raw);
      return (await deps.settings.get()).publishChoices[targetId] ?? null;
    },

    [IPC.settingsRememberPublishChoices]: async (rawTarget, rawChoice) => {
      const targetId = idArg(rawTarget);
      const choice = deployOptionsArg(rawChoice);
      await deps.targets.get(targetId); // only for a saved target host
      await deps.settings.update((s) => ({ ...s, publishChoices: withPublishChoice(s.publishChoices, targetId, choice) }));
      return true;
    },

    [IPC.settingsRememberSelection]: async (raw) => {
      if (!isPlainObject(raw)) throw new AppError('INVALID_INPUT', 'Invalid selection.');
      for (const key of Object.keys(raw))
        if ((key !== 'siteId' && key !== 'targetId') || (raw[key] !== undefined && !isValidId(raw[key])))
          throw new AppError('INVALID_INPUT', 'Invalid selection.');
      const selection = sanitizeSelection(raw);
      const current = await deps.settings.get();
      if (!current.preferences.rememberLastSelection) return true;
      if (current.lastSelection.siteId === selection.siteId && current.lastSelection.targetId === selection.targetId) return true;
      await deps.settings.update((s) => ({ ...s, lastSelection: selection }));
      return true;
    },

    [IPC.updatesState]: async () => deps.updates.state(),
    [IPC.updatesCheck]: async () => deps.updates.check(),
    [IPC.updatesDownload]: async () => deps.updates.download(),
    [IPC.updatesCancel]: async () => deps.updates.cancelDownload(),
    [IPC.updatesInstall]: async () => {
      deps.updates.install();
      return true;
    },

    [IPC.rollbackStart]: async (targetId, deploymentId) => {
      const tid = idArg(targetId);
      const did = idArg(deploymentId);
      await deps.targets.get(tid);
      return deps.runs.start('rollback', tid, undefined, (onEvent, signal) =>
        withCredentials(tid, (target) =>
          deps.engine.rollback({ target, deploymentId: did, workDir: deps.workDir }, onEvent, signal).finally(() => deps.liveTrees?.forget(tid).catch(() => undefined)),
        ),
      );
    },

    [IPC.pullStart]: async (siteId, targetId, options) => {
      const sid = idArg(siteId);
      const tid = idArg(targetId);
      const opts = pullOptionsArg(options);
      const site = knownSite(sid);
      if (site.database !== 'sqlite') throw new AppError('NOT_SUPPORTED', 'Pulling works with Studio sites that use SQLite.');
      await deps.targets.get(tid);
      const root = deps.pullBackupRoot;
      if (!root) throw new AppError('NOT_SUPPORTED', 'Pulling a live site isn’t available in this copy of Shipcove.');
      return deps.runs.start('pull', tid, sid, async (onEvent, signal) => {
        const outcome = await withCredentials(tid, (target) =>
          deps.engine.pull({ site, target, uploads: opts.uploads, backupRoot: root, workDir: deps.workDir }, onEvent, signal),
        );
        // Keep only the newest copy of each site: copies are whole sites, and Undo puts back the last one.
        const previous = (await deps.settings.get()).pulls[sid];
        const folder = path.basename(outcome.backupDir);
        if (path.join(root, folder) !== path.resolve(outcome.backupDir)) throw new AppError('PULL_FAILED', 'The copy of the Studio site was not kept where expected.');
        await deps.settings.update((s) => ({ ...s, pulls: { ...s.pulls, [sid]: { folder, at: new Date().toISOString(), sourceUrl: outcome.sourceUrl } } }));
        if (previous && previous.folder !== folder) await fs.rm(path.join(root, previous.folder), { recursive: true, force: true }).catch(() => undefined);
        // The run's server job is the export, as a publish's is its deployment.
        return { deploymentId: outcome.exportId };
      });
    },

    [IPC.pullUndoInfo]: async (siteId) => {
      const record = (await deps.settings.get()).pulls[idArg(siteId)];
      return record ? { at: record.at, sourceUrl: record.sourceUrl } : null;
    },

    [IPC.pullUndo]: async (siteId) => {
      const sid = idArg(siteId);
      if (deps.runs.current()) throw new AppError('RUN_IN_PROGRESS', 'Wait for the running publish, rollback or pull to finish first.');
      const record = (await deps.settings.get()).pulls[sid];
      if (!record || !deps.pullBackupRoot) throw new AppError('BACKUP_GONE', 'There is no pull to undo for this site.');
      await deps.engine.restorePull(path.join(deps.pullBackupRoot, record.folder));
      // The copy stays on disk until the next pull replaces it, but Undo is done.
      await deps.settings.update((s) => {
        const pulls = { ...s.pulls };
        delete pulls[sid];
        return { ...s, pulls };
      });
      await fs.rm(path.join(deps.pullBackupRoot, record.folder), { recursive: true, force: true }).catch(() => undefined);
      return true;
    },

    [IPC.jobResume]: async (targetId, jobId, kind) => {
      const tid = idArg(targetId);
      const jid = idArg(jobId);
      const runKind = runKindArg(kind);
      await deps.targets.get(tid);
      return deps.runs.start(
        runKind,
        tid,
        undefined,
        (onEvent, signal) =>
          withCredentials(tid, (target) =>
            deps.engine.resume({ target, deploymentId: jid, workDir: deps.workDir }, onEvent, signal).finally(() => deps.liveTrees?.forget(tid).catch(() => undefined)),
          ),
        { resumes: jid },
      );
    },

    [IPC.jobCancel]: async (targetId, jobId) => {
      const tid = idArg(targetId);
      const jid = idArg(jobId);
      // The job this app is running right now is stopped with the run's own Stop button.
      if (deps.runs.current()?.targetId === tid)
        throw new AppError('RUN_IN_PROGRESS', 'A publish or rollback is running on this site. Stop it first, or wait for it to finish.');
      return withCredentials(tid, (c) => deps.engine.cancelJob(c, jid, AbortSignal.timeout(30_000)));
    },
  };
}

function pullOptionsArg(value: unknown): { uploads: boolean } {
  if (!isPlainObject(value) || typeof value.uploads !== 'boolean' || Object.keys(value).length !== 1) throw new AppError('INVALID_INPUT', 'Invalid pull options.');
  return { uploads: value.uploads };
}

function runKindArg(value: unknown): RunKind {
  if (value !== 'deploy' && value !== 'rollback') throw new AppError('INVALID_INPUT', 'Invalid job kind.');
  return value;
}

function stringArg(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max)
    throw new AppError('INVALID_INPUT', `Invalid ${name}.`);
  return value;
}

function idArg(value: unknown): string {
  if (!isValidId(value)) throw new AppError('INVALID_INPUT', 'Invalid id.');
  return value;
}

/** A "Don't publish" list from the page: strings only, every one usable, within the limits. */
function excludeRulesArg(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_EXCLUDE_RULES) throw new AppError('INVALID_INPUT', `Keep the list to ${MAX_EXCLUDE_RULES} rules or fewer.`);
  const rules: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw new AppError('INVALID_INPUT', 'Invalid rule.');
    const result = cleanRule(raw);
    if ('problem' in result) throw new AppError('INVALID_INPUT', `“${raw.slice(0, 80)}”: ${result.problem}`);
    if (!rules.includes(result.rule)) rules.push(result.rule);
  }
  return rules;
}

function deployOptionsArg(value: unknown): DeployOptions {
  if (!value || typeof value !== 'object') throw new AppError('INVALID_INPUT', 'Invalid publish options.');
  const v = value as Record<string, unknown>;
  if (typeof v.preserveUsers !== 'boolean') throw new AppError('INVALID_INPUT', 'Invalid publish options.');
  if (v.scope !== undefined && !PUBLISH_SCOPES.includes(v.scope as PublishScope)) throw new AppError('INVALID_INPUT', 'Invalid publish options.');
  const scope: Pick<DeployOptions, 'scope'> = v.scope === 'files' || v.scope === 'database' ? { scope: v.scope } : {};
  if (scope.scope === 'files' && Array.isArray(v.keepData) && v.keepData.length > 0)
    throw new AppError('INVALID_INPUT', 'A files-only publish leaves the live database as it is, so there is no live data to keep.');
  if (v.keepData === undefined) return { ...scope, preserveUsers: v.preserveUsers };
  const known = Object.keys(KEEP_GROUP_INFO);
  if (!Array.isArray(v.keepData) || v.keepData.length > known.length || !v.keepData.every((x) => typeof x === 'string' && known.includes(x)))
    throw new AppError('INVALID_INPUT', 'Invalid publish options.');
  const keepData = [...new Set(v.keepData as KeepGroupId[])];
  if (!v.preserveUsers && keepData.some((g) => KEEP_GROUP_INFO[g].needsUsers))
    throw new AppError('INVALID_INPUT', "Keeping orders from the live site also needs \"Keep production's user accounts\".");
  return { ...scope, preserveUsers: v.preserveUsers, ...(keepData.length ? { keepData } : {}) };
}

function targetInputArg(value: unknown): TargetInput {
  if (!value || typeof value !== 'object') throw new AppError('INVALID_INPUT', 'Invalid target.');
  const v = value as Record<string, unknown>;
  const str = (k: string, max: number, optional = false) => {
    const x = v[k];
    if (x === undefined && optional) return undefined;
    if (typeof x !== 'string' || x.length > max) throw new AppError('INVALID_INPUT', `Invalid ${k}.`);
    return x;
  };
  const secret = str('secret', LIMITS.secretMax, true);
  return {
    name: str('name', LIMITS.nameMax * 2)!,
    productionUrl: str('productionUrl', 2048)!,
    keyId: str('keyId', LIMITS.keyIdMax * 2)!,
    ...(secret !== undefined ? { secret } : {}),
  };
}

async function checkFolder(raw: unknown): Promise<string> {
  const p = stringArg(raw, 'folder', LIMITS.pathMax);
  if (!path.isAbsolute(p)) throw new AppError('INVALID_INPUT', 'Use the full path of the site folder.');
  const resolved = path.resolve(p);
  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new AppError('PATH_NOT_FOUND', `This folder doesn't exist or can't be read: ${resolved}`);
  }
  if (!stat.isDirectory()) throw new AppError('INVALID_INPUT', 'That path is a file, not a folder.');
  return resolved;
}
