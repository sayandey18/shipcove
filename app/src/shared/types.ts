/**
 * Data shapes shared by the main process, the preload bridge and the renderer.
 *
 * Nothing in here may carry a target's secret: secrets stay in the main process
 * (see src/main/targets-store.ts) and never cross the IPC bridge after save.
 */

import { compareVersions } from './receiver';

export type DatabaseKind = 'sqlite' | 'mysql' | 'unknown';

/** A WordPress Studio site found on this machine (or added by path). */
export interface StudioSite {
  /** Stable id (the engine's id, or a hash of the path). */
  id: string;
  name: string;
  /** Absolute path of the site's folder. */
  path: string;
  /** The local URL Studio serves it on, when known. */
  localUrl?: string;
  wpVersion?: string;
  phpVersion?: string;
  /** Studio sites use SQLite by default; never assume MySQL. */
  database: DatabaseKind;
  source: 'studio' | 'manual';
}

/** A saved target host as the renderer sees it: no secret, ever. */
export interface TargetPublic {
  id: string;
  name: string;
  /** https:// URL of the production WordPress site running the receiver plugin. */
  productionUrl: string;
  keyId: string;
  /** True when an encrypted secret is stored for this target. */
  hasSecret: boolean;
  createdAt: string;
  updatedAt: string;
  lastConnection?: ConnectionResult;
}

/** What the renderer sends to create or edit a target. */
export interface TargetInput {
  name: string;
  productionUrl: string;
  keyId: string;
  /** Required on create. On edit, omit or leave empty to keep the stored secret. */
  secret?: string;
}

export interface ConnectionResult {
  ok: boolean;
  checkedAt: string;
  /** Short human summary, for example "Receiver plugin 1.0.0 reachable". */
  message: string;
  pluginVersion?: string;
  wpVersion?: string;
  phpVersion?: string;
  /** Upload limit the server reports, in bytes. */
  maxUploadBytes?: number;
  /**
   * Free disk space where the server keeps packages and backups, in bytes.
   * Null when the host doesn't let PHP read it; missing on tests saved by
   * versions before this was recorded.
   */
  diskFreeBytes?: number | null;
}

/** The server needs about this many times the publish's size free: the upload, the unpacked files and the backup of the live site (the engine warns at the same point). */
export const DISK_SPACE_FACTOR = 3;

/** Below this, the "Before you publish" list asks you to look at the server's free space whatever the site's size. */
export const LOW_DISK_BYTES = 1024 * 1024 * 1024;

/**
 * Whether the server's free space looks like enough. `estimateBytes` is the
 * size of what will be sent when it is known (the preview's files and
 * database), which also needs room for the unpacked files and the backup.
 */
export function diskSpaceCheck(freeBytes: number | null | undefined, estimateBytes?: number): { state: 'ok' | 'low' | 'unknown'; needBytes?: number } {
  if (freeBytes === null || freeBytes === undefined || !Number.isFinite(freeBytes) || freeBytes < 0) return { state: 'unknown' };
  if (estimateBytes !== undefined && Number.isFinite(estimateBytes) && estimateBytes > 0) {
    const needBytes = Math.ceil(estimateBytes * DISK_SPACE_FACTOR);
    return { state: freeBytes < needBytes ? 'low' : 'ok', needBytes };
  }
  return { state: freeBytes < LOW_DISK_BYTES ? 'low' : 'ok' };
}

/**
 * Deploy steps: export, package and upload run on this computer; the rest are
 * the server job steps named in docs/PROTOCOL.md section 3.5.
 */
export type DeployStepId =
  | 'export'
  | 'package'
  | 'upload'
  | 'preflight'
  | 'extract'
  | 'db_import'
  | 'db_prepare'
  | 'db_replace'
  | 'backup_db'
  | 'swap'
  | 'cleanup';

export type RollbackStepId = 'preflight' | 'db_import' | 'db_prepare' | 'backup_db' | 'swap' | 'cleanup';

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** The receiver plugin reports "warning"; the app accepts both spellings. */
export type IncomingLogLevel = LogLevel | 'warning';

