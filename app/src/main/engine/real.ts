import { createHash } from 'node:crypto';
import * as engine from '@shipcove/engine';
import type {
  ConnectionResult,
  EngineStatus,
  HistoryEntry,
  PublishPreview,
  StudioSite,
} from '../../shared/types';
import { PREVIEW_SKIPPED_MAX } from '../../shared/types';
import { AppError } from '../errors';
import type {
  DeployOutcome,
  DeployRequest,
  DetectOptions,
  DetectOutcome,
  EngineAdapter,
  EventSink,
  PullOutcome,
  PullRequest,
  ResumeRequest,
  RollbackRequest,
  TargetCredentials,
} from './adapter';

/** The parts of @shipcove/engine this adapter uses. Tests pass a fake. */
export type EngineModule = Pick<
  typeof engine,
  | 'ENGINE_VERSION'
  | 'detectStudioSites'
  | 'inspectSite'
  | 'connect'
  | 'deploy'
  | 'previewPackage'
  | 'keepGroupsFor'
  | 'keepTablesFor'
  | 'rollback'
  | 'resume'
  | 'cancelDeployment'
  | 'history'
  | 'isShipcoveError'
  | 'DEPLOYIGNORE_REASON'
  | 'USER_EXCLUDED_REASON'
  | 'liveTreeFromJson'
  | 'liveTreeToJson'
  | 'pullSite'
  | 'restorePull'
>;

type EngineEventIn = engine.EngineEvent;
type Phase = engine.Phase;
type Job = engine.Job;

/** Local engine phases, grouped into the three steps the app shows before the server takes over. */
const PHASE_GROUP: Partial<Record<Phase, 'export' | 'package' | 'upload'>> = {
  detect: 'export',
  'export-db': 'export',
  'collect-files': 'export',
  'build-package': 'package',
  'verify-package': 'package',
  init: 'upload',
  upload: 'upload',
  finalize: 'upload',
};

/** The phase whose "done" ends each group. */
const GROUP_END: Record<'export' | 'package' | 'upload', Phase> = {
  export: 'collect-files',
  package: 'verify-package',
  upload: 'finalize',
};

const GROUP_ORDER = ['export', 'package', 'upload'] as const;

/** Plain-words advice per engine error code, shown under the error message. */
const HINTS: Record<string, string> = {
  STUDIO_NOT_FOUND: 'Open WordPress Studio once so it writes its site list, or add the site folder by hand on the Studio sites screen.',
  STUDIO_CONFIG_INVALID: "WordPress Studio's site list could not be read. Open Studio once, then refresh.",
  SITE_NOT_FOUND: 'The site folder is gone. Refresh the Studio sites list and pick the site again.',
  SITE_INVALID: 'Pick the folder that holds wp-config.php and wp-content.',
  STUDIO_CLI_NOT_FOUND: 'Install or update WordPress Studio, then try again.',
  EXPORT_FAILED: 'Make sure the site runs in WordPress Studio, then try again. The log has the details.',
  DB_UNSUPPORTED: 'This site\'s database type is not supported for publishing.',
  DB_CONVERSION_FAILED: 'The local database could not be converted for MySQL. The log names the table that failed.',
  PACKAGE_TOO_LARGE: "Remove large files from wp-content (old backups, videos) or add them to the site's Don't publish list on Studio sites, or raise the upload limit on the live site.",
  PACKAGE_INVALID: 'The package failed its safety checks. The log says which file.',
  CONFIG_INVALID: 'Check the target settings.',
  INSECURE_URL: 'The live site address must start with https://.',
  NETWORK: 'Check your internet connection and that the live site is up.',
  TIMEOUT: 'The live site took too long to answer. Try again in a few minutes.',
  AUTH_FAILED: 'The key ID or secret does not match. Copy the connection string again from Settings → Shipcove on the live site.',
  SERVER_ERROR: 'The live site reported an error. The log has the details; the PHP error log on the server may have more.',
  PROTOCOL_MISMATCH: 'Update the Shipcove Receiver plugin on the live site and this app to matching versions.',
  PLUGIN_NOT_FOUND: 'Install and activate the Shipcove Receiver plugin on the live site (Target hosts → Save plugin ZIP).',
  BUSY: 'Another publish or rollback is running on the live site. Wait for it to finish, or open History to finish or cancel it, then try again.',
  BACKUP_GONE: 'The backup for this deployment has been removed from the server, so it cannot be rolled back.',
  DISK_FULL: 'The live server is out of disk space. Free some space in your hosting control panel, then try again.',
  PULL_FAILED: 'The Studio site was left as it was. Try the pull again; the log has the details.',
  IMPORT_FAILED: 'The Studio site was put back as it was. Try the pull again; the log has what Studio said.',
  IMPORT_UNSUPPORTED: 'Update WordPress Studio, then try the pull again. The log has what Studio said.',
};

