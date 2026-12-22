import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, RUN_CHANNEL, UPDATE_CHANNEL, type ShipcoveApi } from '../shared/ipc';
import type { RunMessage } from '../shared/types';
import type { UpdateState } from '../shared/updates';

/**
 * The only bridge between the page and the main process. It exposes named
 * functions, never ipcRenderer itself, so the page can't reach other channels.
 */
const api: ShipcoveApi = {
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
  detectSites: () => ipcRenderer.invoke(IPC.sitesDetect),
  addSitePath: (path) => ipcRenderer.invoke(IPC.sitesAddPath, path),
  removeSitePath: (path) => ipcRenderer.invoke(IPC.sitesRemovePath, path),
  pickSiteFolder: () => ipcRenderer.invoke(IPC.sitesPickFolder),
  excludeRules: (siteId) => ipcRenderer.invoke(IPC.sitesExcludeRules, siteId),
  setExcludeRules: (siteId, rules) => ipcRenderer.invoke(IPC.sitesSetExcludeRules, siteId, rules),
  listTargets: () => ipcRenderer.invoke(IPC.targetsList),
  createTarget: (input) => ipcRenderer.invoke(IPC.targetsCreate, input),
  updateTarget: (id, input) => ipcRenderer.invoke(IPC.targetsUpdate, id, input),
  deleteTarget: (id) => ipcRenderer.invoke(IPC.targetsDelete, id),
  testTarget: (id) => ipcRenderer.invoke(IPC.targetsTest, id),
  startDeploy: (siteId, targetId, options) => ipcRenderer.invoke(IPC.deployStart, siteId, targetId, options),
  previewPublish: (siteId) => ipcRenderer.invoke(IPC.publishPreview, siteId),
  cancelRun: (runId) => ipcRenderer.invoke(IPC.runCancel, runId),
  listHistory: (targetId) => ipcRenderer.invoke(IPC.historyList, targetId),
  startRollback: (targetId, deploymentId) => ipcRenderer.invoke(IPC.rollbackStart, targetId, deploymentId),
  startPull: (siteId, targetId, options) => ipcRenderer.invoke(IPC.pullStart, siteId, targetId, options),
  pullUndoInfo: (siteId) => ipcRenderer.invoke(IPC.pullUndoInfo, siteId),
  undoPull: (siteId) => ipcRenderer.invoke(IPC.pullUndo, siteId),
  resumeJob: (targetId, jobId, kind) => ipcRenderer.invoke(IPC.jobResume, targetId, jobId, kind),
  cancelJob: (targetId, jobId) => ipcRenderer.invoke(IPC.jobCancel, targetId, jobId),
  saveReceiverPlugin: () => ipcRenderer.invoke(IPC.pluginSaveZip),
  saveLog: (lines, kind, startedAt) => ipcRenderer.invoke(IPC.logSave, lines, kind, startedAt),
  setTheme: (theme) => ipcRenderer.invoke(IPC.windowSetTheme, theme),
  readConnectionString: () => ipcRenderer.invoke(IPC.clipboardReadConnection),
  getSettings: () => ipcRenderer.invoke(IPC.settingsGet),
  setPreferences: (change) => ipcRenderer.invoke(IPC.settingsSet, change),
  rememberSelection: (selection) => ipcRenderer.invoke(IPC.settingsRememberSelection, selection),
  publishChoices: (targetId) => ipcRenderer.invoke(IPC.settingsPublishChoices, targetId),
  rememberPublishChoices: (targetId, choice) => ipcRenderer.invoke(IPC.settingsRememberPublishChoices, targetId, choice),
  updateState: () => ipcRenderer.invoke(IPC.updatesState),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updatesCheck),
  downloadUpdate: () => ipcRenderer.invoke(IPC.updatesDownload),
  cancelUpdateDownload: () => ipcRenderer.invoke(IPC.updatesCancel),
  installUpdate: () => ipcRenderer.invoke(IPC.updatesInstall),
  onUpdateState: (listener) => {
    const wrapped = (_event: IpcRendererEvent, state: UpdateState) => listener(state);
    ipcRenderer.on(UPDATE_CHANNEL, wrapped);
    return () => ipcRenderer.removeListener(UPDATE_CHANNEL, wrapped);
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
  onRunMessage: (listener) => {
    const wrapped = (_event: IpcRendererEvent, message: RunMessage) => listener(message);
    ipcRenderer.on(RUN_CHANNEL, wrapped);
    return () => ipcRenderer.removeListener(RUN_CHANNEL, wrapped);
  },
};

contextBridge.exposeInMainWorld('shipcove', api);