/** Events the engine emits while it works. The renderer only renders these. */
export type EngineEvent =
  | { type: 'step'; step: string; status: Exclude<StepStatus, 'pending'>; message?: string }
  /** current/total in `unit`; for server steps the engine may send a fraction as current 0..1 with total 1. */
  | { type: 'progress'; step: string; current: number; total: number; unit?: 'bytes' | 'files' | 'rows' }
  | { type: 'log'; level: IncomingLogLevel; message: string; at: string }
  | { type: 'error'; code: string; message: string; step?: string; hint?: string };

export type RunKind = 'deploy' | 'rollback' | 'pull';

/** Choices for pulling the live site into a Studio site. */
export interface PullOptions {
  /** Also bring the live uploads folder (media). */
  uploads: boolean;
}

/** The last pull into a Studio site, which Undo can take back. */
export interface PullUndoInfo {
  /** When the pull finished. */
  at: string;
  /** The live site it came from. */
  sourceUrl: string;
}

/** The Receiver plugin version that can export the live site for a pull. */
export const PULL_MIN_RECEIVER = '1.3.0';

/**
 * What a publish replaces on the live site (PROTOCOL.md §3.5): everything,
 * only the wp-content folders (the live database stays as it is), or only the
 * database (the live folders stay as they are).
 */
export type PublishScope = 'full' | 'files' | 'database';

export const PUBLISH_SCOPES: readonly PublishScope[] = ['full', 'files', 'database'];

/** The Receiver plugin version that can publish files only. A database-only publish works with any version. */
export const FILES_ONLY_MIN_RECEIVER = '1.3.0';

/** Whether a Receiver plugin version can publish files only. Unknown versions get the benefit of the doubt: the engine checks for sure. */
export function receiverCanPublishFilesOnly(version: string | undefined): boolean {
  const order = version ? compareVersions(version, FILES_ONLY_MIN_RECEIVER) : null;
  return order === null || order >= 0;
}

export interface RunStarted {
  runId: string;
  kind: RunKind;
  siteId?: string;
  targetId: string;
  startedAt: string;
  /** Set when this run finishes a job that was left unfinished on the server: that job's id. */
  resumes?: string;
  /** What the run replaces, when not everything: a files-only run has no database steps. */
  scope?: Exclude<PublishScope, 'full'>;
}

export type RunOutcome =
  | { status: 'succeeded'; deploymentId?: string; backupId?: string; finishedAt: string }
  | { status: 'failed'; error: AppErrorPayload; finishedAt: string }
  | { status: 'cancelled'; finishedAt: string };

/** One push from main to renderer about a run. */
export type RunMessage =
  | { runId: string; kind: 'event'; event: EngineEvent }
  | { runId: string; kind: 'finished'; outcome: RunOutcome };

/** Job statuses defined by docs/PROTOCOL.md (receiver plugin). */
export type JobStatus = 'uploading' | 'uploaded' | 'ready' | 'applying' | 'completed' | 'failed' | 'cancelled';

/** Jobs that have not ended. While one exists, the server refuses a new publish or rollback. */
export const OPEN_JOB_STATUSES: readonly JobStatus[] = ['uploading', 'uploaded', 'ready', 'applying'];

/**
 * An unfinished job can be finished from the app once its upload is complete
 * (PROTOCOL.md 3.9). A job still uploading needs the package file, which the app
 * does not keep, so it can only be cancelled.
 */
export function canResumeJob(status: JobStatus): boolean {
  return status === 'uploaded' || status === 'ready' || status === 'applying';
}

/** The server cancels only a job that has not started applying (PROTOCOL.md 3.9). */
export function canCancelJob(status: JobStatus): boolean {
  return status === 'uploading' || status === 'uploaded' || status === 'ready';
}

