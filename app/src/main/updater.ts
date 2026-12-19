import { AppError } from './errors';
import { updateFileExtension, type UpdateSupport } from './update-support';
import { releaseNotesToText, releasePageUrl, type ReleaseSummary, type UpdateState, type UpdateStatus } from '../shared/updates';

/** The few parts of electron-updater's update info that Shipcove uses. */
export interface UpdateInfoLike {
  version: string;
  releaseDate?: string;
  releaseNotes?: unknown;
  files?: ReadonlyArray<{ url: string; size?: number }>;
}

export interface ProgressLike {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface CancelTokenLike {
  cancel(): void;
}

/**
 * The part of electron-updater's autoUpdater this service drives, so the
 * service can be tested without Electron (main/updater-backend.ts wires the
 * real one).
 */
export interface UpdaterBackend {
  setAllowPrerelease(allow: boolean): void;
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: UpdateInfoLike } | null>;
  downloadUpdate(token: CancelTokenLike): Promise<unknown>;
  newCancelToken(): CancelTokenLike;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
  onProgress(listener: (p: ProgressLike) => void): void;
  /** Errors the updater reports outside a promise, such as a failed install. */
  onError(listener: (error: unknown) => void): void;
}

export interface UpdateServiceDeps {
  support: UpdateSupport;
  currentVersion: string;
  /** Made on first use, and only when this copy can update itself. */
  backend: () => UpdaterBackend;
  /** True while a publish or rollback runs. Installing restarts the app, so it waits. */
  isRunActive: () => boolean;
  /** Pushes the new state to the page. */
  send: (state: UpdateState) => void;
  /** Called just before the app quits to install, so closing isn't sent to the tray. */
  beforeInstall?: () => void;
  now?: () => Date;
  log?: (message: string) => void;
  /** First automatic check after start-up, and the gap between checks. */
  firstCheckDelayMs?: number;
  checkIntervalMs?: number;
}

const FIRST_CHECK_DELAY_MS = 15_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Checks GitHub Releases for a newer Shipcove, downloads it only when the
 * user asks, and installs it by restarting only when no publish or rollback
 * is running. All of it runs in the main process; the page gets UpdateState.
 */
export class UpdateService {
  private status: UpdateStatus = { kind: 'idle' };
  private lastCheckedAt: string | undefined;
  private backendInstance: UpdaterBackend | null = null;
  private token: CancelTokenLike | null = null;
  private cancelled = false;
  private installing = false;
  private autoCheck = false;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private lastProgressSent = 0;

  constructor(private readonly deps: UpdateServiceDeps) {}

  state(): UpdateState {
    const s = this.deps.support;
    return {
      currentVersion: this.deps.currentVersion,
      installKind: s.installKind,
      canInstall: s.canInstall,
      ...(s.reason ? { unsupportedReason: s.reason } : {}),
      status: this.status,
      ...(this.lastCheckedAt ? { lastCheckedAt: this.lastCheckedAt } : {}),
      installBlocked: this.deps.isRunActive(),
    };
  }

  /** Sends the current state again, for example when a publish ends. */
  emit(): void {
    this.deps.send(this.state());
  }

  /** Applies the user's update choices. */
  configure(prefs: { autoCheckUpdates: boolean; includePrereleases: boolean }): void {
    if (this.deps.support.canInstall) this.backend().setAllowPrerelease(prefs.includePrereleases);
    const wasOn = this.autoCheck;
    this.autoCheck = prefs.autoCheckUpdates;
    if (this.autoCheck && !wasOn) this.schedule();
    if (!this.autoCheck) this.stopSchedule();
  }

