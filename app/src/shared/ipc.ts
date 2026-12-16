import type {
  ConnectionResult,
  DeployOptions,
  EngineStatus,
  HistoryEntry,
  IpcResult,
  RunMessage,
  RunStarted,
  StorageStatus,
  StudioSite,
  TargetInput,
  TargetPublic,
} from './types';

/** Every channel the renderer may invoke. Main registers exactly these. */
export const IPC = {
  appInfo: 'wpship:app:info',
  sitesDetect: 'wpship:sites:detect',
  sitesAddPath: 'wpship:sites:add-path',
  sitesRemovePath: 'wpship:sites:remove-path',
  sitesPickFolder: 'wpship:sites:pick-folder',
  targetsList: 'wpship:targets:list',
  targetsCreate: 'wpship:targets:create',
  targetsUpdate: 'wpship:targets:update',
  targetsDelete: 'wpship:targets:delete',
  targetsTest: 'wpship:targets:test',
  deployStart: 'wpship:deploy:start',
  runCancel: 'wpship:run:cancel',
  historyList: 'wpship:history:list',
  rollbackStart: 'wpship:rollback:start',
  pluginSaveZip: 'wpship:plugin:save-zip',
  windowSetTheme: 'wpship:window:set-theme',
  clipboardReadConnection: 'wpship:clipboard:read-connection',
} as const;

/** The one channel main pushes on. */
export const RUN_CHANNEL = 'wpship:run:message';

export interface AppInfo {
  version: string;
  platform: string;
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
 * looks like a WPShip connection string, so nothing else on the clipboard
 * reaches the page.
 */
export type ClipboardConnection = { status: 'found'; text: string } | { status: 'empty' } | { status: 'other' };

/** The API the preload script exposes as window.wpship. */
export interface WPShipApi {
  appInfo(): Promise<IpcResult<AppInfo>>;
  detectSites(): Promise<IpcResult<DetectResult>>;
  addSitePath(path: string): Promise<IpcResult<DetectResult>>;
  removeSitePath(path: string): Promise<IpcResult<DetectResult>>;
  pickSiteFolder(): Promise<IpcResult<string | null>>;
  listTargets(): Promise<IpcResult<TargetPublic[]>>;
  createTarget(input: TargetInput): Promise<IpcResult<TargetPublic>>;
  updateTarget(id: string, input: TargetInput): Promise<IpcResult<TargetPublic>>;
  deleteTarget(id: string): Promise<IpcResult<true>>;
  testTarget(id: string): Promise<IpcResult<ConnectionResult>>;
  startDeploy(siteId: string, targetId: string, options: DeployOptions): Promise<IpcResult<RunStarted>>;
  cancelRun(runId: string): Promise<IpcResult<true>>;
  listHistory(targetId: string): Promise<IpcResult<HistoryEntry[]>>;
  startRollback(targetId: string, deploymentId: string): Promise<IpcResult<RunStarted>>;
  /** Saves the bundled receiver plugin ZIP where the user picks. Null when cancelled. */
  saveReceiverPlugin(): Promise<IpcResult<string | null>>;
  /** Matches the window's title bar buttons to the app's light or dark theme. */
  setTheme(theme: WindowTheme): Promise<IpcResult<true>>;
  /** Reads a WPShip connection string from the clipboard, for the Paste button. */
  readConnectionString(): Promise<IpcResult<ClipboardConnection>>;
  /** The folder path of a file or folder dropped on the page. */
  pathForFile(file: File): string;
  /** Subscribe to run events. Returns an unsubscribe function. */
  onRunMessage(listener: (message: RunMessage) => void): () => void;
}
