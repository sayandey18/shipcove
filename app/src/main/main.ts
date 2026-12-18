import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, safeStorage } from 'electron';
import path from 'node:path';
import { createEngine } from './engine';
import { toErrorPayload } from './errors';
import { createHandlers } from './handlers';
import { RunManager } from './run-manager';
import { migrateLegacyUserData } from './legacy-migration';
import { hardenApp, isTrustedSender } from './security';
import { SettingsStore } from './settings-store';
import { TargetsStore } from './targets-store';
import { IPC, RUN_CHANNEL } from '../shared/ipc';
import type { IpcResult, RunMessage } from '../shared/types';

const RENDERER_INDEX = path.join(__dirname, '..', 'renderer', 'index.html');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.cjs');
// Window icon for Linux and unpackaged runs; the packaged Windows app takes the icon from its .exe.
const WINDOW_ICON = path.join(__dirname, '..', 'renderer', 'icon.png');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // First start after the rename from WPShip: copy its saved targets and
  // settings. Must run before the app is ready (see legacy-migration.ts).
  const moved = migrateLegacyUserData(app.getPath('userData'));
  if (moved.migrated) console.log(`Copied ${moved.copied.join(', ')} from WPShip's data folder.`);
  else if (moved.reason === 'error') console.warn(`Could not copy WPShip's saved data: ${moved.error}`);
}

hardenApp(RENDERER_INDEX);

let mainWindow: BrowserWindow | null = null;

/** Title bar colours per theme; they match the dark frame (--c-chrome in styles.css) the page draws around its content. */
const TITLE_BAR = {
  light: { color: '#1e1e1e', symbolColor: '#a7aaad', background: '#1e1e1e' },
  dark: { color: '#08090c', symbolColor: '#a4acb9', background: '#08090c' },
} as const;
const TITLE_BAR_HEIGHT = 40;
const isMac = process.platform === 'darwin';

function setWindowTheme(theme: 'light' | 'dark'): void {
  nativeTheme.themeSource = theme;
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  const c = TITLE_BAR[theme];
  win.setBackgroundColor(c.background);
  if (!isMac) win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: TITLE_BAR_HEIGHT });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Shipcove',
    ...(isMac ? {} : { icon: WINDOW_ICON }),
    backgroundColor: TITLE_BAR.light.background,
    show: false,
    autoHideMenuBar: true,
    // The page draws its own title strip; Windows and Linux keep their native buttons on top of it.
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: { color: TITLE_BAR.light.color, symbolColor: TITLE_BAR.light.symbolColor, height: TITLE_BAR_HEIGHT },
        }),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  void win.loadFile(RENDERER_INDEX);
  return win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(() => {
  const userData = app.getPath('userData');
  const send = (message: RunMessage) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(RUN_CHANNEL, message);
  };

  const handlers = createHandlers({
    engine: createEngine(),
    targets: new TargetsStore(path.join(userData, 'targets.json'), safeStorage),
    settings: new SettingsStore(path.join(userData, 'settings.json')),
    runs: new RunManager(send),
    appVersion: app.getVersion(),
    platform: process.platform,
    workDir: path.join(app.getPath('temp'), 'shipcove-work'),
    receiverZip: app.isPackaged ? path.join(process.resourcesPath, 'shipcove-receiver.zip') : (process.env.SHIPCOVE_RECEIVER_ZIP ?? process.env.WPSHIP_RECEIVER_ZIP ?? null),
    pickSaveFile: async (defaultName) => {
      const options = { title: 'Save the Shipcove receiver plugin', defaultPath: defaultName, filters: [{ name: 'ZIP', extensions: ['zip'] }] };
      const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
      return result.canceled || !result.filePath ? null : result.filePath;
    },
    pickFolder: async () => {
      const options = { title: 'Choose a WordPress site folder', properties: ['openDirectory' as const] };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    setWindowTheme,
    readClipboardText: () => clipboard.readText(),
  });

  for (const channel of Object.values(IPC)) {
    const handler = handlers[channel];
    if (!handler) throw new Error(`No handler for ${channel}`);
    ipcMain.handle(channel, async (event, ...args): Promise<IpcResult<unknown>> => {
      if (!isTrustedSender(event.senderFrame?.url, RENDERER_INDEX))
        return { ok: false, error: { code: 'FORBIDDEN', message: 'Request refused.' } };
      try {
        return { ok: true, value: await handler(...args) };
      } catch (error) {
        return { ok: false, error: toErrorPayload(error) };
      }
    });
  }

  mainWindow = createWindow();
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
