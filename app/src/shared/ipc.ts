import type {
  ConnectionResult,
  DeployOptions,
  EngineStatus,
  HistoryEntry,
  IpcResult,
  PublishPreview,
  PullOptions,
  PullUndoInfo,
  RunKind,
  RunMessage,
  RunStarted,
  StorageStatus,
  StudioSite,
  TargetInput,
  TargetPublic,
} from './types';
import type { LastSelection, Preferences } from './preferences';
import type { UpdateState } from './updates';

/** Every channel the renderer may invoke. Main registers exactly these. */
export const IPC = {
  appInfo: 'shipcove:app:info',
  sitesDetect: 'shipcove:sites:detect',
  sitesAddPath: 'shipcove:sites:add-path',
  sitesRemovePath: 'shipcove:sites:remove-path',
  sitesPickFolder: 'shipcove:sites:pick-folder',
  sitesExcludeRules: 'shipcove:sites:exclude-rules',
  sitesSetExcludeRules: 'shipcove:sites:set-exclude-rules',
  targetsList: 'shipcove:targets:list',
  targetsCreate: 'shipcove:targets:create',
  targetsUpdate: 'shipcove:targets:update',
  targetsDelete: 'shipcove:targets:delete',
  targetsTest: 'shipcove:targets:test',
  deployStart: 'shipcove:deploy:start',
  publishPreview: 'shipcove:publish:preview',
  runCancel: 'shipcove:run:cancel',
  historyList: 'shipcove:history:list',
  rollbackStart: 'shipcove:rollback:start',
  pullStart: 'shipcove:pull:start',
  pullUndoInfo: 'shipcove:pull:undo-info',
  pullUndo: 'shipcove:pull:undo',
  jobResume: 'shipcove:job:resume',
  jobCancel: 'shipcove:job:cancel',
  pluginSaveZip: 'shipcove:plugin:save-zip',
  logSave: 'shipcove:log:save',
  windowSetTheme: 'shipcove:window:set-theme',
  clipboardReadConnection: 'shipcove:clipboard:read-connection',
  settingsGet: 'shipcove:settings:get',
  settingsSet: 'shipcove:settings:set',
  settingsRememberSelection: 'shipcove:settings:remember-selection',
  settingsPublishChoices: 'shipcove:settings:publish-choices',
  settingsRememberPublishChoices: 'shipcove:settings:remember-publish-choices',
  updatesState: 'shipcove:updates:state',
  updatesCheck: 'shipcove:updates:check',
  updatesDownload: 'shipcove:updates:download',
  updatesCancel: 'shipcove:updates:cancel',
  updatesInstall: 'shipcove:updates:install',
} as const;

/** The channels main pushes on. */
export const RUN_CHANNEL = 'shipcove:run:message';
export const UPDATE_CHANNEL = 'shipcove:updates:changed';

export interface AppInfo {
  version: string;
  platform: string;
  /** For the About tab: Electron's version, the processor type and the operating system. */
  electronVersion?: string;
  arch?: string;
  osVersion?: string;
  engine: EngineStatus;
  storage: StorageStatus;
}

export interface DetectResult {
  sites: StudioSite[];
  /** Paths the user added by hand, kept across restarts. */
  manualPaths: string[];
  /** Places detection looked, for the "where did you look" line. */
  searched: string[];
  /** Per-path problems (unreadable folder, not a WordPress site). */
  warnings: string[];
}

export type WindowTheme = 'light' | 'dark';

/**
 * What the Paste button found on the clipboard. Main only hands over text that
 * looks like a Shipcove connection string, so nothing else on the clipboard
 * reaches the page.
 */
export type ClipboardConnection = { status: 'found'; text: string } | { status: 'empty' } | { status: 'other' };

/** What the Settings screen shows and what this computer supports. */
export interface SettingsView {
  preferences: Preferences;
  /** False until a preference was saved once; the page then carries over its old light/dark choice. */
  preferencesSaved: boolean;
  lastSelection: LastSelection;
  supports: { launchAtLogin: boolean; tray: boolean };
}