export class RealEngine implements EngineAdapter {
  constructor(
    private readonly mod: EngineModule = engine,
    /** HTTP settings for the receiver client (timeouts, retries). Defaults are the engine's. */
    private readonly client?: engine.ClientOptions,
  ) {}

  status(): EngineStatus {
    return { wired: true, version: this.mod.ENGINE_VERSION };
  }

  async detectSites(options: DetectOptions): Promise<DetectOutcome> {
    const warnings: string[] = [];
    const sites: StudioSite[] = [];
    const seen = new Set<string>();

    const found = await this.call(() => this.mod.detectStudioSites());
    const searched = found.searched.map((s) => (s.note ? `${s.file} (${s.note})` : s.file));
    for (const entry of found.searched) {
      if (entry.note && entry.found && !entry.used) warnings.push(`${entry.file}: ${entry.note}`);
    }

    for (const site of found.sites) {
      const inspection = await this.mod.inspectSite(site.path);
      seen.add(normalisePath(site.path));
      for (const problem of inspection.problems) warnings.push(`${site.name}: ${problem}`);
      sites.push({
        id: safeId(site.id, site.path),
        name: site.name,
        path: site.path,
        database: inspection.database,
        source: 'studio',
        ...(site.localUrl ? { localUrl: site.localUrl } : {}),
        ...(inspection.wpVersion ? { wpVersion: inspection.wpVersion } : {}),
        ...(site.phpVersion ? { phpVersion: site.phpVersion } : {}),
      });
    }

    for (const folder of options.extraPaths) {
      if (seen.has(normalisePath(folder))) continue;
      seen.add(normalisePath(folder));
      searched.push(folder);
      const inspection = await this.mod.inspectSite(folder);
      if (!inspection.exists || !inspection.isWordPress) {
        warnings.push(`${folder}: ${inspection.problems.join(' ') || 'not a WordPress site.'}`);
        continue;
      }
      for (const problem of inspection.problems) warnings.push(`${folder}: ${problem}`);
      sites.push({
        id: `manual:${createHash('sha256').update(normalisePath(folder)).digest('hex').slice(0, 24)}`,
        name: baseName(folder),
        path: folder,
        database: inspection.database,
        source: 'manual',
        ...(inspection.wpVersion ? { wpVersion: inspection.wpVersion } : {}),
      });
    }

    return { sites, searched, warnings };
  }

