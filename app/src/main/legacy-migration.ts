import fs from 'node:fs';
import path from 'node:path';

/**
 * First run after the rename from WPShip to Shipcove.
 *
 * The app's data folder is named after the app, so it moved from
 * %APPDATA%\WPShip to %APPDATA%\Shipcove on Windows (~/.config/WPShip to
 * ~/.config/Shipcove on Linux). On the first start of Shipcove, if it has no
 * saved targets or settings yet and WPShip had some, they are copied over.
 * The old folder is left exactly as it was.
 *
 * "Local State" is copied too: on Windows it holds the key (itself protected
 * by the user's account) that encrypted the saved secrets, so without it the
 * copied secrets could not be read. It must be copied before Electron reads
 * it, so this runs before the app is ready. On Linux the key lives in the
 * desktop keyring under the app's name, so copied secrets may not decrypt
 * there; the app then asks for each target's secret again (SECRET_UNREADABLE).
 */

export const LEGACY_APP_NAME = 'WPShip';
/** The name of this app's own data folder when nothing overrides it. */
export const APP_DIR_NAME = 'Shipcove';
/** Data files the app writes, copied when present. */
export const MIGRATED_FILES = ['targets.json', 'settings.json'] as const;
/** Written into the new folder once the copy is done, so it never runs twice. */
export const MARKER = 'migrated-from-wpship.json';

export interface MigrationResult {
  migrated: boolean;
  /** Why nothing was copied, when migrated is false. */
  reason?: 'custom-folder' | 'already-done' | 'nothing-to-copy' | 'already-has-data' | 'error';
  copied: string[];
  error?: string;
}

/**
 * @param userDataDir This app's data folder (Electron's 'userData' path). WPShip's
 *   is the 'WPShip' folder next to it. Nothing is copied when the folder is not the
 *   default 'Shipcove' one (--user-data-dir, tests): such a run starts empty.
 */
export function migrateLegacyUserData(userDataDir: string, now: () => Date = () => new Date()): MigrationResult {
  if (path.basename(path.resolve(userDataDir)).toLowerCase() !== APP_DIR_NAME.toLowerCase()) {
    return { migrated: false, reason: 'custom-folder', copied: [] };
  }
  const oldDir = path.join(path.dirname(path.resolve(userDataDir)), LEGACY_APP_NAME);
  try {
    if (fs.existsSync(path.join(userDataDir, MARKER))) return { migrated: false, reason: 'already-done', copied: [] };
    const present = MIGRATED_FILES.filter((f) => isFile(path.join(oldDir, f)));
    if (present.length === 0) return { migrated: false, reason: 'nothing-to-copy', copied: [] };
    if (MIGRATED_FILES.some((f) => fs.existsSync(path.join(userDataDir, f)))) {
      // Shipcove already has its own data: never mix the two.
      return { migrated: false, reason: 'already-has-data', copied: [] };
    }

    fs.mkdirSync(userDataDir, { recursive: true });
    const copied: string[] = [];
    // Local State first: the data files are useless on Windows without it.
    for (const name of ['Local State', ...present]) {
      const src = path.join(oldDir, name);
      if (!isFile(src)) continue;
      const dst = path.join(userDataDir, name);
      const tmp = `${dst}.${process.pid}.migrating`;
      fs.copyFileSync(src, tmp);
      fs.renameSync(tmp, dst);
      copied.push(name);
    }
    fs.writeFileSync(
      path.join(userDataDir, MARKER),
      JSON.stringify({ from: oldDir, at: now().toISOString(), files: copied }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );
    return { migrated: true, copied };
  } catch (error) {
    // Never stop the app from starting; it starts empty, as on a new install.
    return { migrated: false, reason: 'error', copied: [], error: (error as Error).message };
  }
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}