  async check(): Promise<UpdateState> {
    if (!this.deps.support.canInstall)
      throw new AppError('UPDATE_UNSUPPORTED', 'This copy of Shipcove can’t update itself.', this.deps.support.reason);
    if (['checking', 'downloading', 'downloaded'].includes(this.status.kind)) return this.state();
    this.set({ kind: 'checking' });
    try {
      const result = await this.backend().checkForUpdates();
      this.lastCheckedAt = this.nowIso();
      if (!result) this.set({ kind: 'no-release', checkedAt: this.lastCheckedAt });
      else if (result.isUpdateAvailable) this.set({ kind: 'available', release: this.summarise(result.updateInfo) });
      else this.set({ kind: 'up-to-date', checkedAt: this.lastCheckedAt });
    } catch (error) {
      this.lastCheckedAt = this.nowIso();
      const c = classifyUpdateError(error, 'check');
      this.deps.log?.(`Update check failed: ${describe(error)}`);
      if (c.noRelease) this.set({ kind: 'no-release', checkedAt: this.lastCheckedAt });
      else this.set({ kind: 'error', during: 'check', code: c.code, message: c.message, hint: c.hint });
    }
    return this.state();
  }

  /** Downloads the update the user chose. Only ever started by the user. */
  async download(): Promise<UpdateState> {
    const release = this.status.kind === 'available' || (this.status.kind === 'error' && this.status.during === 'download') ? this.status.release : undefined;
    if (!release) throw new AppError('UPDATE_NOT_AVAILABLE', 'There is no update to download.', 'Check for updates first.');
    const backend = this.backend();
    const token = backend.newCancelToken();
    this.token = token;
    this.cancelled = false;
    this.set({ kind: 'downloading', release, progress: { percent: 0, transferred: 0, total: release.size ?? 0, bytesPerSecond: 0 } });
    try {
      await backend.downloadUpdate(token);
      this.set({ kind: 'downloaded', release });
    } catch (error) {
      if (this.cancelled) this.set({ kind: 'available', release });
      else {
        const c = classifyUpdateError(error, 'download');
        this.deps.log?.(`Update download failed: ${describe(error)}`);
        this.set({ kind: 'error', during: 'download', code: c.code, message: c.message, hint: c.hint, release });
      }
    } finally {
      this.token = null;
    }
    return this.state();
  }

  cancelDownload(): UpdateState {
    if (this.status.kind === 'downloading' && this.token) {
      this.cancelled = true;
      this.token.cancel();
    }
    return this.state();
  }

  /** Quits and installs the downloaded update. Refused while a publish or rollback runs. */
  install(): void {
    if (this.status.kind !== 'downloaded') throw new AppError('UPDATE_NOT_READY', 'The update hasn’t been downloaded yet.');
    if (this.deps.isRunActive())
      throw new AppError(
        'RUN_IN_PROGRESS',
        'Shipcove can’t restart while a publish or rollback is running.',
        'Restart to install once it finishes. Nothing is interrupted.',
      );
    this.installing = true;
    this.deps.beforeInstall?.();
    this.backend().quitAndInstall(true, true);
  }

  dispose(): void {
    this.stopSchedule();
  }

  private schedule(): void {
    this.stopSchedule();
    if (!this.deps.support.canInstall) return;
    const auto = () => {
      if (!this.autoCheck || !['idle', 'up-to-date', 'no-release', 'error', 'available'].includes(this.status.kind)) return;
      void this.check().catch(() => undefined);
    };
    this.timers.push(setTimeout(auto, this.deps.firstCheckDelayMs ?? FIRST_CHECK_DELAY_MS));
    this.timers.push(setInterval(auto, this.deps.checkIntervalMs ?? CHECK_INTERVAL_MS));
  }

