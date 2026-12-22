import { ShipcoveError } from '../errors';

/** manifest.json, docs/PROTOCOL.md §4.1 (package schema version 1). */
export interface PackageManifest {
  schemaVersion: 1;
  generator: string;
  createdAt: string;
  sourceUrl: string;
  /** Left out when unknown (PROTOCOL.md §4.1 treats a missing value as unknown). */
  wpVersion?: string;
  phpVersion?: string;
  tablePrefix: string;
  /** Left out of a files-only package, which then has no database.sql (PROTOCOL.md §4.1). */
  db?: {
    format: 'mysql-sql';
    file: 'database.sql';
    charset: 'utf8mb4' | 'utf8';
    collation: string;
    sha256: string;
    bytes: number;
  };
  files: {
    root: 'wp-content/';
    count: number;
    bytes: number;
    checksums: 'checksums.sha256';
    checksumsSha256: string;
    /**
     * Files left out of the zip because the live site already has them
     * (PROTOCOL.md §4.5, plugin 1.3.0). The server copies each one from the
     * live site and checks its SHA-256 before anything goes live. `count` and
     * `bytes` above describe only the files in the zip.
     */
    reuse?: 'reuse.sha256';
    reuseSha256?: string;
    reuseCount?: number;
    reuseBytes?: number;
  };
}

export const MANIFEST_FILE = 'manifest.json';
export const CHECKSUMS_FILE = 'checksums.sha256';
export const DATABASE_FILE = 'database.sql';
export const REUSE_FILE = 'reuse.sha256';

const HEX64 = /^[0-9a-f]{64}$/;
/** The receiver's own pattern for wpVersion and phpVersion. */
export const VERSION = /^[0-9][0-9A-Za-z.\-+]{0,30}$/;

/** The value if it is a usable version string, otherwise undefined (so the field is left out). */
export function versionOrUndefined(value: string | undefined | null): string | undefined {
  const v = value?.trim();
  return v && VERSION.test(v) ? v : undefined;
}

/** Same checks the receiver makes, so a bad package fails here, before any upload. */
export function validateManifest(value: unknown): PackageManifest {
  const problems: string[] = [];
  const m = value as Partial<PackageManifest> | null;
  if (!m || typeof m !== 'object') throw new ShipcoveError('PACKAGE_INVALID', 'manifest.json is not an object.');
  if (m.schemaVersion !== 1) problems.push('schemaVersion must be 1');
  if (typeof m.generator !== 'string' || !m.generator) problems.push('generator is missing');
  if (typeof m.createdAt !== 'string' || Number.isNaN(Date.parse(m.createdAt))) problems.push('createdAt is not a date');
  if (typeof m.sourceUrl !== 'string' || !isPlainHttpUrl(m.sourceUrl)) {
    problems.push('sourceUrl must be an absolute http(s) URL without query or fragment');
  }
  for (const key of ['wpVersion', 'phpVersion'] as const) {
    if (m[key] !== undefined && (typeof m[key] !== 'string' || !VERSION.test(m[key]))) problems.push(`${key} is not a version string`);
  }
  if (typeof m.tablePrefix !== 'string' || !/^[A-Za-z0-9_]{1,20}$/.test(m.tablePrefix)) {
    problems.push('tablePrefix must match ^[A-Za-z0-9_]{1,20}$');
  }
  const db = m.db;
  if ('db' in m && (!db || typeof db !== 'object')) problems.push('db must be an object, or be left out for a package without a database');
  else if (db) {
    if (db.format !== 'mysql-sql') problems.push('db.format must be mysql-sql');
    if (db.file !== DATABASE_FILE) problems.push(`db.file must be ${DATABASE_FILE}`);
    if (db.charset !== 'utf8mb4' && db.charset !== 'utf8') problems.push('db.charset must be utf8mb4 or utf8');
    if (typeof db.collation !== 'string' || !db.collation.startsWith(`${db.charset}_`)) {
      problems.push('db.collation must belong to db.charset');
    }
    if (typeof db.sha256 !== 'string' || !HEX64.test(db.sha256)) problems.push('db.sha256 must be 64 lowercase hex characters');
    if (!Number.isSafeInteger(db.bytes) || (db.bytes as number) <= 0) problems.push('db.bytes must be a positive integer');
  }
  const files = m.files;
  if (!files || typeof files !== 'object') problems.push('files is missing');
  else {
    if (files.root !== 'wp-content/') problems.push('files.root must be wp-content/');
    if (files.checksums !== CHECKSUMS_FILE) problems.push(`files.checksums must be ${CHECKSUMS_FILE}`);
    if (typeof files.checksumsSha256 !== 'string' || !HEX64.test(files.checksumsSha256)) {
      problems.push('files.checksumsSha256 must be 64 lowercase hex characters');
    }
    if (!Number.isSafeInteger(files.count) || (files.count as number) < 0) problems.push('files.count must be an integer');
    if (!Number.isSafeInteger(files.bytes) || (files.bytes as number) < 0) problems.push('files.bytes must be an integer');
    if ('reuse' in files) {
      if (files.reuse !== REUSE_FILE) problems.push(`files.reuse must be ${REUSE_FILE}`);
      if (typeof files.reuseSha256 !== 'string' || !HEX64.test(files.reuseSha256)) problems.push('files.reuseSha256 must be 64 lowercase hex characters');
      if (!Number.isSafeInteger(files.reuseCount) || (files.reuseCount as number) < 0) problems.push('files.reuseCount must be an integer');
      if (!Number.isSafeInteger(files.reuseBytes) || (files.reuseBytes as number) < 0) problems.push('files.reuseBytes must be an integer');
    }
  }
  if (problems.length > 0) {
    throw new ShipcoveError('PACKAGE_INVALID', `manifest.json is invalid: ${problems.join('; ')}.`, { details: { problems } });
  }
  return m as PackageManifest;
}

export function isPlainHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.search && !url.hash && !text.includes('#') && !text.includes('?');
  } catch {
    return false;
  }
}

/** Validates one path inside the package (PROTOCOL.md §4). */
export function isSafeArchivePath(p: string): boolean {
  if (!p || p.startsWith('/') || p.includes('\\') || p.includes('\u0000')) return false;
  if (/^[A-Za-z]:/.test(p)) return false;
  const segments = p.replace(/\/$/, '').split('/');
  return segments.every((s) => s !== '' && s !== '.' && s !== '..');
}

/** One line per file: `<hex>  <path>\n`, like sha256sum. Sorted for a stable result. */
export function formatChecksums(entries: { path: string; sha256: string }[]): string {
  return [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((e) => `${e.sha256}  ${e.path}\n`)
    .join('');
}

export function parseChecksums(text: string, file: string = CHECKSUMS_FILE): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!match?.[1] || !match[2]) throw new ShipcoveError('PACKAGE_INVALID', `Bad line in ${file}: ${line.slice(0, 100)}`);
    if (map.has(match[2])) throw new ShipcoveError('PACKAGE_INVALID', `Duplicate path in ${file}: ${match[2]}`);
    map.set(match[2], match[1]);
  }
  return map;
}