/** One job from the receiver plugin's history (GET /deployments), newest first. */
export interface HistoryEntry {
  /** Job id the server assigned (26 chars of [0-9a-z]). */
  id: string;
  kind: 'deploy' | 'rollback';
  /** What the job replaced, when not everything (Receiver 1.3.0 reports it). */
  scope?: Exclude<PublishScope, 'full'>;
  status: JobStatus;
  createdAt: string;
  finishedAt?: string | null;
  /** Studio URL the package came from. */
  sourceUrl?: string;
  targetUrl?: string;
  error?: string | null;
  /** On failure: true when production was restored after a partial swap. */
  reverted?: boolean;
  /** The pre-deploy backup (database dump and old folders) still exists on the server. */
  backupAvailable: boolean;
  /** Set on rollback jobs: the job they undid. */
  rollbackOf?: string | null;
  /** Set on jobs that were rolled back: the rollback job. */
  rolledBackBy?: string | null;
  warnings?: string[];
}

/** What a publish of a site would send, shown before the person confirms it. */
export interface PublishPreview {
  /** Files from wp-content, before compression. */
  files: {
    count: number;
    bytes: number;
    /** Per folder of wp-content (themes, plugins, uploads …), largest first. */
    byFolder: Array<{ folder: string; count: number; bytes: number }>;
    /** The biggest files, largest first. */
    largest: Array<{ path: string; bytes: number }>;
  };
  /** What is left out and why; at most PREVIEW_SKIPPED_MAX entries, the ones worth a warning first. */
  skipped: Array<{ path: string; reason: string; warn: boolean }>;
  /** How many entries were left out in all (the list above may be cut short). */
  skippedTotal: number;
  database: { tables: number; sqliteBytes: number };
  /** What this site has that a publish can keep from the live site instead (comments, orders, form entries). */
  keepGroups: KeepGroupId[];
  /**
   * Whole wp-content folders (`uploads` …) that .deployignore or the site's
   * "Don't publish" list leaves out, so the live site keeps its own copy.
   */
  keptLiveFolders?: string[];
  /** How many left-out entries the site's "Don't publish" list accounts for. */
  excludedByList?: number;
}

export const PREVIEW_SKIPPED_MAX = 200;

/** Data a publish can keep from the live site, by group (PROTOCOL.md §6.6). */
export type KeepGroupId = 'comments' | 'orders' | 'forms';

export const KEEP_GROUP_INFO: Record<KeepGroupId, { label: string; noun: string; help: string; needsUsers: boolean }> = {
  comments: { label: 'Comments', noun: 'comments', help: 'Comments and replies people left on the live site.', needsUsers: false },
  orders: {
    label: 'WooCommerce orders',
    noun: 'WooCommerce orders',
    help: 'Orders, customers, downloads and saved payment methods. Needs the live user accounts kept too.',
    needsUsers: true,
  },
  forms: { label: 'Form entries', noun: 'form entries', help: 'Gravity Forms, Formidable and WPForms entries.', needsUsers: false },
};

/** The Receiver plugin version that can keep live data. */
export const KEEP_DATA_MIN_RECEIVER = '1.2.0';

/** Whether a Receiver plugin version can keep live data. Unknown versions get the benefit of the doubt: the engine checks for sure. */
export function receiverCanKeepData(version: string | undefined): boolean {
  const order = version ? compareVersions(version, KEEP_DATA_MIN_RECEIVER) : null;
  return order === null || order >= 0;
}

/** Options the user picks at publish time. */
export interface DeployOptions {
  /** What to replace on the live site. Default (and when left out): everything. Never remembered between publishes. */
  scope?: PublishScope;
  /** Keep production's users and usermeta tables instead of the Studio site's. */
  preserveUsers: boolean;
  /** Keep these from the live site instead of the Studio site's. Orders need preserveUsers. */
  keepData?: KeepGroupId[];
}

export interface EngineStatus {
  wired: boolean;
  /** Version of the engine package, when wired. */
  version?: string;
  /** Why it is not wired, shown to the user as is. */
  reason?: string;
}

export interface StorageStatus {
  /** OS-backed encryption for secrets is available (DPAPI on Windows). */
  available: boolean;
  /** Linux only: the backend Electron picked. "basic_text" is not real encryption. */
  backend?: string;
}

/** Errors crossing IPC are plain data. */
export interface AppErrorPayload {
  code: string;
  message: string;
  hint?: string;
  step?: string;
}

/** Every IPC call returns this envelope so errors keep their code and hint. */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: AppErrorPayload };
