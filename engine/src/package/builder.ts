import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ShipcoveError, throwIfAborted } from '../errors';
import { EventBus, withEvents, type EngineEvent } from '../events';
import { checkAndCleanDump } from '../db/dump';
import { inspectSite, studioPhpVersionFor, type DetectOptions, type StudioSite } from '../studio/detect';
import { exportDatabase, type DbExportStrategy } from '../studio/export-db';
import { readSiteUrls } from '../studio/site-url';
import type { LocateCliOptions } from '../studio/cli';
import type { PublishScope } from '../http/types';
import { GENERATOR } from '../version';
import { collectWpContent, DEPLOYED_DIRS, DEVELOPMENT_FOLDER_REASON, LOG_FILE_REASON, type SkippedEntry } from './files';
import {
  CHECKSUMS_FILE,
  DATABASE_FILE,
  MANIFEST_FILE,
  REUSE_FILE,
  formatChecksums,
  isPlainHttpUrl,
  validateManifest,
  versionOrUndefined,
  type PackageManifest,
} from './manifest';
import { DEFAULT_LIMITS, exceedsRatio, verifyPackage, type PackageLimits } from './verify';
import { listZip, sha256File, writeZip, type ZipFileInput } from './zip';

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
  /**
   * What the package carries: `full` (default), `files` (wp-content only, no
   * database.sql; needs Shipcove Receiver 1.3.0) or `database` (database.sql
   * only, so the live wp-content folders stay as they are).
   */
  scope?: PublishScope;
  /**
   * What the live site already has, path (`wp-content/...`) to SHA-256, as
   * left by the last publish from this computer. A file whose SHA-256 is the
   * same is left out of the zip and listed in reuse.sha256 instead, so only
   * changed files are uploaded (needs Shipcove Receiver 1.3.0). The server
   * checks every reused file before anything goes live.
   */
  reuseFrom?: ReadonlyMap<string, string>;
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
  /** How the database was exported; missing from a files-only package. */
  dbExport?: { method: 'studio-cli' | 'converter'; detail: string; tables: string[]; statements: number };
  skipped: SkippedEntry[];
  warnings: string[];
  /**
   * Every wp-content file this package puts on the live site, sent or
   * reused, path to SHA-256. After a successful publish it is what the live
   * site has in the folders the package replaced.
   */
  tree: Map<string, string>;
  /** Files left out of the zip because the live site already has them. */
  reused: { files: number; bytes: number };
  /** Call when the package is no longer needed; removes the temp folder. */
  cleanup: () => Promise<void>;
}

export async function buildPackage(options: BuildPackageOptions): Promise<BuiltPackage> {
  return withEvents(options, (bus) => build(options, bus));
}