  async testConnection(target: TargetCredentials, signal?: AbortSignal): Promise<ConnectionResult> {
    const { status } = await this.call(() =>
      this.mod.connect({ connection: toConnection(target), ...this.clientOption(), ...(signal ? { signal } : {}) }),
    );
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      message: `Shipcove Receiver ${status.pluginVersion} is reachable at ${status.siteUrl}${status.https ? '' : ' (the server says this request was not HTTPS)'}`,
      pluginVersion: status.pluginVersion,
      wpVersion: status.wpVersion,
      phpVersion: status.phpVersion,
      maxUploadBytes: status.limits.maxPackageBytes,
      diskFreeBytes: typeof status.diskFreeBytes === 'number' ? status.diskFreeBytes : null,
    };
  }

  async deploy(request: DeployRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome> {
    const translate = new EventTranslator(onEvent);
    const { site } = request;
    // A damaged or edited saved tree reads as empty, which just sends every file.
    const liveTree = request.liveTree ? this.mod.liveTreeFromJson({ version: 1, files: request.liveTree }) : new Map<string, string>();
    const result = await this.call(() =>
      this.mod.deploy({
        connection: toConnection(request.target),
        ...this.clientOption(),
        site: {
          path: site.path,
          name: site.name,
          id: site.id,
          localUrl: site.localUrl,
          phpVersion: site.phpVersion,
        },
        ...(request.excludePatterns?.length ? { build: { excludePatterns: request.excludePatterns } } : {}),
        ...(request.options.scope && request.options.scope !== 'full' ? { scope: request.options.scope } : {}),
        preserveUsers: request.options.preserveUsers,
        keepTables: request.options.scope === 'files' ? [] : this.mod.keepTablesFor(request.options.keepData ?? []),
        ...(liveTree.size ? { liveTree } : {}),
        onEvent: (event) => translate.handle(event),
        signal,
      }),
    );
    for (const warning of result.warnings) onEvent({ type: 'log', level: 'warn', message: warning, at: now() });
    if (result.reused.files > 0) {
      onEvent({
        type: 'log',
        level: 'info',
        message: `Sent only the files that changed. ${result.reused.files} unchanged files (${formatSize(result.reused.bytes)}) were copied from the live site instead of uploaded.`,
        at: now(),
      });
    }
    return {
      deploymentId: result.deploymentId,
      ...(result.liveTree ? { liveTree: this.mod.liveTreeToJson(result.liveTree).files } : {}),
      reusedFiles: result.reused.files,
    };
  }

  async previewPublish(site: StudioSite, signal?: AbortSignal, excludePatterns?: string[]): Promise<PublishPreview> {
    const preview = await this.call(() =>
      this.mod.previewPackage({
        sitePath: site.path,
        ...(excludePatterns?.length ? { excludePatterns } : {}),
        ...(signal ? { signal } : {}),
      }),
    );
    // The ones worth a warning first, so a cut-short list still shows them.
    const skipped = [...preview.skipped]
      .sort((a, b) => Number(!!b.warn) - Number(!!a.warn))
      .slice(0, PREVIEW_SKIPPED_MAX)
      .map((s) => ({ path: s.archivePath, reason: s.reason, warn: !!s.warn }));
    const byRule = new Set([this.mod.DEPLOYIGNORE_REASON, this.mod.USER_EXCLUDED_REASON]);
    const keptLiveFolders = preview.skipped
      .filter((s) => byRule.has(s.reason) && /^wp-content\/[^/]+\/$/.test(s.archivePath))
      .map((s) => s.archivePath.slice('wp-content/'.length, -1));
    const excludedByList = preview.skipped.filter((s) => s.reason === this.mod.USER_EXCLUDED_REASON).length;
    return {
      files: preview.files,
      skipped,
      skippedTotal: preview.skipped.length,
      ...(keptLiveFolders.length ? { keptLiveFolders } : {}),
      ...(excludedByList ? { excludedByList } : {}),
      database: { tables: preview.database.tables.length, sqliteBytes: preview.database.sqliteBytes },
      keepGroups: this.mod.keepGroupsFor(preview.database.tables, preview.tablePrefix),
    };
  }

  async listHistory(target: TargetCredentials, signal?: AbortSignal): Promise<HistoryEntry[]> {
    const list = await this.call(() =>
      this.mod.history({ connection: toConnection(target), ...this.clientOption(), perPage: 50, ...(signal ? { signal } : {}) }),
    );
    return list.items.map(toHistoryEntry);
  }

  async rollback(request: RollbackRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome> {
    const translate = new EventTranslator(onEvent);
    const result = await this.call(() =>
      this.mod.rollback({
        connection: toConnection(request.target),
        ...this.clientOption(),
        deploymentId: request.deploymentId,
        onEvent: (event) => translate.handle(event),
        signal,
      }),
    );
    return { deploymentId: result.rollbackId };
  }

  async resume(request: ResumeRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome> {
    const translate = new EventTranslator(onEvent);
    const result = await this.call(() =>
      this.mod.resume({
        connection: toConnection(request.target),
        ...this.clientOption(),
        deploymentId: request.deploymentId,
        onEvent: (event) => translate.handle(event),
        signal,
      }),
    );
    return { deploymentId: result.job.id };
  }

  async pull(request: PullRequest, onEvent: EventSink, signal: AbortSignal): Promise<PullOutcome> {
    const translate = new PullEventTranslator(onEvent);
    const { site } = request;
    const result = await this.call(() =>
      this.mod.pullSite({
        connection: toConnection(request.target),
        ...this.clientOption(),
        site: { path: site.path, localUrl: site.localUrl, name: site.name },
        uploads: request.uploads,
        backupRoot: request.backupRoot,
        workDir: request.workDir,
        onEvent: (event) => translate.handle(event),
        signal,
      }),
    );
    translate.finish();
    for (const warning of result.warnings) onEvent({ type: 'log', level: 'warn', message: warning, at: now() });
    return { exportId: result.exportId, sourceUrl: result.sourceUrl, backupDir: result.backupDir, files: result.files, tables: result.tables };
  }

  async restorePull(backupDir: string): Promise<void> {
    await this.call(() => this.mod.restorePull(backupDir));
  }

  async cancelJob(target: TargetCredentials, deploymentId: string, signal?: AbortSignal): Promise<HistoryEntry> {
    const job = await this.call(() =>
      this.mod.cancelDeployment({ connection: toConnection(target), ...this.clientOption(), deploymentId, ...(signal ? { signal } : {}) }),
    );
    return toHistoryEntry(job);
  }

  private clientOption(): { client?: engine.ClientOptions } {
    return this.client ? { client: this.client } : {};
  }

  /** Runs an engine call and turns its ShipcoveError into the app's error shape. */
  private async call<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error) {
      throw this.toAppError(error);
    }
  }

  private toAppError(error: unknown): unknown {
    if (!this.mod.isShipcoveError(error)) return error;
    const details = error.details ?? {};
    const step = typeof details.step === 'string' ? details.step : undefined;
    const hints: string[] = [];
    const base = HINTS[error.code];
    if (base) hints.push(base);
    if (typeof details.deploymentId === 'string') hints.push(`Server job: ${details.deploymentId}.`);
    if (details.paused === true) hints.push('The job is paused on the server and has not finished.');
    return new AppError(error.code, error.message, hints.length ? hints.join(' ') : undefined, step);
  }
}

