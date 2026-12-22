/**
 * The choices on the Settings screen. Main keeps them in settings.json (see
 * main/settings-store.ts); the renderer reads and changes them over IPC.
 */

import { isPlainObject } from './validation';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface Preferences {
  /** System follows the operating system's light or dark setting. */
  theme: ThemePreference;
  /** Start Shipcove when the user signs in to the computer. */
  launchAtLogin: boolean;
  /** Closing the window keeps Shipcove running in the system tray. */
  minimizeToTray: boolean;
  /** Show a desktop notification when a publish or rollback ends while Shipcove isn't in front. */
  notifyWhenDone: boolean;
  /** Open with the Studio site and target host that were chosen last. */
  rememberLastSelection: boolean;
  /** Ask before removing a target host or a site folder. Publish and roll back always ask. */
  confirmRemovals: boolean;
  /** Look for a new version on start-up and every few hours. Nothing downloads without the user. */
  autoCheckUpdates: boolean;
  /** Offer test releases (GitHub pre-releases). Every Shipcove release is one for now. */
  includePrereleases: boolean;
  /** Upload only the files that changed since the last publish from this computer (Receiver 1.3.0). */
  sendChangedFilesOnly: boolean;
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = Object.freeze({
  theme: 'system',
  launchAtLogin: false,
  minimizeToTray: false,
  notifyWhenDone: true,
  rememberLastSelection: true,
  confirmRemovals: true,
  autoCheckUpdates: true,
  includePrereleases: true,
  sendChangedFilesOnly: true,
});

/** The Studio site and target host chosen last, restored when rememberLastSelection is on. */
export interface LastSelection {
  siteId?: string;
  targetId?: string;
}

const BOOLEAN_KEYS = [
  'launchAtLogin',
  'minimizeToTray',
  'notifyWhenDone',
  'rememberLastSelection',
  'confirmRemovals',
  'autoCheckUpdates',
  'includePrereleases',
  'sendChangedFilesOnly',
] as const satisfies ReadonlyArray<keyof Preferences>;

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Preferences read from disk: every missing or wrong value falls back to its default. */
export function sanitizePreferences(raw: unknown): Preferences {
  const out: Preferences = { ...DEFAULT_PREFERENCES };
  if (!isPlainObject(raw)) return out;
  if (isThemePreference(raw.theme)) out.theme = raw.theme;
  for (const key of BOOLEAN_KEYS) if (typeof raw[key] === 'boolean') out[key] = raw[key];
  return out;
}

/**
 * A change sent by the renderer. Unknown keys or wrong types make the whole
 * change invalid (null), so nothing half-applies.
 */
export function parsePreferenceChange(raw: unknown): Partial<Preferences> | null {
  if (!isPlainObject(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length === 0 || entries.length > 10) return null;
  const change: Partial<Preferences> = {};
  for (const [key, value] of entries) {
    if (key === 'theme') {
      if (!isThemePreference(value)) return null;
      change.theme = value;
    } else if ((BOOLEAN_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== 'boolean') return null;
      change[key as (typeof BOOLEAN_KEYS)[number]] = value;
    } else {
      return null;
    }
  }
  return change;
}
