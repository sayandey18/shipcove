/** Response shapes from docs/PROTOCOL.md v1, section 3. */

export interface ServerLimits {
  chunkSize: number;
  maxPackageBytes: number;
  maxUncompressedBytes: number;
  maxEntries: number;
  maxSqlStatementBytes: number;
  stepSeconds: number;
  php?: Record<string, unknown>;
}

export interface ActiveJob {
  id: string;
  kind: JobKind;
  status: JobStatus;
}

export interface ServerStatus {
  plugin: string;
  pluginVersion: string;
  protocol: number;
  siteUrl: string;
  wpVersion: string;
  phpVersion: string;
  db?: { server?: string; version?: string; charset?: string };
  https: boolean;
  limits: ServerLimits;
  diskFreeBytes: number | null;
  activeJob: ActiveJob | null;
  maintenance?: boolean;
  capabilities: string[];
}

export type JobKind = 'deploy' | 'rollback';
export type JobStatus = 'uploading' | 'uploaded' | 'ready' | 'applying' | 'completed' | 'failed' | 'cancelled';

export interface CreateDeploymentResponse {
  id: string;
  status: JobStatus;
  chunkSize: number;
  totalChunks: number;
  expiresAt?: string;
}

export interface ChunkResponse {
  chunk: number;
  receivedChunks: number;
  totalChunks: number;
}

export interface FinalizeResponse {
  id: string;
  status: JobStatus;
  warnings?: string[];
}

export interface ApplyResponse {
  id: string;
  kind: JobKind;
  status: JobStatus;
  step: string | null;
  progress: number;
  done: boolean;
  message?: string;
  lastLogId?: number;
  error?: string | null;
  /** Why the job failed, when the server names it (plugin 1.3.0): see DELTA_STALE_ERROR. */
  errorCode?: string | null;
  reverted?: boolean;
  untouched?: boolean;
  busy?: boolean;
}

export interface JobLog {
  id: number;
  time: string;
  level: 'debug' | 'info' | 'warning' | 'error';
  message: string;
}

/**
 * What a publish replaces on the live site (PROTOCOL.md §3.5): everything, only
 * the wp-content folders (the live database is left alone), or only the database.
 */
export type PublishScope = 'full' | 'files' | 'database';

export interface JobBackup {
  available: boolean;
  filesAvailable?: boolean;
  /** False when the backup holds no database dump (a files-only job). Plugin 1.3.0. */
  database?: boolean;
  dbBytes?: number;
  dirs?: string[];
}

export interface Job {
  id: string;
  kind: JobKind;
  /** Plugin 1.3.0 and newer; older plugins only make full jobs. */
  scope?: PublishScope;
  status: JobStatus;
  step: string | null;
  progress: number;
  message?: string;
  createdAt?: string;
  updatedAt?: string;
  finishedAt?: string | null;
  totalSize?: number;
  receivedChunks?: number;
  totalChunks?: number;
  missingChunks?: number[];
  sourceUrl?: string;
  targetUrl?: string;
  options?: { preserveUsers?: boolean; keepTables?: string[] };
  error?: string | null;
  errorCode?: string | null;
  reverted?: boolean;
  untouched?: boolean;
  backup?: JobBackup | null;
  rollbackOf?: string | null;
  rolledBackBy?: string | null;
  warnings?: string[];
  logs?: JobLog[];
}

export interface JobList {
  items: Job[];
  total: number;
  page: number;
  perPage: number;
}

/** An export of the live site for a Studio site to pull (PROTOCOL.md §9, plugin 1.3.0). */
export interface ExportJob {
  id: string;
  kind: 'export';
  status: 'exporting' | 'exported' | 'completed' | 'failed' | 'cancelled';
  step: string | null;
  progress: number;
  done: boolean;
  message?: string;
  lastLogId?: number;
  error?: string | null;
  sourceUrl?: string;
  targetUrl?: string;
  warnings?: string[];
  busy?: boolean;
  logs?: JobLog[];
  /** Once exported: the archive's size and what it holds. */
  archive?: {
    bytes: number;
    checksumsSha256: string;
    files: number;
    filesBytes: number;
    tables: number;
    dbBytes: number;
    dirs: string[];
  };
}

export interface ExportChunk {
  offset: number;
  length: number;
  total: number;
  sha256: string;
  data: string;
}

/**
 * The job's errorCode when a file the package reused had changed on the live
 * site (PROTOCOL.md §4.5). Nothing on the live site was changed.
 */
export const DELTA_STALE_ERROR = 'shipcove_delta_stale';

export const JOB_ID_PATTERN = /^[0-9a-z]{26}$/;
export const PROTOCOL_VERSION = 1;
