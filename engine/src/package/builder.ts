import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ShipcoveError, throwIfAborted } from '../errors';
import { EventBus, type EngineEvent } from '../events';
import { checkAndCleanDump } from '../db/dump';
import { inspectSite, studioPhpVersionFor, type DetectOptions, type StudioSite } from '../studio/detect';
import { exportDatabase, type DbExportStrategy } from '../studio/export-db';
import { readSiteUrls } from '../studio/site-url';
import type { LocateCliOptions } from '../studio/cli';
import { GENERATOR } from '../version';
import { collectWpContent, DEPLOYED_DIRS, type SkippedEntry } from './files';
import {
  CHECKSUMS_FILE,
  DATABASE_FILE,
  MANIFEST_FILE,
  formatChecksums,
  isPlainHttpUrl,
  validateManifest,
  versionOrUndefined,
  type PackageManifest,
} from './manifest';
import { DEFAULT_LIMITS, RATIO_CHECK_MIN_BYTES, verifyPackage, type PackageLimits } from './verify';
import { listZip, writeZip, type ZipFileInput } from './zip';

export interface BuildPackageOptions {
  /** A site from detectStudioSites(), or just a folder plus a URL. */
  site: Pick<StudioSite, 'path' | 'localUrl' | 'phpVersion'> & Partial<Pick<StudioSite, 'name' | 'id'>>;
  /** Where to write the .zip. Default: a new temp folder. */
  outFile?: string;
  dbStrategy?: DbExportStrategy;
  cli?: LocateCliOptions;
  /** Which wp-content folders to deploy. Default: all that exist. */
  include?: readonly (typeof DEPLOYED_DIRS)[number][];
  excludePatterns?: string[];
  /** Overrides the URL the receiver will search for. Default: `home` from the site's database. */
  sourceUrl?: string;
  limits?: Partial<PackageLimits>;
  /** Largest SQL statement accepted (server's maxSqlStatementBytes). */
  maxSqlStatementBytes?: number;
  /** Where to find Studio's site list, to look up the PHP version when `site.phpVersion` is not given. */
  studio?: DetectOptions;
  /** Re-hash every file inside the finished zip. Default true. */
  deepVerify?: boolean;
  bus?: EventBus;
  /** Shortcut for bus.on(): receives every progress, log and error event. */
  onEvent?: (event: EngineEvent) => void;
  signal?: AbortSignal;
}

export interface BuiltPackage {
  file: string;
  sha256: string;
  bytes: number;
  manifest: PackageManifest;
  dbExport: { method: 'studio-cli' | 'converter'; detail: string; tables: string[]; statements: number };
  skipped: SkippedEntry[];
  warnings: string[];
  /** Call when the package is no longer needed; removes the temp folder. */
  cleanup: () => Promise<void>;
}

export async function buildPackage(options: BuildPackageOptions): Promise<BuiltPackage> {
  const bus = options.bus ?? new EventBus();
  const unsubscribe = options.onEvent ? bus.on(options.onEvent) : undefined;
  try {
    return await build(options, bus);
  } finally {
    unsubscribe?.();
  }
}

