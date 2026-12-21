import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerSaveBlocker, safeStorage, Tray } from 'electron';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEngine } from './engine';
import { toErrorPayload } from './errors';
import { createHandlers } from './handlers';
import { RunManager } from './run-manager';
import { runNotice, shouldNotify } from './run-notice';
import { quitPrompt, RunGuard } from './run-guard';
import { migrateLegacyUserData } from './legacy-migration';
import { hardenApp, isTrustedSender } from './security';
import { SettingsStore } from './settings-store';
import { runStartup } from './startup';
import { TargetsStore } from './targets-store';
import { LiveTreeStore } from './live-tree-store';
import { createLoginItem, LOGIN_ARG } from './login-item';
import { detectUpdateSupport } from './update-support';
import { UpdateService } from './updater';
import { createUpdaterBackend } from './updater-backend';
import { IPC, RUN_CHANNEL, UPDATE_CHANNEL, type WindowTheme } from '../shared/ipc';
import type { IpcResult, RunMessage, RunOutcome, RunStarted } from '../shared/types';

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
let tray: Tray | null = null;
/** Set when Shipcove is really quitting, so closing the window isn't sent to the tray. */
let quitting = false;
/** Asks before quitting during a publish or rollback, and keeps the computer awake while one runs. */
let guard: RunGuard | null = null;
/** Started at sign-in: open in the background (minimised, or in the tray). */
const launchedAtLogin = process.argv.includes(LOGIN_ARG);

/** Title bar colours per theme; they match the dark frame (--c-chrome in styles.css) the page draws around its content. */
const TITLE_BAR = {
  light: { color: '#1e1e1e', symbolColor: '#a7aaad', background: '#1e1e1e' },
  dark: { color: '#08090c', symbolColor: '#a4acb9', background: '#08090c' },
} as const;
const TITLE_BAR_HEIGHT = 40;
const isMac = process.platform === 'darwin';
/** Matches appId in installer/electron-builder.yml; Windows shows notifications only for an app with this id. */
const APP_USER_MODEL_ID = 'io.github.sayandey18.shipcove';
/** The last desktop notification, kept so its click handler isn't garbage collected. */
let lastNotice: Notification | null = null;

