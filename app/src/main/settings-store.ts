import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isPlainObject, isValidId } from '../shared/validation';
import { DEFAULT_PREFERENCES, sanitizePreferences, type LastSelection, type Preferences } from '../shared/preferences';
import { KEEP_GROUP_INFO, type DeployOptions, type KeepGroupId } from '../shared/types';
import { MAX_EXCLUDE_SITES, sanitizeRules } from '../shared/exclusions';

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
  /** The choices of the last publish to each target host, by target id, so the next publish there starts with them. */
  publishChoices: Record<string, DeployOptions>;
  /** Each Studio site's "Don't publish" list, by site id (rules relative to wp-content). */
  excludeRules: Record<string, string[]>;
  /** The last pull into each Studio site, by site id: the folder of its kept copy (inside the pull backup folder). */
  pulls: Record<string, PullRecord>;
}

export interface PullRecord {
  /** The kept copy's folder name, inside the app's pull backup folder. Never a path. */
  folder: string;
  at: string;
  sourceUrl: string;
}

/** At most this many targets' choices are kept; the oldest go first. */
export const MAX_PUBLISH_CHOICES = 100;

function defaults(): Settings {
  return { manualSitePaths: [], preferences: { ...DEFAULT_PREFERENCES }, preferencesSaved: false, lastSelection: {}, publishChoices: {}, excludeRules: {}, pulls: {} };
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
      publishChoices: sanitizePublishChoices(parsed.publishChoices),
      excludeRules: sanitizeExcludeRules(parsed.excludeRules),
      pulls: sanitizePulls(parsed.pulls),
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

/**
 * Publish choices read from disk. Unknown targets ids, wrong types and unknown
 * kinds of live data are dropped; orders are dropped when the users weren't
 * kept, as a publish would refuse that pair.
 */
export function sanitizePublishChoices(raw: unknown): Record<string, DeployOptions> {
  const out: Record<string, DeployOptions> = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, value] of Object.entries(raw).slice(-MAX_PUBLISH_CHOICES)) {
    if (!isValidId(id) || !isPlainObject(value) || typeof value.preserveUsers !== 'boolean') continue;
    out[id] = cleanPublishChoice(value.preserveUsers, value.keepData);
  }
  return out;
}

/** One target's choices, cleaned: known kinds of live data, once each. */
export function cleanPublishChoice(preserveUsers: boolean, keepData: unknown): DeployOptions {
  const known = Object.keys(KEEP_GROUP_INFO) as KeepGroupId[];
  const keep = Array.isArray(keepData)
    ? [...new Set(keepData.filter((g): g is KeepGroupId => known.includes(g as KeepGroupId)))].filter((g) => preserveUsers || !KEEP_GROUP_INFO[g].needsUsers)
    : [];
  return { preserveUsers, ...(keep.length ? { keepData: keep } : {}) };
}

/** The choices with one target's set (moved to the newest end) or removed (null), capped at MAX_PUBLISH_CHOICES. */
export function withPublishChoice(all: Record<string, DeployOptions>, targetId: string, choice: DeployOptions | null): Record<string, DeployOptions> {
  const rest = Object.entries(all).filter(([id]) => id !== targetId);
  if (choice) rest.push([targetId, cleanPublishChoice(choice.preserveUsers, choice.keepData)]);
  return Object.fromEntries(rest.slice(-MAX_PUBLISH_CHOICES));
}

/** Every site's "Don't publish" list read from disk: valid site ids and usable rules only, newest sites kept. */
export function sanitizeExcludeRules(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, value] of Object.entries(raw).slice(-MAX_EXCLUDE_SITES)) {
    if (!isValidId(id)) continue;
    const rules = sanitizeRules(value);
    if (rules.length) out[id] = rules;
  }
  return out;
}

/** The pull records read from disk: valid site ids and plain folder names only. */
export function sanitizePulls(raw: unknown): Record<string, PullRecord> {
  const out: Record<string, PullRecord> = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, value] of Object.entries(raw).slice(-MAX_EXCLUDE_SITES)) {
    if (!isValidId(id) || !isPlainObject(value)) continue;
    const { folder, at, sourceUrl } = value;
    if (typeof folder !== 'string' || !/^[A-Za-z0-9._-]{1,160}$/.test(folder) || folder.startsWith('.')) continue;
    if (typeof at !== 'string' || typeof sourceUrl !== 'string' || sourceUrl.length > 2048) continue;
    out[id] = { folder, at, sourceUrl };
  }
  return out;
}

/** The lists with one site's set (moved to the newest end), or removed when it is empty, capped at MAX_EXCLUDE_SITES. */
export function withExcludeRules(all: Record<string, string[]>, siteId: string, rules: readonly string[]): Record<string, string[]> {
  const rest = Object.entries(all).filter(([id]) => id !== siteId);
  if (rules.length) rest.push([siteId, [...rules]]);
  return Object.fromEntries(rest.slice(-MAX_EXCLUDE_SITES));
}