/** The API the preload script exposes as window.shipcove. */
export interface ShipcoveApi {
  appInfo(): Promise<IpcResult<AppInfo>>;
  detectSites(): Promise<IpcResult<DetectResult>>;
  addSitePath(path: string): Promise<IpcResult<DetectResult>>;
  removeSitePath(path: string): Promise<IpcResult<DetectResult>>;
  pickSiteFolder(): Promise<IpcResult<string | null>>;
  /** A Studio site's "Don't publish" list: rules relative to wp-content, in gitignore syntax. Empty when it has none. */
  excludeRules(siteId: string): Promise<IpcResult<string[]>>;
  /** Saves a site's "Don't publish" list (an empty list removes it) and returns it as saved. */
  setExcludeRules(siteId: string, rules: string[]): Promise<IpcResult<string[]>>;
  listTargets(): Promise<IpcResult<TargetPublic[]>>;
  createTarget(input: TargetInput): Promise<IpcResult<TargetPublic>>;
  updateTarget(id: string, input: TargetInput): Promise<IpcResult<TargetPublic>>;
  deleteTarget(id: string): Promise<IpcResult<true>>;
  testTarget(id: string): Promise<IpcResult<ConnectionResult>>;
  startDeploy(siteId: string, targetId: string, options: DeployOptions): Promise<IpcResult<RunStarted>>;
  /** What publishing this site would send, before anything is exported or uploaded. */
  previewPublish(siteId: string): Promise<IpcResult<PublishPreview>>;
  cancelRun(runId: string): Promise<IpcResult<true>>;
  listHistory(targetId: string): Promise<IpcResult<HistoryEntry[]>>;
  startRollback(targetId: string, deploymentId: string): Promise<IpcResult<RunStarted>>;
  /** Replaces a Studio site with the live site of a target host, as a run. A copy of the Studio site is kept first. */
  startPull(siteId: string, targetId: string, options: PullOptions): Promise<IpcResult<RunStarted>>;
  /** The last pull into this Studio site that Undo can take back, or null. */
  pullUndoInfo(siteId: string): Promise<IpcResult<PullUndoInfo | null>>;
  /** Puts the Studio site back as it was before its last pull. */
  undoPull(siteId: string): Promise<IpcResult<true>>;
  /** Finishes a publish or rollback left unfinished on the server, as a run like any other. */
  resumeJob(targetId: string, jobId: string, kind: RunKind): Promise<IpcResult<RunStarted>>;
  /** Cancels a job on the server that has not started applying. Returns the job as it is now. */
  cancelJob(targetId: string, jobId: string): Promise<IpcResult<HistoryEntry>>;
  /** Saves the bundled receiver plugin ZIP where the user picks. Null when cancelled. */
  saveReceiverPlugin(): Promise<IpcResult<string | null>>;
  /** Asks where to save a run's activity log and writes it there. The path, or null when cancelled. */
  saveLog(lines: string, kind: RunKind, startedAt: string): Promise<IpcResult<string | null>>;
  /** Matches the window's title bar buttons to the app's light or dark theme. */
  setTheme(theme: WindowTheme): Promise<IpcResult<true>>;
  /** Reads a Shipcove connection string from the clipboard, for the Paste button. */
  readConnectionString(): Promise<IpcResult<ClipboardConnection>>;
  getSettings(): Promise<IpcResult<SettingsView>>;
  /** Saves some preferences and applies them (start at sign-in, tray, updates). */
  setPreferences(change: Partial<Preferences>): Promise<IpcResult<SettingsView>>;
  /** Remembers the chosen site and target host, when the user has that preference on. */
  rememberSelection(selection: LastSelection): Promise<IpcResult<true>>;
  /** The choices of the last publish to this target host ("Keep production's user accounts", live data to keep), or null before the first. */
  publishChoices(targetId: string): Promise<IpcResult<DeployOptions | null>>;
  /** Saves the switches of a publish that started, so the next publish to this target host starts with them. */
  rememberPublishChoices(targetId: string, choice: DeployOptions): Promise<IpcResult<true>>;
  updateState(): Promise<IpcResult<UpdateState>>;
  checkForUpdates(): Promise<IpcResult<UpdateState>>;
  /** Downloads the update found by the last check. Only after the user asks. */
  downloadUpdate(): Promise<IpcResult<UpdateState>>;
  cancelUpdateDownload(): Promise<IpcResult<UpdateState>>;
  /** Quits and installs the downloaded update. Refused while a publish or rollback runs. */
  installUpdate(): Promise<IpcResult<true>>;
  /** Subscribe to update state changes. Returns an unsubscribe function. */
  onUpdateState(listener: (state: UpdateState) => void): () => void;
  /** The folder path of a file or folder dropped on the page. */
  pathForFile(file: File): string;
  /** Subscribe to run events. Returns an unsubscribe function. */
  onRunMessage(listener: (message: RunMessage) => void): () => void;
}
