import { autoUpdater, CancellationToken } from 'electron-updater';
import type { InstallKind } from '../shared/updates';
import type { UpdaterBackend } from './updater';

/**
 * The real updater: electron-updater reading Shipcove's GitHub Releases.
 * The feed (owner and repository) comes from resources/app-update.yml, which
 * electron-builder writes from installer/electron-builder.yml. The repository
 * is public, so no token is used or stored anywhere.
 */
export function createUpdaterBackend(installKind: InstallKind, log: (message: string) => void): UpdaterBackend {
  // Nothing downloads until the user presses Download update.
  autoUpdater.autoDownload = false;
  // A downloaded Windows or AppImage update installs when Shipcove quits. A .deb
  // needs the user's password, so it installs only when they press the button.
  autoUpdater.autoInstallOnAppQuit = installKind === 'nsis' || installKind === 'appimage';
  autoUpdater.allowDowngrade = false;
  autoUpdater.fullChangelog = false;
  autoUpdater.logger = {
    info: (m?: unknown) => log(String(m)),
    warn: (m?: unknown) => log(String(m)),
    error: (m?: unknown) => log(String(m)),
  };

  return {
    setAllowPrerelease: (allow) => {
      autoUpdater.allowPrerelease = allow;
    },
    checkForUpdates: async () => {
      const result = await autoUpdater.checkForUpdates();
      return result ? { isUpdateAvailable: result.isUpdateAvailable, updateInfo: result.updateInfo } : null;
    },
    downloadUpdate: (token) => autoUpdater.downloadUpdate(token as CancellationToken),
    newCancelToken: () => new CancellationToken(),
    quitAndInstall: (isSilent, isForceRunAfter) => autoUpdater.quitAndInstall(isSilent, isForceRunAfter),
    onProgress: (listener) => {
      autoUpdater.on('download-progress', listener);
    },
    onError: (listener) => {
      // Without an 'error' listener an updater error would crash the main process.
      autoUpdater.on('error', listener);
    },
  };
}