/**
 * Turns the engine's events (phases, progress, server steps, logs) into the
 * step list the app draws: export, package, upload, then the server steps.
 */
export class EventTranslator {
  private readonly groupState = new Map<string, 'running' | 'done'>();
  private serverStep: string | null = null;

  constructor(private readonly sink: EventSink) {}

  handle(event: EngineEventIn): void {
    switch (event.type) {
      case 'phase': {
        this.sink({ type: 'log', level: 'info', message: event.message, at: event.time });
        const group = PHASE_GROUP[event.phase];
        if (!group) return;
        // A publish of changed files only that had to send everything starts over with a new package.
        if (event.phase === 'detect' && event.status === 'start' && this.serverStep !== null) {
          this.groupState.clear();
          this.serverStep = null;
        }
        if (event.status === 'start') this.startGroup(group);
        else if (event.status === 'done' && GROUP_END[group] === event.phase) this.finishGroup(group, event.message);
        return;
      }
      case 'progress': {
        const step = PHASE_GROUP[event.phase] ?? (event.phase === 'apply' || event.phase === 'rollback' ? this.serverStep : null);
        if (!step || !(event.total > 0)) return;
        const unit = event.unit === 'bytes' || event.unit === 'files' ? event.unit : undefined;
        this.sink({ type: 'progress', step, current: event.current, total: event.total, ...(unit ? { unit } : {}) });
        return;
      }
      case 'step': {
        // Local steps are all done by the time the server runs its steps.
        for (const group of GROUP_ORDER) if (this.groupState.get(group) === 'running') this.finishGroup(group);
        if (event.status === 'running') this.serverStep = event.step;
        this.sink({ type: 'step', step: event.step, status: event.status, message: event.message });
        return;
      }
      case 'log':
        this.sink({ type: 'log', level: event.level, message: event.message, at: event.time });
        return;
      case 'error':
        // The thrown error becomes the run's outcome; keep this one as a log line so it isn't shown twice.
        this.sink({ type: 'log', level: 'error', message: `${event.code}: ${event.message}`, at: event.time });
        return;
    }
  }

  private startGroup(group: (typeof GROUP_ORDER)[number]): void {
    // Starting a later group closes the earlier ones.
    for (const earlier of GROUP_ORDER) {
      if (earlier === group) break;
      if (this.groupState.get(earlier) === 'running') this.finishGroup(earlier);
    }
    if (this.groupState.has(group)) return;
    this.groupState.set(group, 'running');
    this.sink({ type: 'step', step: group, status: 'running' });
  }

