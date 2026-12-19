// Linux paths, whatever system the code runs on (the tests run on Windows too).
import { posix as path } from 'node:path';

/** The argument Shipcove is started with at sign-in, so it opens in the background. */
export const LOGIN_ARG = '--launched-at-login';

export interface LoginItemDeps {
  platform: string;
  isPackaged: boolean;
  /** The program to start: Shipcove.exe, /opt/Shipcove/shipcove, or the AppImage file. */
  execPath: string;
  env: Record<string, string | undefined>;
  homeDir: string;
  /** Electron's app.setLoginItemSettings (Windows and macOS). */
  setLoginItemSettings: (settings: { openAtLogin: boolean; args?: string[] }) => void;
  writeFile: (file: string, text: string) => Promise<void>;
  removeFile: (file: string) => Promise<void>;
}

export interface LoginItem {
  supported: boolean;
  set(enabled: boolean): Promise<void>;
}

/**
 * Starts Shipcove when the user signs in. Windows uses the Run key Electron
 * manages; Linux desktops read ~/.config/autostart/*.desktop (the XDG
 * autostart standard that GNOME, KDE, Xfce and others follow). A development
 * build would register Electron itself, so it isn't offered there.
 */
export function createLoginItem(d: LoginItemDeps): LoginItem {
  if (!d.isPackaged) return { supported: false, set: async () => undefined };
  if (d.platform === 'win32')
    return {
      supported: true,
      set: async (enabled) => d.setLoginItemSettings({ openAtLogin: enabled, args: enabled ? [LOGIN_ARG] : [] }),
    };
  if (d.platform === 'linux') {
    const file = autostartFile(d.env, d.homeDir);
    // An AppImage runs from a temporary mount; APPIMAGE is the file the user keeps.
    const program = d.env.APPIMAGE || d.execPath;
    return {
      supported: true,
      set: async (enabled) => (enabled ? d.writeFile(file, autostartEntry(program)) : d.removeFile(file)),
    };
  }
  return { supported: false, set: async () => undefined };
}

export function autostartFile(env: Record<string, string | undefined>, homeDir: string): string {
  const config = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(homeDir, '.config');
  return path.join(config, 'autostart', 'shipcove.desktop');
}

/** A desktop entry that starts Shipcove in the background. */
export function autostartEntry(program: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Shipcove',
    'Comment=Publish WordPress Studio sites to a live WordPress site',
    `Exec=${quoteExec(program)} ${LOGIN_ARG}`,
    'Icon=shipcove',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

/**
 * Quotes a path for a desktop entry's Exec line (Desktop Entry Specification,
 * "The Exec key"): inside quotes `"`, `` ` ``, `$` and `\` take a backslash,
 * `%` is doubled, and then every backslash is doubled again because the value
 * itself is a string with backslash escapes. Line breaks can't be written.
 */
export function quoteExec(program: string): string {
  if (/[\r\n]/.test(program)) throw new Error('The program path contains a line break.');
  const quoted = program.replace(/[\\"`$]/g, (c) => `\\${c}`).replace(/%/g, '%%');
  return `"${quoted.replace(/\\/g, '\\\\')}"`;
}
