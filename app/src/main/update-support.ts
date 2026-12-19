import path from 'node:path';
import type { InstallKind } from '../shared/updates';

export interface UpdateSupport {
  installKind: InstallKind;
  canInstall: boolean;
  /** Why this copy can't update itself, in plain words. */
  reason?: string;
}

export interface SupportProbe {
  platform: string;
  isPackaged: boolean;
  env: Record<string, string | undefined>;
  resourcesPath: string;
  exists: (file: string) => boolean;
  readText: (file: string) => string | null;
}

/**
 * Works out how this copy of Shipcove was installed and so whether it can
 * update itself. This mirrors how electron-updater picks its installer:
 * NSIS on Windows; on Linux the AppImage (APPIMAGE is set when one runs) or
 * the package type electron-builder writes into resources/package-type.
 */
export function detectUpdateSupport(p: SupportProbe): UpdateSupport {
  if (!p.isPackaged)
    return { installKind: 'none', canInstall: false, reason: 'This is a development build. Updates install only in copies from the Windows installer, the .deb or the AppImage.' };
  if (!p.exists(path.join(p.resourcesPath, 'app-update.yml')))
    return { installKind: 'none', canInstall: false, reason: 'This copy was built without update information, so it can’t replace itself.' };
  if (p.platform === 'win32') return { installKind: 'nsis', canInstall: true };
  if (p.platform === 'linux') {
    if (p.env.APPIMAGE) return { installKind: 'appimage', canInstall: true };
    const type = p.readText(path.join(p.resourcesPath, 'package-type'))?.trim();
    if (type === 'deb') return { installKind: 'deb', canInstall: true };
    return { installKind: 'none', canInstall: false, reason: 'This copy of Shipcove wasn’t installed from the .deb or the AppImage, so it can’t replace itself.' };
  }
  return { installKind: 'none', canInstall: false, reason: 'Shipcove updates itself on Windows and Linux only.' };
}

/** The file extension of the download that fits this install. */
export function updateFileExtension(kind: InstallKind): string | null {
  return kind === 'nsis' ? '.exe' : kind === 'appimage' ? '.AppImage' : kind === 'deb' ? '.deb' : null;
}