async function build(options: BuildPackageOptions, bus: EventBus): Promise<BuiltPackage> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const warnings: string[] = [];
  const work = await mkdtemp(path.join(os.tmpdir(), 'shipcove-build-'));
  const cleanup = () => rm(work, { recursive: true, force: true });
  const outFile = options.outFile ?? path.join(work, 'package.zip');
  const scope = options.scope ?? 'full';
  if (scope !== 'full' && scope !== 'files' && scope !== 'database') throw new ShipcoveError('CONFIG_INVALID', `Unknown publish scope "${String(scope)}".`);
  const withDb = scope !== 'files';
  const withFiles = scope !== 'database';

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
    //    A files-only package has none, so the Studio CLI is not needed at all.
    const dbFile = path.join(work, DATABASE_FILE);
    let exported: { method: 'studio-cli' | 'converter'; detail: string } | undefined;
    let dump: Awaited<ReturnType<typeof checkAndCleanDump>> | undefined;
    if (withDb) {
      throwIfAborted(options.signal);
      bus.phase('export-db', 'start', 'Exporting the database');
      const rawDump = path.join(work, 'export.sql');
      exported = await exportDatabase({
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
      dump = await checkAndCleanDump({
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
    } else {
      bus.log('info', 'Files only: the database is not exported, and the live database stays as it is.', 'export-db');
    }

    // 3. Files. A database-only package has none, so the live folders stay as they are.
    throwIfAborted(options.signal);
    bus.phase('collect-files', 'start', withFiles ? 'Finding files in wp-content' : 'Database only: no files are sent');
    const collected = withFiles
      ? await collectWpContent({
          sitePath: options.site.path,
          include: options.include,
          excludePatterns: options.excludePatterns,
          signal: options.signal,
          onProgress: (count) => bus.progress('collect-files', count, 0, 'files', `${count} files found`),
        })
      : { files: [], skipped: [], totalBytes: 0 };
    if (!dump && collected.files.length === 0) {
      throw new ShipcoveError('CONFIG_INVALID', 'There are no files to publish: every wp-content file is left out. Publish the database too, or change the Don\'t publish list.');
    }
    for (const s of collected.skipped.filter((x) => x.warn)) {
      const message = `Skipped ${s.archivePath}: ${s.reason}.`;
      warnings.push(message);
    }
    for (const s of collected.skipped.filter((x) => !x.warn && x.reason !== DEVELOPMENT_FOLDER_REASON && x.reason !== LOG_FILE_REASON).slice(0, 50)) {
      bus.log('debug', `Skipped ${s.archivePath}: ${s.reason}`, 'collect-files');
    }
    const entryCount = collected.files.length + (dump ? 3 : 2);
    const uncompressed = collected.totalBytes + (dump?.bytes ?? 0);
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

    // 3b. Leave out files the live site already has, when the last publish says which.
    const reuse = new Map<string, string>();
    let reuseBytes = 0;
    let sendFiles = collected.files;
    if (options.reuseFrom && options.reuseFrom.size > 0 && collected.files.length > 0) {
      const base = options.reuseFrom;
      sendFiles = [];
      let done = 0;
      for (const file of collected.files) {
        throwIfAborted(options.signal);
        const known = base.get(file.archivePath);
        if (known) {
          const { sha256, bytes } = await sha256File(file.sourcePath, options.signal);
          if (sha256 === known && bytes === file.size) {
            reuse.set(file.archivePath, sha256);
            reuseBytes += bytes;
          } else {
            sendFiles.push(file);
          }
        } else {
          sendFiles.push(file);
        }
        done += 1;
        if (done % 200 === 0) bus.progress('collect-files', done, collected.files.length, 'files', 'Comparing files with the last publish');
      }
      bus.log(
        'info',
        reuse.size > 0
          ? `${sendFiles.length} of ${collected.files.length} files changed since the last publish from this computer; only those are sent.`
          : 'Every file changed since the last publish from this computer, so all of them are sent.',
        'collect-files',
      );
    }

    // 4. Zip. Hashes are taken from the bytes written, then checksums and manifest go in last.
    throwIfAborted(options.signal);
    bus.phase('build-package', 'start', 'Building the package');
    const dbStat = dump ? await stat(dbFile) : undefined;
    let manifest: PackageManifest | undefined;
    const zipFiles = [
      ...(dbStat ? [{ archivePath: DATABASE_FILE, sourcePath: dbFile, size: dbStat.size, mtime: dbStat.mtime }] : []),
      ...sendFiles,
    ];
    const reuseList = reuse.size > 0 ? Buffer.from(formatChecksums([...reuse].map(([p, sha256]) => ({ path: p, sha256 }))), 'utf8') : undefined;
    const tree = new Map<string, string>();
    const totalBytes = zipFiles.reduce((sum, f) => sum + f.size, 0);
    const writePackage = (files: ZipFileInput[]) => writeZip({
      outFile,
      files,
      signal: options.signal,
      onProgress: (done) => bus.progress('build-package', done, totalBytes, 'bytes'),
      finish: (hashes) => {
        if (dump && hashes.get(DATABASE_FILE) !== dump.sha256) {
          throw new ShipcoveError('PACKAGE_INVALID', 'database.sql changed while it was being packaged.');
        }
        const checksums = Buffer.from(
          formatChecksums([...hashes].map(([p, sha256]) => ({ path: p, sha256 }))),
          'utf8',
        );
        tree.clear();
        for (const [p, sha256] of [...hashes, ...reuse]) if (p.startsWith('wp-content/')) tree.set(p, sha256);
        manifest = validateManifest({
          schemaVersion: 1,
          generator: GENERATOR,
          createdAt: new Date().toISOString(),
          sourceUrl,
          ...(versionOrUndefined(inspection.wpVersion) ? { wpVersion: versionOrUndefined(inspection.wpVersion) } : {}),
          ...(phpVersion ? { phpVersion } : {}),
          tablePrefix,
          ...(dump
            ? {
                db: {
                  format: 'mysql-sql',
                  file: DATABASE_FILE,
                  charset: 'utf8mb4',
                  collation: 'utf8mb4_unicode_ci',
                  sha256: dump.sha256,
                  bytes: dump.bytes,
                },
              }
            : {}),
          files: {
            root: 'wp-content/',
            count: sendFiles.length,
            bytes: sendFiles.reduce((sum, f) => sum + f.size, 0),
            checksums: CHECKSUMS_FILE,
            checksumsSha256: createHash('sha256').update(checksums).digest('hex'),
            ...(reuseList
              ? {
                  reuse: REUSE_FILE,
                  reuseSha256: createHash('sha256').update(reuseList).digest('hex'),
                  reuseCount: reuse.size,
                  reuseBytes,
                }
              : {}),
          },
        });
        return [
          ...(reuseList ? [{ name: REUSE_FILE, data: reuseList }] : []),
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
        .filter((e) => exceedsRatio(e, limits.maxRatio))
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
      ...(exported && dump ? { dbExport: { method: exported.method, detail: exported.detail, tables: dump.tables, statements: dump.statements } } : {}),
      skipped: collected.skipped,
      warnings,
      tree,
      reused: { files: reuse.size, bytes: reuseBytes },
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