async function build(options: BuildPackageOptions, bus: EventBus): Promise<BuiltPackage> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const warnings: string[] = [];
  const work = await mkdtemp(path.join(os.tmpdir(), 'shipcove-build-'));
  const cleanup = () => rm(work, { recursive: true, force: true });
  const outFile = options.outFile ?? path.join(work, 'package.zip');

  try {
    // 1. What kind of site is this?
    bus.phase('detect', 'start', `Inspecting ${options.site.name ?? options.site.path}`);
    const inspection = await inspectSite(options.site.path);
    // Studio's own record of the site's PHP version; left out of the manifest when unknown.
    const phpVersion =
      versionOrUndefined(options.site.phpVersion) ??
      versionOrUndefined(await studioPhpVersionFor(options.site.path, options.studio ?? {}));
    if (!inspection.isWordPress) {
      throw new ShipcoveError('SITE_INVALID', inspection.problems.join(' ') || 'Not a WordPress site.');
    }
    if (inspection.database !== 'sqlite') {
      throw new ShipcoveError(
        'DB_UNSUPPORTED',
        inspection.database === 'mysql'
          ? 'This site uses MySQL, not the SQLite database WordPress Studio sites use. Shipcove only publishes Studio (SQLite) sites.'
          : 'Could not find the SQLite database integration in this site, so its database type is unknown.',
      );
    }
    const tablePrefix = inspection.tablePrefix;
    if (!tablePrefix) throw new ShipcoveError('SITE_INVALID', 'Could not read $table_prefix from wp-config.php.');
    for (const problem of inspection.problems) bus.log('warn', problem, 'detect');

    let sourceUrl = options.sourceUrl;
    if (!sourceUrl && inspection.sqliteFile) {
      const urls = await readSiteUrls(inspection.sqliteFile, tablePrefix);
      sourceUrl = urls.home ?? urls.siteurl;
      if (urls.home && urls.siteurl && stripSlash(urls.home) !== stripSlash(urls.siteurl)) {
        warnings.push(`The site's home (${urls.home}) and siteurl (${urls.siteurl}) differ; only home is replaced.`);
      }
    }
    sourceUrl = stripSlash(sourceUrl ?? options.site.localUrl ?? '');
    if (!isPlainHttpUrl(sourceUrl)) {
      throw new ShipcoveError('SITE_INVALID', `Could not work out the site's local URL (got "${sourceUrl}").`);
    }
    bus.phase('detect', 'done', `SQLite site, table prefix ${tablePrefix}, URL ${sourceUrl}`);

    // 2. Database: Studio's own export, then a check against the receiver's SQL rules.
    throwIfAborted(options.signal);
    bus.phase('export-db', 'start', 'Exporting the database');
    const rawDump = path.join(work, 'export.sql');
    const exported = await exportDatabase({
      sitePath: options.site.path,
      sqliteFile: inspection.sqliteFile,
      tablePrefix,
      outFile: rawDump,
      strategy: options.dbStrategy,
      cli: options.cli,
      signal: options.signal,
      log: (level, message) => bus.log(level, message, 'export-db'),
    });
    const rawSize = (await stat(rawDump)).size;
    const dbFile = path.join(work, DATABASE_FILE);
    const dump = await checkAndCleanDump({
      input: rawDump,
      output: dbFile,
      tablePrefix,
      maxStatementBytes: options.maxSqlStatementBytes,
      signal: options.signal,
      onProgress: (read) => bus.progress('export-db', read, rawSize, 'bytes', 'Checking the SQL dump'),
    });
    await rm(rawDump, { force: true });
    warnings.push(...dump.warnings);
    bus.phase(
      'export-db',
      'done',
      `Database exported with ${exported.detail}: ${dump.tables.length} tables, ${formatBytes(dump.bytes)}`,
    );

    // 3. Files.
    throwIfAborted(options.signal);
    bus.phase('collect-files', 'start', 'Finding files in wp-content');
    const collected = await collectWpContent({
      sitePath: options.site.path,
      include: options.include,
      excludePatterns: options.excludePatterns,
      signal: options.signal,
      onProgress: (count) => bus.progress('collect-files', count, 0, 'files', `${count} files found`),
    });
    for (const s of collected.skipped.filter((x) => x.warn)) {
      const message = `Skipped ${s.archivePath}: ${s.reason}.`;
      warnings.push(message);
    }
    for (const s of collected.skipped.filter((x) => !x.warn && !/development folder|log or system file/.test(x.reason)).slice(0, 50)) {
      bus.log('debug', `Skipped ${s.archivePath}: ${s.reason}`, 'collect-files');
    }
    const entryCount = collected.files.length + 3;
    const uncompressed = collected.totalBytes + dump.bytes;
    if (entryCount > limits.maxEntries) {
      throw new ShipcoveError('PACKAGE_TOO_LARGE', `The site has ${entryCount} files; the server accepts at most ${limits.maxEntries}.`);
    }
    if (uncompressed > limits.maxUncompressedBytes) {
      throw new ShipcoveError(
        'PACKAGE_TOO_LARGE',
        `The site is ${formatBytes(uncompressed)}; the server accepts at most ${formatBytes(limits.maxUncompressedBytes)}. ` +
          'Exclude large folders with a .deployignore file.',
      );
    }
    bus.phase('collect-files', 'done', `${collected.files.length} files, ${formatBytes(collected.totalBytes)}`);

    // 4. Zip. Hashes are taken from the bytes written, then checksums and manifest go in last.
    throwIfAborted(options.signal);
    bus.phase('build-package', 'start', 'Building the package');
    const dbStat = await stat(dbFile);
    let manifest: PackageManifest | undefined;
    const zipFiles = [
      { archivePath: DATABASE_FILE, sourcePath: dbFile, size: dbStat.size, mtime: dbStat.mtime },
      ...collected.files,
    ];
    const totalBytes = zipFiles.reduce((sum, f) => sum + f.size, 0);
    const writePackage = (files: ZipFileInput[]) => writeZip({
      outFile,
      files,
      signal: options.signal,
      onProgress: (done) => bus.progress('build-package', done, totalBytes, 'bytes'),
      finish: (hashes) => {
        if (hashes.get(DATABASE_FILE) !== dump.sha256) {
          throw new ShipcoveError('PACKAGE_INVALID', 'database.sql changed while it was being packaged.');
        }
        const checksums = Buffer.from(
          formatChecksums([...hashes].map(([p, sha256]) => ({ path: p, sha256 }))),
          'utf8',
        );
        manifest = validateManifest({
          schemaVersion: 1,
          generator: GENERATOR,
          createdAt: new Date().toISOString(),
          sourceUrl,
          ...(versionOrUndefined(inspection.wpVersion) ? { wpVersion: versionOrUndefined(inspection.wpVersion) } : {}),
          ...(phpVersion ? { phpVersion } : {}),
          tablePrefix,
          db: {
            format: 'mysql-sql',
            file: DATABASE_FILE,
            charset: 'utf8mb4',
            collation: 'utf8mb4_unicode_ci',
            sha256: dump.sha256,
            bytes: dump.bytes,
          },
          files: {
            root: 'wp-content/',
            count: collected.files.length,
            bytes: collected.totalBytes,
            checksums: CHECKSUMS_FILE,
            checksumsSha256: createHash('sha256').update(checksums).digest('hex'),
          },
        });
        return [
          { name: CHECKSUMS_FILE, data: checksums },
          { name: MANIFEST_FILE, data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8') },
        ];
      },
    });
    let written = await writePackage(zipFiles);
    // The server refuses any entry over 1 MiB that deflates more than maxRatio:1
    // (its zip-bomb guard). Very repetitive data, such as a large option full of
    // the same text, can do that legitimately. Such entries are stored without
    // compression instead, which the guard accepts; the package just gets bigger.
    const tooCompressible = new Set(
      (await listZip(outFile))
        .filter((e) => e.uncompressedSize > RATIO_CHECK_MIN_BYTES && e.compressedSize > 0
          && e.uncompressedSize / e.compressedSize > limits.maxRatio)
        .map((e) => e.name),
    );
    if (tooCompressible.size > 0) {
      bus.log('info', `Storing ${[...tooCompressible].join(', ')} without compression, because it compresses more than ${limits.maxRatio}:1 and the server would refuse it.`);
      written = await writePackage(zipFiles.map((f) => (tooCompressible.has(f.archivePath) ? { ...f, store: true } : f)));
    }
    if (!manifest) throw new ShipcoveError('PACKAGE_INVALID', 'The manifest was not written.');
    if (written.bytes > limits.maxPackageBytes) {
      throw new ShipcoveError(
        'PACKAGE_TOO_LARGE',
        `The package is ${formatBytes(written.bytes)}; the server accepts at most ${formatBytes(limits.maxPackageBytes)}.`,
      );
    }
    bus.phase('build-package', 'done', `Package ${formatBytes(written.bytes)}`);

    // 5. Read it back the way the server will.
    bus.phase('verify-package', 'start', 'Checking the package');
    await verifyPackage(outFile, { limits, deep: options.deepVerify !== false, packageBytes: written.bytes });
    bus.phase('verify-package', 'done', 'Package checked');

    for (const warning of warnings) bus.log('warn', warning);
    return {
      file: outFile,
      sha256: written.sha256,
      bytes: written.bytes,
      manifest,
      dbExport: { method: exported.method, detail: exported.detail, tables: dump.tables, statements: dump.statements },
      skipped: collected.skipped,
      warnings,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function stripSlash(url: string | undefined): string {
  return (url ?? '').replace(/\/+$/, '');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1024;
    unit++;
  } while (value >= 1024 && unit < units.length - 1);
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}