  private stopSchedule(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  private backend(): UpdaterBackend {
    if (this.backendInstance) return this.backendInstance;
    const b = this.deps.backend();
    b.onProgress((p) => {
      if (this.status.kind !== 'downloading') return;
      this.status = {
        ...this.status,
        progress: {
          percent: clampPercent(p.percent),
          transferred: Math.max(0, p.transferred),
          total: Math.max(0, p.total),
          bytesPerSecond: Math.max(0, p.bytesPerSecond),
        },
      };
      // Progress can arrive many times a second; the page needs a few updates a second at most.
      const now = Date.now();
      if (now - this.lastProgressSent >= 250) {
        this.lastProgressSent = now;
        this.emit();
      }
    });
    b.onError((error) => {
      this.deps.log?.(`Updater error: ${describe(error)}`);
      if (!this.installing || this.status.kind !== 'downloaded') return;
      this.installing = false;
      const release = this.status.release;
      this.set({
        kind: 'error',
        during: 'install',
        code: 'UPDATE_INSTALL_FAILED',
        message: 'Couldn’t install the update.',
        hint: 'Shipcove is still on the version you had. Try again, or download the new version from GitHub.',
        release,
      });
    });
    this.backendInstance = b;
    return b;
  }

  private set(status: UpdateStatus): void {
    this.status = status;
    this.emit();
  }

  private summarise(info: UpdateInfoLike): ReleaseSummary {
    const ext = updateFileExtension(this.deps.support.installKind);
    const file = ext ? info.files?.find((f) => f.url.endsWith(ext)) : undefined;
    return {
      version: info.version,
      ...(info.releaseDate ? { releaseDate: info.releaseDate } : {}),
      notes: releaseNotesToText(info.releaseNotes),
      ...(typeof file?.size === 'number' ? { size: file.size } : {}),
      url: releasePageUrl(info.version),
    };
  }

  private nowIso(): string {
    return (this.deps.now?.() ?? new Date()).toISOString();
  }
}

function clampPercent(p: number): number {
  return Number.isFinite(p) ? Math.min(100, Math.max(0, p)) : 0;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface ClassifiedUpdateError {
  /** GitHub has no release with update files for this system (not a failure). */
  noRelease: boolean;
  code: string;
  message: string;
  hint?: string;
}

/** Turns an electron-updater error into words for the page. Raw messages stay in the log. */
export function classifyUpdateError(error: unknown, during: 'check' | 'download'): ClassifiedUpdateError {
  const text = `${(error as { code?: unknown })?.code ?? ''} ${describe(error)}`;
  if (
    during === 'check' &&
    /ERR_UPDATER_LATEST_VERSION_NOT_FOUND|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|No published versions|Unable to find latest version|Cannot find (latest|channel)|HttpError: 404|status(?:Code)?[ :=]+404|\b404\b/i.test(text)
  )
    return { noRelease: true, code: 'UPDATE_NO_RELEASE', message: 'No updates found.' };
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|net::ERR_|socket hang up|getaddrinfo|network/i.test(text))
    return during === 'check'
      ? { noRelease: false, code: 'UPDATE_NETWORK', message: 'Couldn’t check for updates.', hint: 'Shipcove couldn’t reach GitHub. Check your internet connection, then try again.' }
      : { noRelease: false, code: 'UPDATE_NETWORK', message: 'Couldn’t download the update.', hint: 'The connection to GitHub dropped. Nothing was installed. Check your internet connection, then try again.' };
  if (/rate limit|\b403\b|\b429\b/i.test(text))
    return { noRelease: false, code: 'UPDATE_RATE_LIMITED', message: during === 'check' ? 'Couldn’t check for updates.' : 'Couldn’t download the update.', hint: 'GitHub is limiting requests from this network for now. Try again in an hour.' };
  if (during === 'download' && /checksum|sha512|ERR_CHECKSUM/i.test(text))
    return {
      noRelease: false,
      code: 'UPDATE_CHECKSUM',
      message: 'The download didn’t match its checksum.',
      hint: 'Nothing was installed. Try again. If it keeps happening, download the new version from GitHub.',
    };
  return during === 'check'
    ? { noRelease: false, code: 'UPDATE_CHECK_FAILED', message: 'Couldn’t check for updates.', hint: 'Try again later, or look for a new version on GitHub.' }
    : { noRelease: false, code: 'UPDATE_DOWNLOAD_FAILED', message: 'Couldn’t download the update.', hint: 'Nothing was installed. Try again, or download the new version from GitHub.' };
}