  private finishGroup(group: string, message?: string): void {
    if (this.groupState.get(group) === 'done') return;
    this.groupState.set(group, 'done');
    this.sink({ type: 'step', step: group, status: 'done', ...(message ? { message } : {}) });
  }
}

/** The steps of a pull, in order, and the engine phases each one covers. */
export const PULL_STEPS = ['pull_check', 'pull_export', 'pull_download', 'pull_unpack', 'pull_backup', 'pull_import'] as const;
const PULL_PHASE_STEP: Partial<Record<Phase, (typeof PULL_STEPS)[number]>> = {
  detect: 'pull_check',
  connect: 'pull_check',
  'pull-export': 'pull_export',
  'pull-download': 'pull_download',
  'pull-extract': 'pull_unpack',
  'pull-backup': 'pull_backup',
  'pull-import': 'pull_import',
};

/** Turns a pull's engine events into the step list the app draws. */
export class PullEventTranslator {
  private current = -1;

  constructor(private readonly sink: EventSink) {}

  handle(event: EngineEventIn): void {
    switch (event.type) {
      case 'phase': {
        this.sink({ type: 'log', level: 'info', message: event.message, at: event.time });
        const step = PULL_PHASE_STEP[event.phase];
        if (!step) return;
        const index = PULL_STEPS.indexOf(step);
        if (event.status === 'start' && index > this.current) this.advance(index);
        return;
      }
      case 'progress': {
        const step = PULL_PHASE_STEP[event.phase];
        if (!step || !(event.total > 0)) return;
        const unit = event.unit === 'bytes' || event.unit === 'files' ? event.unit : undefined;
        this.sink({ type: 'progress', step, current: event.current, total: event.total, ...(unit ? { unit } : {}) });
        return;
      }
      case 'log':
        this.sink({ type: 'log', level: event.level, message: event.message, at: event.time });
        return;
      case 'error':
        this.sink({ type: 'log', level: 'error', message: `${event.code}: ${event.message}`, at: event.time });
        return;
      case 'step':
        return;
    }
  }

  /** Marks every step done once the pull has succeeded. */
  finish(): void {
    this.advance(PULL_STEPS.length);
  }

  private advance(to: number): void {
    const step = (i: number, status: 'running' | 'done') => this.sink({ type: 'step', step: PULL_STEPS[i] as string, status });
    // Close the step that was running, and any the engine went past without a word.
    for (let i = Math.max(0, this.current); i < Math.min(to, PULL_STEPS.length); i++) {
      if (i > this.current) step(i, 'running');
      step(i, 'done');
    }
    this.current = to;
    if (to < PULL_STEPS.length) step(to, 'running');
  }
}

export function toHistoryEntry(job: Job): HistoryEntry {
  return {
    id: job.id,
    kind: job.kind,
    ...(job.scope === 'files' || job.scope === 'database' ? { scope: job.scope } : {}),
    status: job.status,
    createdAt: job.createdAt ?? job.updatedAt ?? '',
    backupAvailable: job.backup?.available === true && job.backup.filesAvailable === true,
    ...(job.finishedAt !== undefined ? { finishedAt: job.finishedAt } : {}),
    ...(job.sourceUrl ? { sourceUrl: job.sourceUrl } : {}),
    ...(job.targetUrl ? { targetUrl: job.targetUrl } : {}),
    ...(job.error !== undefined ? { error: job.error } : {}),
    ...(job.reverted !== undefined ? { reverted: job.reverted } : {}),
    ...(job.rollbackOf !== undefined ? { rollbackOf: job.rollbackOf } : {}),
    ...(job.rolledBackBy !== undefined ? { rolledBackBy: job.rolledBackBy } : {}),
    ...(job.warnings?.length ? { warnings: job.warnings } : {}),
  };
}

function toConnection(target: TargetCredentials): engine.SiteConnection {
  return { url: target.productionUrl, keyId: target.keyId, secret: target.secret };
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function now(): string {
  return new Date().toISOString();
}

function normalisePath(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? trimmed.toLowerCase().replace(/\//g, '\\') : trimmed;
}

function baseName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/** Studio ids are UUIDs; anything else is hashed so it passes the IPC id check. */
function safeId(id: string, sitePath: string): string {
  if (/^[A-Za-z0-9._:-]{1,128}$/.test(id)) return id;
  return `studio:${createHash('sha256').update(`${id}\0${sitePath}`).digest('hex').slice(0, 24)}`;
}

