import type {
  ConnectionResult,
  DeployOptions,
  EngineEvent,
  PublishPreview,
  EngineStatus,
  HistoryEntry,
  StudioSite,
} from '../../shared/types';

/**
 * Credentials the engine needs to talk to the receiver plugin. Only ever built
 * in the main process, right before a call, from the encrypted store.
 */
export interface TargetCredentials {
  productionUrl: string;
  keyId: string;
  secret: string;
}

export interface DetectOptions {
  /** Folders the user added by hand. */
  extraPaths: string[];
}

export interface DetectOutcome {
  sites: StudioSite[];
  searched: string[];
  warnings: string[];
}

export interface DeployRequest {
  site: StudioSite;
  target: TargetCredentials;
  options: DeployOptions;
  /** The site's "Don't publish" list as engine patterns (relative to the site folder). */
  excludePatterns?: string[];
  /** Where the engine may write the export package. */
  workDir: string;
  /**
   * What the last publish of this site put on this target (wp-content path to
   * SHA-256). With it, only files that changed since are uploaded.
   */
  liveTree?: Record<string, string>;
}

export interface DeployOutcome {
  deploymentId?: string;
  backupId?: string;
  /** What the live site has now, to pass as `liveTree` next time. Only from a publish of a Studio site. */
  liveTree?: Record<string, string>;
  /** Files that were not uploaded because the live site already had them. */
  reusedFiles?: number;
}

export interface RollbackRequest {
  target: TargetCredentials;
  deploymentId: string;
  workDir: string;
}

export interface PullRequest {
  site: StudioSite;
  target: TargetCredentials;
  uploads: boolean;
  /** Where the copy of the Studio site from before the pull goes (a dated folder inside). */
  backupRoot: string;
  /** Where the export is downloaded and unpacked. */
  workDir: string;
}

export interface PullOutcome {
  /** The live server's export job. */
  exportId: string;
  sourceUrl: string;
  /** The copy of the Studio site from before the pull; restorePull() puts it back. */
  backupDir: string;
  files: number;
  tables: number;
}

export interface ResumeRequest {
  target: TargetCredentials;
  /** The unfinished job on the server. */
  deploymentId: string;
  workDir: string;
}

export type EventSink = (event: EngineEvent) => void;

/**
 * Everything the app needs from the deployment engine. The app codes only
 * against this interface; src/main/engine/index.ts picks the implementation.
 *
 * Implementations must throw an Error with a `code` property (and optionally
 * `hint`) on failure, and must honour `signal` where cancelling is still safe.
 * They must never report success they did not observe from the server.
 */
export interface EngineAdapter {
  status(): EngineStatus;
  detectSites(options: DetectOptions): Promise<DetectOutcome>;
  testConnection(target: TargetCredentials, signal?: AbortSignal): Promise<ConnectionResult>;
  deploy(request: DeployRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome>;
  /**
   * What a publish of this site would send (files, sizes, what is left out and
   * why, database tables), worked out on this computer without exporting or
   * uploading anything.
   */
  previewPublish(site: StudioSite, signal?: AbortSignal, excludePatterns?: string[]): Promise<PublishPreview>;
  /**
   * Newest first. `backupAvailable` must be true only when the server reports
   * both backup.available and backup.filesAvailable (PROTOCOL.md 3.6, 3.8).
   */
  listHistory(target: TargetCredentials, signal?: AbortSignal): Promise<HistoryEntry[]>;
  rollback(request: RollbackRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome>;
  /**
   * Finishes a publish or rollback that was left unfinished on the server (the
   * app closed or lost its connection while it ran). Needs no package file, so
   * only jobs whose upload is complete can be resumed.
   */
  resume(request: ResumeRequest, onEvent: EventSink, signal: AbortSignal): Promise<DeployOutcome>;
  /**
   * Replaces a Studio site with the live site (PROTOCOL.md §9): its database,
   * now at the Studio site's address, and its wp-content folders. Keeps a copy
   * of the Studio site first and puts it back if a local step fails.
   */
  pull(request: PullRequest, onEvent: EventSink, signal: AbortSignal): Promise<PullOutcome>;
  /** Puts a Studio site back from the copy a pull kept. */
  restorePull(backupDir: string): Promise<void>;
  /** Cancels a job that has not started applying. Returns the job as the server now reports it. */
  cancelJob(target: TargetCredentials, deploymentId: string, signal?: AbortSignal): Promise<HistoryEntry>;
}
