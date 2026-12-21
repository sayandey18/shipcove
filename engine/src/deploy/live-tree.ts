import { isSafeArchivePath } from '../package/manifest';

/**
 * What the live site has in wp-content, as the last publish from this computer
 * left it: path (`wp-content/...`) to SHA-256. It is only a guess, because the
 * live site can change after a publish; the server checks every file it is
 * asked to reuse, so a wrong guess costs a second upload, never a wrong file.
 */
export type LiveTree = Map<string, string>;

/** The saved form: a plain object, so it can go into a JSON file. */
export interface SavedLiveTree {
  version: 1;
  files: Record<string, string>;
}

/** The most files a saved tree may hold (the receiver's default maxEntries). */
export const MAX_LIVE_TREE_FILES = 200_000;

const HEX64 = /^[0-9a-f]{64}$/;

export function liveTreeToJson(tree: ReadonlyMap<string, string>): SavedLiveTree {
  const files: Record<string, string> = {};
  for (const [p, sha] of [...tree].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) files[p] = sha;
  return { version: 1, files };
}

/**
 * Reads a saved tree. Anything that is not exactly the saved form (a damaged
 * or edited file) gives an empty tree, which just means every file is sent.
 */
export function liveTreeFromJson(value: unknown): LiveTree {
  const out: LiveTree = new Map();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  const v = value as Partial<SavedLiveTree>;
  if (v.version !== 1 || !v.files || typeof v.files !== 'object' || Array.isArray(v.files)) return out;
  const entries = Object.entries(v.files);
  if (entries.length > MAX_LIVE_TREE_FILES) return out;
  for (const [p, sha] of entries) {
    if (typeof sha !== 'string' || !HEX64.test(sha) || !p.startsWith('wp-content/') || !isSafeArchivePath(p) || p.endsWith('/')) return new Map();
    out.set(p, sha);
  }
  return out;
}