function setWindowTheme(theme: WindowTheme): void {
  nativeTheme.themeSource = theme;
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  const c = TITLE_BAR[theme];
  win.setBackgroundColor(c.background);
  if (!isMac) win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: TITLE_BAR_HEIGHT });
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow({ background: false });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** The tray icon, while "Minimize to the system tray" is on. */
function setTray(enabled: boolean): void {
  if (!enabled) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (tray) return;
  const size = process.platform === 'win32' ? 16 : 22;
  tray = new Tray(nativeImage.createFromPath(WINDOW_ICON).resize({ width: size, height: size }));
  tray.setToolTip('Shipcove');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Shipcove', click: showWindow },
      { type: 'separator' },
      {
        label: 'Quit Shipcove',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

function createWindow({ background }: { background: boolean }): BrowserWindow {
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
  win.once('ready-to-show', () => {
    // Started at sign-in: stay in the tray when it's on, otherwise start minimised.
    if (!background) win.show();
    else if (!tray) {
      win.showInactive();
      win.minimize();
    }
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  // With the tray on, closing the window keeps Shipcove (and any publish) running.
  win.on('close', (event) => {
    if (tray && !quitting) {
      event.preventDefault();
      win.hide();
      return;
    }
    // With the tray off, closing the window quits: ask first while a run is going.
    if (guard && !guard.requestQuit()) event.preventDefault();
  });
  win.loadFile(RENDERER_INDEX).catch((e: unknown) => console.error(`Could not load the app page: ${String(e)}`));
  return win;
}

app.on('second-instance', () => showWindow());
app.on('before-quit', (event) => {
  // Quit from the tray menu, the keyboard or the system: ask first while a run is going.
  if (guard && !guard.requestQuit()) {
    event.preventDefault();
    quitting = false;
    return;
  }
  quitting = true;
});

void app.whenReady().then(() =>
  runStartup(start, {
    showErrorBox: (title, content) => dialog.showErrorBox(title, content),
    log: (line) => console.error(line),
    exit: (code) => app.exit(code),
  }),
);

async function start(): Promise<void> {
  // Windows needs the app's id before it shows a notification; unpackaged runs use the Electron binary's path.
  if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? APP_USER_MODEL_ID : process.execPath);
  const userData = app.getPath('userData');
  const toPage = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  };
  let updates: UpdateService | null = null;
  const send = (message: RunMessage) => {
    toPage(RUN_CHANNEL, message);
    // A finished publish or rollback may unblock "Restart to install".
    if (message.kind === 'finished') queueMicrotask(() => updates?.emit());
  };
  const runs: RunManager = new RunManager(send, {
    started: () => guard?.runStarted(),
    ended: () => guard?.runEnded(),
    finished: (info, outcome) => {
      notifyRunEnded(info, outcome).catch((e: unknown) => console.warn(`Could not show the notification: ${String(e)}`));
    },
  });
  guard = new RunGuard({
    current: () => runs.current(),
    cancel: (runId) => runs.cancel(runId),
    whenIdle: (ms) => runs.whenIdle(ms),
    confirmQuit: async (kind) => {
      const words = quitPrompt(kind);
      const options = {
        type: 'warning' as const,
        title: words.title,
        message: words.message,
        detail: words.detail,
        buttons: words.buttons,
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      // Show the window too, so the question isn't asked over a hidden app.
      if (mainWindow && !mainWindow.isDestroyed()) {
        showWindow();
        return (await dialog.showMessageBox(mainWindow, options)).response === 1;
      }
      return (await dialog.showMessageBox(options)).response === 1;
    },
    quit: () => {
      quitting = true;
      app.quit();
    },
    // Keeps the system from sleeping; the screen may still turn off.
    powerSave: {
      start: () => powerSaveBlocker.start('prevent-app-suspension'),
      stop: (id) => {
        if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
      },
    },
    log: (line) => console.warn(line),
  });
  const settings = new SettingsStore(path.join(userData, 'settings.json'));
  const targets = new TargetsStore(path.join(userData, 'targets.json'), safeStorage);

  /** Tells someone who isn't looking at Shipcove (window hidden in the tray, minimised or behind another) that a run ended. */
  async function notifyRunEnded(info: RunStarted, outcome: RunOutcome): Promise<void> {
    const win = mainWindow;
    const windowInFront = !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused();
    const enabled = (await settings.get()).preferences.notifyWhenDone;
    if (!shouldNotify({ enabled, supported: Notification.isSupported(), windowInFront })) return;
    const name = await targets.get(info.targetId).then(
      (t) => t.name,
      () => undefined,
    );
    const notice = runNotice(info, outcome, name);
    if (!notice) return;
    const shown = new Notification({ title: notice.title, body: notice.body, ...(isMac ? {} : { icon: WINDOW_ICON }) });
    shown.on('click', showWindow);
    // One at a time: a newer run's notice replaces the last one.
    lastNotice?.close();
    shown.show();
    lastNotice = shown;
  }

  const support = detectUpdateSupport({
    platform: process.platform,
    isPackaged: app.isPackaged,
    env: process.env,
    resourcesPath: process.resourcesPath,
    exists: existsSync,
    readText: (file) => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
  });
  updates = new UpdateService({
    support,
    currentVersion: app.getVersion(),
    backend: () => createUpdaterBackend(support.installKind, (m) => console.log(`[updater] ${m}`)),
    isRunActive: () => runs.current() !== null,
    send: (state) => toPage(UPDATE_CHANNEL, state),
    beforeInstall: () => {
      quitting = true;
      setTray(false);
    },
    log: (m) => console.log(`[updater] ${m}`),
  });
  const loginItem = createLoginItem({
    platform: process.platform,
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    env: process.env,
    homeDir: os.homedir(),
    setLoginItemSettings: (s) => app.setLoginItemSettings(s),
    writeFile: async (file, text) => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text, 'utf8');
    },
    removeFile: (file) => fs.rm(file, { force: true }),
  });
  // Tray icons work on Windows and on Linux desktops with a status area (most
  // need AppIndicator support on GNOME). macOS isn't a Shipcove platform.
  const traySupported = process.platform === 'win32' || process.platform === 'linux';

  const startup = (await settings.get()).preferences;
  if (startup.minimizeToTray && traySupported) setTray(true);
  // Rewrite the sign-in entry on each start, so it follows an AppImage that was moved or updated.
  if (startup.launchAtLogin && loginItem.supported) void loginItem.set(true).catch((e: unknown) => console.warn(`Could not refresh the sign-in entry: ${String(e)}`));
  updates.configure(startup);

  const handlers = createHandlers({
    engine: createEngine(),
    targets,
    settings,
    runs,
    appVersion: app.getVersion(),
    platform: process.platform,
    workDir: path.join(app.getPath('temp'), 'shipcove-work'),
    liveTrees: new LiveTreeStore(path.join(userData, 'live-trees')),
    pullBackupRoot: path.join(userData, 'pull-backups'),
    receiverZip: app.isPackaged ? path.join(process.resourcesPath, 'shipcove-receiver.zip') : (process.env.SHIPCOVE_RECEIVER_ZIP ?? process.env.WPSHIP_RECEIVER_ZIP ?? null),
    pickSaveFile: async (defaultName) => {
      const options = { title: 'Save the Shipcove receiver plugin', defaultPath: defaultName, filters: [{ name: 'ZIP', extensions: ['zip'] }] };
      const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
      return result.canceled || !result.filePath ? null : result.filePath;
    },
    pickLogFile: async (defaultName) => {
      const options = {
        title: 'Save the activity log',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [
          { name: 'Log file', extensions: ['log'] },
          { name: 'Text file', extensions: ['txt'] },
        ],
      };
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
    updates,
    loginItem,
    tray: { supported: traySupported, apply: (enabled) => setTray(enabled && traySupported) },
    electronVersion: process.versions.electron,
    arch: process.arch,
    osVersion: `${os.type()} ${os.release()}`,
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
        const payload = toErrorPayload(error);
        // Expected failures carry a code and are shown to the user; log only the
        // unexpected ones. The message is already scrubbed of secrets.
        if (payload.code === 'UNEXPECTED') console.error(`[ipc] ${channel} failed: ${payload.message}`);
        return { ok: false, error: payload };
      }
    });
  }

  mainWindow = createWindow({ background: launchedAtLogin });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow({ background: false });
  });
}

app.on('window-all-closed', () => {
  // With the tray on, Shipcove keeps running until it's quit from the tray menu.
  if (process.platform !== 'darwin' && !tray) app.quit();
});
