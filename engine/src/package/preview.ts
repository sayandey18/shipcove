import { stat } from 'node:fs/promises';
import { openSqlite } from '../db/sqlite-reader';
import { ShipcoveError, throwIfAborted } from '../errors';
import { inspectSite } from '../studio/detect';
import { collectWpContent, DEPLOYED_DIRS, type SkippedEntry } from './files';

export interface PreviewPackageOptions {
  sitePath: string;
  /** Same meaning as in buildPackage. */
  include?: readonly (typeof DEPLOYED_DIRS)[number][];
  excludePatterns?: string[];
  signal?: AbortSignal;
}

export interface PackagePreview {
  /** Files from wp-content that a publish would send, before compression. */
  files: {
    count: number;
    bytes: number;
    /** Per top-level folder of wp-content (`themes`, `plugins`, `uploads` …), largest first. */
    byFolder: Array<{ folder: string; count: number; bytes: number }>;
    /** The biggest files, largest first (at most 10). */
    largest: Array<{ path: string; bytes: number }>;
  };
  /** What the publish leaves out, and why. */
  skipped: SkippedEntry[];
  database: {
    /** Tables with the site's prefix that go into database.sql. */
    tables: string[];
    /** Size of the SQLite file on disk (the MySQL dump is built when publishing). */
    sqliteBytes: number;
  };
  tablePrefix: string;
}

/** SQLite's and the SQLite integration plugin's own tables, never exported. */
const INTERNAL_TABLE = /^(_wp_sqlite_|_mysql_data_types_cache$|sqlite_)/;

/**
 * What a publish of this site would send, worked out the same way buildPackage
 * does but without exporting the database or writing a package, so it is quick
 * enough to show before the person confirms. Files are chosen by the same
 * collectWpContent call, so the list matches what the package will hold.
 */
export async function previewPackage(options: PreviewPackageOptions): Promise<PackagePreview> {
  const inspection = await inspectSite(options.sitePath);
  if (!inspection.isWordPress) throw new ShipcoveError('SITE_INVALID', inspection.problems.join(' ') || 'Not a WordPress site.');
  if (inspection.database !== 'sqlite' || !inspection.sqliteFile) {
    throw new ShipcoveError('DB_UNSUPPORTED', 'Could not find the SQLite database of this site, so it cannot be published.');
  }
  const tablePrefix = inspection.tablePrefix;
  if (!tablePrefix) throw new ShipcoveError('SITE_INVALID', 'Could not read $table_prefix from wp-config.php.');

  throwIfAborted(options.signal);
  const collected = await collectWpContent({
    sitePath: options.sitePath,
    ...(options.include ? { include: options.include } : {}),
    ...(options.excludePatterns ? { excludePatterns: options.excludePatterns } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const folders = new Map<string, { count: number; bytes: number }>();
  for (const file of collected.files) {
    // wp-content/<folder>/…, or a file straight in wp-content.
    const parts = file.archivePath.split('/');
    const folder = parts.length > 2 ? parts[1]! : '(wp-content)';
    const entry = folders.get(folder) ?? { count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += file.size;
    folders.set(folder, entry);
  }
  const byFolder = [...folders].map(([folder, v]) => ({ folder, ...v })).sort((a, b) => b.bytes - a.bytes || a.folder.localeCompare(b.folder));
  const largest = [...collected.files]
    .sort((a, b) => b.size - a.size || a.archivePath.localeCompare(b.archivePath))
    .slice(0, 10)
    .map((f) => ({ path: f.archivePath, bytes: f.size }));

  throwIfAborted(options.signal);
  const db = await openSqlite(inspection.sqliteFile);
  let tables: string[];
  try {
    tables = db
      .all(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .map((row) => String(row.name))
      .filter((name) => name.startsWith(tablePrefix) && !INTERNAL_TABLE.test(name));
  } finally {
    db.close();
  }
  const sqliteBytes = (await stat(inspection.sqliteFile)).size;

  return {
    files: { count: collected.files.length, bytes: collected.totalBytes, byFolder, largest },
    skipped: collected.skipped,
    database: { tables, sqliteBytes },
    tablePrefix,
  };
}
