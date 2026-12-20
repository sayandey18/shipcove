import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isPlainObject, isValidId } from '../shared/validation';
import { DEFAULT_PREFERENCES, sanitizePreferences, type LastSelection, type Preferences } from '../shared/preferences';

export interface Settings {
  /** Site folders the user added by hand. */
  manualSitePaths: string[];
  /** The choices on the Settings screen. */
  preferences: Preferences;
  /**
   * False until a preference has been saved once. Until then preferences are
   * the defaults and are not written to disk, so the renderer can carry over
   * the light/dark choice it kept before the Settings screen existed.
   */
  preferencesSaved: boolean;
  /** The Studio site and target host chosen last. */
  lastSelection: LastSelection;
}

function defaults(): Settings {
  return { manualSitePaths: [], preferences: { ...DEFAULT_PREFERENCES }, preferencesSaved: false, lastSelection: {} };
}

/** Small JSON settings file in the app's user data folder. Holds no secrets. */
export class SettingsStore {
  private cache: Settings | null = null;

  constructor(private readonly file: string) {}

  async get(): Promise<Settings> {
    if (this.cache) return this.cache;
    let raw: string;
    try {
      raw = await fs.readFile(this.file, 'utf8');
    } catch {
      this.cache = defaults();
      return this.cache;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    if (!isPlainObject(parsed)) {
      // Keep the unreadable file for inspection rather than overwriting it silently, as TargetsStore does.
      await fs.rename(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => undefined);
      this.cache = defaults();
      return this.cache;
    }
    const saved = isPlainObject(parsed.preferences);
    this.cache = {
      manualSitePaths: Array.isArray(parsed.manualSitePaths)
        ? parsed.manualSitePaths.filter((p): p is string => typeof p === 'string')
        : [],
      preferences: sanitizePreferences(parsed.preferences),
      preferencesSaved: saved,
      lastSelection: sanitizeSelection(parsed.lastSelection),
    };
    return this.cache;
  }

  async update(change: (s: Settings) => Settings): Promise<Settings> {
    const next = change(await this.get());
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    const { preferencesSaved, preferences, ...rest } = next;
    const body = preferencesSaved ? { ...rest, preferences } : rest;
    await fs.writeFile(tmp, JSON.stringify(body, null, 2), 'utf8');
    await fs.rename(tmp, this.file);
    this.cache = next;
    return next;
  }
}

/** Keeps only well-formed ids; anything else is dropped. */
export function sanitizeSelection(raw: unknown): LastSelection {
  if (!isPlainObject(raw)) return {};
  return {
    ...(isValidId(raw.siteId) ? { siteId: raw.siteId } : {}),
    ...(isValidId(raw.targetId) ? { targetId: raw.targetId } : {}),
  };
}
