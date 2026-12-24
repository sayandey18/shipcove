import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { ShipcoveError, throwIfAborted, toShipcoveError } from '../errors';
import { EventBus, withEvents, type EngineEvent } from '../events';
import type { ShipcoveClient } from '../http/client';
import type { ExportJob } from '../http/types';
import { connect, type ConnectOptions } from '../deploy/orchestrator';
import { formatBytes } from '../package/builder';
import { DEPLOYED_DIRS, STUDIO_MU_PLUGINS } from '../package/files';
import { isPlainHttpUrl, isSafeArchivePath, parseChecksums } from '../package/manifest';
import { inspectSite } from '../studio/detect';
import { locateStudioCli, runStudioCli, type LocateCliOptions, type StudioCli } from '../studio/cli';
import { readSiteUrls } from '../studio/site-url';
import { listTar } from './tar';

/**
 * Pulling the live site down into a WordPress Studio site (PROTOCOL.md §9):
 * the receiver exports the live database (already pointing at the Studio
 * site's address and table prefix) and the wp-content folders a publish
 * would deploy; this downloads and checks the export, keeps a copy of the
 * Studio site as it was, swaps the folders in and imports the database with
 * Studio's own CLI (`studio import <file>.sql`). If any local step fails, the
 * Studio site is put back as it was.
 */

/** The Receiver plugin version that can export the live site. */
export const PULL_MIN_RECEIVER = '1.3.0';

/** Bytes asked for per download request (the receiver's own maximum). */
const DOWNLOAD_CHUNK = 4 * 1024 * 1024;

export interface PullOptions extends ConnectOptions {
  /** The Studio site to replace. */
  site: { path: string; localUrl?: string | undefined; name?: string | undefined };
  /** Also bring the live wp-content/uploads folder. Default true. */
  uploads?: boolean;
  /** Where to keep the copy of the Studio site from before the pull; a dated folder is made inside it. */
  backupRoot: string;
  /** Where to download and unpack the export. Default: the system's temp folder. */
  workDir?: string;
  /** How to find Studio's CLI, which imports the database. */
  cli?: LocateCliOptions;
}

export interface PullResult {
  exportId: string;
  /** The live site's address. */
  sourceUrl: string;
  /** The Studio site's address, which the pulled database now uses. */
  localUrl: string;
  files: number;
  bytes: number;
  tables: number;
  dirs: string[];
  /** The copy of the Studio site from before the pull (restorePull() puts it back). */
  backupDir: string;
  warnings: string[];
  durationMs: number;
}

interface ExportManifest {
  schemaVersion: 1;
  kind: 'export';
  sourceUrl: string;
  targetUrl: string;
  tablePrefix: string;
  dirs: string[];
  files: { count: number; bytes: number };
  db: { file: 'database.sql'; tables: number; bytes: number };
  checksums: 'checksums.sha256';
  checksumsSha256: string;
}

/** Records what the backup holds, so restorePull() knows what to put back. */
interface BackupRecord {
  version: 1;
  sitePath: string;
  createdAt: string;
  /** wp-content folders moved here whole; a folder in `created` did not exist before. */
  moved: string[];
  created: string[];
  database: boolean;
}

export async function pullSite(options: PullOptions): Promise<PullResult> {
  return withEvents(options, (bus) => pullWith(options, bus));
}

async function pullWith(options: PullOptions, bus: EventBus): Promise<PullResult> {
  const started = Date.now();
  const signal = options.signal;
  const sitePath = path.resolve(options.site.path);

  // 1. The Studio site and the tool that imports into it.
  bus.phase('detect', 'start', `Inspecting ${options.site.name ?? sitePath}`);
  const inspection = await inspectSite(sitePath);
  if (!inspection.isWordPress) throw new ShipcoveError('SITE_INVALID', inspection.problems.join(' ') || 'Not a WordPress site.');
  if (inspection.database !== 'sqlite' || !inspection.sqliteFile) {
    throw new ShipcoveError('DB_UNSUPPORTED', 'Pulling needs a WordPress Studio site with its SQLite database.');
  }
  const tablePrefix = inspection.tablePrefix;
  if (!tablePrefix) throw new ShipcoveError('SITE_INVALID', 'Could not read $table_prefix from wp-config.php.');
  const urls = await readSiteUrls(inspection.sqliteFile, tablePrefix);
  const localUrl = stripSlash(urls.home ?? urls.siteurl ?? options.site.localUrl ?? '');
  if (!isPlainHttpUrl(localUrl)) throw new ShipcoveError('SITE_INVALID', `Could not work out the Studio site's address (got "${localUrl}").`);
  const cli = locateStudioCli(options.cli);
  bus.phase('detect', 'done', `Studio site at ${localUrl}, table prefix ${tablePrefix}; Studio CLI: ${cli.foundVia}`);

  // 2. The live site.
  const { client, status } = await connect({ ...options, bus });
  if (!status.capabilities.includes('export')) {
    throw new ShipcoveError(
      'PROTOCOL_MISMATCH',
      `Pulling the live site needs Shipcove Receiver ${PULL_MIN_RECEIVER} or newer; this site has ${status.pluginVersion}. Update the plugin first.`,
    );
  }
  if (status.activeJob) {
    throw new ShipcoveError('BUSY', `Another ${status.activeJob.kind} (${status.activeJob.id}) is ${status.activeJob.status} on this site. Let it finish first.`, {
      details: { activeJob: status.activeJob },
    });
  }

  // The app's work folder may not exist yet on a fresh computer.
  const workRoot = options.workDir ?? os.tmpdir();
  await mkdir(workRoot, { recursive: true });
  const work = await mkdtemp(path.join(workRoot, 'shipcove-pull-'));
  let exportId: string | undefined;
  try {
    // 3. The export, made on the server in time slices.
    bus.phase('pull-export', 'start', 'The live site is exporting its database and files');
    const created = await client.createExport({ targetUrl: localUrl, tablePrefix, uploads: options.uploads !== false }, signal);
    exportId = created.id;
    const exported = await runExport(client, bus, created.id, signal);
    const archive = exported.archive;
    if (!archive) throw new ShipcoveError('PROTOCOL_MISMATCH', 'The live site finished the export without describing it.');
    bus.phase('pull-export', 'done', `Exported ${archive.files} files and ${archive.tables} tables (${formatBytes(archive.bytes)})`);

    // 4. Download, checking every piece.
    bus.phase('pull-download', 'start', `Downloading ${formatBytes(archive.bytes)}`);
    const tarFile = path.join(work, 'export.tar');
    await download(client, bus, created.id, archive.bytes, tarFile, signal);
    bus.phase('pull-download', 'done', 'Download complete');
    await client.deleteExport(created.id).catch((e: unknown) => bus.log('warn', `Could not delete the export on the server: ${toShipcoveError(e, 'SERVER_ERROR').message}. The plugin deletes it after a day.`));
    exportId = undefined;

    // 5. Unpack and check every file against the export's checksums.
    bus.phase('pull-extract', 'start', 'Unpacking and checking the export');
    const staging = path.join(work, 'staging');
    const manifest = await extract(tarFile, staging, archive.checksumsSha256, bus, signal);
    await rm(tarFile, { force: true });
    if (manifest.tablePrefix !== tablePrefix || stripSlash(manifest.targetUrl) !== localUrl) {
      throw new ShipcoveError('PULL_FAILED', 'The export was made for a different Studio site address or table prefix.');
    }
    bus.phase('pull-extract', 'done', `${manifest.files.count} files checked`);

    // 6. A copy of the Studio site as it is, then the swap and the import.
    throwIfAborted(signal);
    const backupDir = path.join(options.backupRoot, `${safeName(options.site.name ?? path.basename(sitePath))}-${stamp()}`);
    bus.phase('pull-backup', 'start', 'Keeping a copy of the Studio site as it is now');
    const dirs = manifest.dirs.filter((d): d is (typeof DEPLOYED_DIRS)[number] => (DEPLOYED_DIRS as readonly string[]).includes(d));
    const record = await swapIn(sitePath, staging, dirs, backupDir, inspection.sqliteFile);
    bus.phase('pull-backup', 'done', `Copy kept in ${backupDir}`);

    bus.phase('pull-import', 'start', 'Importing the live database with WordPress Studio');
    try {
      const stopped = await importDatabase(cli, sitePath, path.join(staging, 'database.sql'), bus, signal);
      if (stopped) throw new ShipcoveError('CANCELLED', 'The operation was cancelled.');
    } catch (error) {
      bus.log('warn', 'Putting the Studio site back as it was before the pull.', 'pull-import');
      await restoreFrom(backupDir, record).catch((e: unknown) => bus.log('error', `Could not put the Studio site back: ${(e as Error).message}. The copy is in ${backupDir}.`, 'pull-import'));
      throw error;
    }
    bus.phase('pull-import', 'done', `Imported ${manifest.db.tables} tables`);
    bus.phase('done', 'done', `Pulled ${manifest.sourceUrl} into the Studio site`);
    return {
      exportId: created.id,
      sourceUrl: manifest.sourceUrl,
      localUrl,
      files: manifest.files.count,
      bytes: manifest.files.bytes,
      tables: manifest.db.tables,
      dirs,
      backupDir,
      warnings: exported.warnings ?? [],
      durationMs: Date.now() - started,
    };
  } catch (error) {
    const wrapped = toShipcoveError(error, 'PULL_FAILED');
    if (exportId) await client.deleteExport(exportId).catch(() => undefined);
    bus.error(wrapped.code, wrapped.message, wrapped.retryable);
    throw wrapped;
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Calls run until the export is ready, mirroring its progress and log. */
async function runExport(client: ShipcoveClient, bus: EventBus, id: string, signal: AbortSignal | undefined): Promise<ExportJob> {
  let lastLogId = 0;
  let failingSince: number | undefined;
  for (;;) {
    throwIfAborted(signal);
    let answer: ExportJob;
    try {
      answer = await client.runExport(id, signal);
      failingSince = undefined;
    } catch (error) {
      const wrapped = toShipcoveError(error, 'SERVER_ERROR');
      if (wrapped.code === 'CANCELLED' || !wrapped.retryable) throw wrapped;
      failingSince ??= Date.now();
      if (Date.now() - failingSince > 15 * 60_000) throw wrapped;
      bus.log('warn', `${wrapped.message} Still trying.`, 'pull-export');
      await sleep(5000);
      continue;
    }
    bus.progress('pull-export', Math.round((answer.progress ?? 0) * 100), 100, 'percent', answer.message);
    if (typeof answer.lastLogId === 'number' && answer.lastLogId > lastLogId) {
      const job = await client.getExport(id, lastLogId, 1000, signal).catch(() => undefined);
      for (const line of job?.logs ?? []) {
        bus.log(line.level === 'warning' ? 'warn' : line.level, `Server: ${line.message}`, 'pull-export');
        lastLogId = Math.max(lastLogId, line.id);
      }
    }
    if (answer.status === 'exported') return answer;
    if (answer.done) {
      throw new ShipcoveError('PULL_FAILED', `The live site could not export: ${answer.error ?? answer.message ?? answer.status}. Nothing on the live site or the Studio site was changed.`);
    }
    if (answer.busy) await sleep(2000);
  }
}

async function download(client: ShipcoveClient, bus: EventBus, id: string, total: number, file: string, signal: AbortSignal | undefined): Promise<void> {
  const fh = await open(file, 'w');
  try {
    let offset = 0;
    while (offset < total) {
      throwIfAborted(signal);
      const chunk = await client.downloadExport(id, offset, Math.min(DOWNLOAD_CHUNK, total - offset), signal);
      const data = Buffer.from(chunk.data, 'base64');
      if (chunk.offset !== offset || data.length !== chunk.length || data.length === 0 || chunk.total !== total) {
        throw new ShipcoveError('PULL_FAILED', 'The live site sent a piece of the export that does not fit. Pull again.');
      }
      if (createHash('sha256').update(data).digest('hex') !== chunk.sha256) {
        throw new ShipcoveError('PULL_FAILED', 'A piece of the export arrived damaged. Pull again.', { retryable: true });
      }
      await fh.write(data, 0, data.length, offset);
      offset += data.length;
      bus.progress('pull-download', offset, total, 'bytes');
    }
  } finally {
    await fh.close();
  }
}

/**
 * Unpacks the archive into `staging` (database.sql at its top, the folders
 * under wp-content/), refusing any path outside the folders a publish
 * deploys, and checks every file against checksums.sha256.
 */
async function extract(tarFile: string, staging: string, checksumsSha256: string, bus: EventBus, signal: AbortSignal | undefined): Promise<ExportManifest> {
  const seen = new Map<string, string>();
  let checksumsText = '';
  let manifestText = '';
  await mkdir(staging, { recursive: true });
  await listTar(tarFile, async (entry) => {
    throwIfAborted(signal);
    const name = entry.name;
    if (seen.has(name)) throw new ShipcoveError('PULL_FAILED', `The export lists ${name} twice.`);
    if (name === 'checksums.sha256' || name === 'manifest.json') {
      if (entry.size > 64 * 1024 * 1024) throw new ShipcoveError('PULL_FAILED', `${name} in the export is too large.`);
      const text = (await readRange(tarFile, entry.offset, entry.size)).toString('utf8');
      if (name === 'checksums.sha256') checksumsText = text;
      else manifestText = text;
      seen.set(name, '');
      return;
    }
    if (!isAllowedPath(name)) throw new ShipcoveError('PULL_FAILED', `The export holds ${JSON.stringify(name.slice(0, 200))}, which a pull never writes.`);
    const dest = path.join(staging, ...name.split('/'));
    await mkdir(path.dirname(dest), { recursive: true });
    const hash = createHash('sha256');
    await pipeline(
      entry.size > 0 ? createReadStream(tarFile, { start: entry.offset, end: entry.offset + entry.size - 1 }) : emptyStream(),
      new Transform({
        transform(chunk: Buffer, _e, cb) {
          hash.update(chunk);
          cb(null, chunk);
        },
      }),
      createWriteStream(dest, { flags: 'wx' }),
    );
    seen.set(name, hash.digest('hex'));
    if (seen.size % 500 === 0) bus.progress('pull-extract', seen.size, 0, 'files', `${seen.size} files unpacked`);
  });
  if (!checksumsText || !manifestText) throw new ShipcoveError('PULL_FAILED', 'The export has no checksums or no manifest.');
  if (createHash('sha256').update(checksumsText).digest('hex') !== checksumsSha256) {
    throw new ShipcoveError('PULL_FAILED', 'The export\'s list of checksums is not the one the live site reported.');
  }
  let manifest: ExportManifest;
  try {
    manifest = JSON.parse(manifestText) as ExportManifest;
  } catch {
    throw new ShipcoveError('PULL_FAILED', 'The export\'s manifest is not valid JSON.');
  }
  if (manifest?.kind !== 'export' || manifest.schemaVersion !== 1 || manifest.checksumsSha256 !== checksumsSha256 || !Array.isArray(manifest.dirs)) {
    throw new ShipcoveError('PULL_FAILED', 'The export\'s manifest is not one this version of Shipcove understands.');
  }
  const listed = parseChecksums(checksumsText);
  const problems: string[] = [];
  for (const [name, sha] of seen) {
    if (name === 'checksums.sha256' || name === 'manifest.json') continue;
    if (listed.get(name) !== sha) problems.push(name);
  }
  for (const name of listed.keys()) if (!seen.has(name)) problems.push(name);
  if (!seen.has('database.sql')) problems.push('database.sql');
  if (problems.length > 0) {
    throw new ShipcoveError('PULL_FAILED', `The export arrived damaged: ${problems.slice(0, 5).join(', ')}${problems.length > 5 ? ` and ${problems.length - 5} more` : ''} did not match their checksums. Pull again.`);
  }
  return manifest;
}

/** database.sql, or a file inside one of the wp-content folders a publish deploys. */
export function isAllowedPath(name: string): boolean {
  if (name === 'database.sql') return true;
  if (!isSafeArchivePath(name) || name.endsWith('/')) return false;
  const parts = name.split('/');
  if (parts.length < 3 || parts[0] !== 'wp-content' || !(DEPLOYED_DIRS as readonly string[]).includes(parts[1] as string)) return false;
  // Names that can't be files on Windows.
  return parts.every((p) => !/[<>:"|?*\u0000-\u001f]/.test(p) && !/[. ]$/.test(p));
}

/**
 * Moves the Studio site's folders that the export replaces into the backup,
 * copies its database there, and moves the exported folders in. Studio's own
 * must-use files stay.
 */
async function swapIn(sitePath: string, staging: string, dirs: string[], backupDir: string, sqliteFile: string): Promise<BackupRecord> {
  const content = path.join(sitePath, 'wp-content');
  const record: BackupRecord = { version: 1, sitePath, createdAt: new Date().toISOString(), moved: [], created: [], database: false };
  await mkdir(path.join(backupDir, 'wp-content'), { recursive: true });
  // The database first: a copy of the folder that holds it (SQLite's own files included).
  const dbDir = path.dirname(sqliteFile);
  await cp(dbDir, path.join(backupDir, 'database'), { recursive: true });
  record.database = true;
  await writeRecord(backupDir, record);
  for (const dir of dirs) {
    const live = path.join(staging, 'wp-content', dir);
    const local = path.join(content, dir);
    if (await exists(local)) {
      await move(local, path.join(backupDir, 'wp-content', dir));
      record.moved.push(dir);
    } else {
      record.created.push(dir);
    }
    await writeRecord(backupDir, record);
    if (await exists(live)) await move(live, local);
    else await mkdir(local, { recursive: true });
  }
  if (record.moved.includes('mu-plugins')) {
    // Studio's own loader and the SQLite integration it runs on.
    const old = path.join(backupDir, 'wp-content', 'mu-plugins');
    for (const name of await readdir(old)) {
      if (STUDIO_MU_PLUGINS.has(name) || name === 'sqlite-database-integration') {
        await cp(path.join(old, name), path.join(content, 'mu-plugins', name), { recursive: true, force: true });
      }
    }
  }
  return record;
}

/**
 * Puts the Studio site back as it was before a pull, from the folder that
 * PullResult.backupDir names. The backup itself stays.
 */
export async function restorePull(backupDir: string): Promise<void> {
  const record = await readRecord(backupDir);
  await restoreFrom(backupDir, record, true);
}

async function restoreFrom(backupDir: string, record: BackupRecord, keepBackup = false): Promise<void> {
  const content = path.join(record.sitePath, 'wp-content');
  for (const dir of [...record.moved, ...record.created]) {
    const local = path.join(content, dir);
    await rm(local, { recursive: true, force: true });
    if (record.moved.includes(dir)) {
      const saved = path.join(backupDir, 'wp-content', dir);
      if (keepBackup) await cp(saved, local, { recursive: true });
      else await move(saved, local);
    }
  }
  if (record.database) {
    const inspection = await inspectSite(record.sitePath);
    const dbDir = inspection.sqliteFile ? path.dirname(inspection.sqliteFile) : path.join(content, 'database');
    await rm(dbDir, { recursive: true, force: true });
    await cp(path.join(backupDir, 'database'), dbDir, { recursive: true });
  }
}

/**
 * Imports the dump with Studio's own CLI. The import is never cut off: once it
 * has started, a stop request is only recorded and the process is left to run
 * to the end, so a half-written database is never left behind. Returns true
 * when the caller asked to stop while the import ran.
 */
async function importDatabase(cli: StudioCli, sitePath: string, sqlFile: string, bus: EventBus, signal: AbortSignal | undefined): Promise<boolean> {
  const result = await runStudioCli(cli, ['import', sqlFile, '--path', sitePath], {
    cwd: sitePath,
    signal,
    waitForExit: true,
    onAbort: () => bus.log('info', 'Stopping after the import finishes.', 'pull-import'),
    onLine: (line) => bus.log('debug', `studio: ${line}`, 'pull-import'),
  });
  if (result.aborted) {
    // A stop was asked for, but the import still ran to the end. If it also
    // failed, keep the error in the log before the Studio site is put back.
    if (result.exitCode !== 0) {
      const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-6).join(' ');
      bus.log('error', `WordPress Studio could not import the live database (exit code ${result.exitCode}). ${tail}`.trim(), 'pull-import');
    }
    return true;
  }
  if (result.exitCode !== 0) {
    const output = `${result.stderr}\n${result.stdout}`;
    const tail = output.trim().split('\n').slice(-6).join(' ');
    if (isMissingImportCommand(output)) {
      throw new ShipcoveError(
        'IMPORT_UNSUPPORTED',
        `WordPress Studio does not have the "import" command this pull needs. Update WordPress Studio, then try the pull again. ${tail}`.trim(),
        { details: { exitCode: result.exitCode } },
      );
    }
    throw new ShipcoveError('IMPORT_FAILED', `WordPress Studio could not import the live database (exit code ${result.exitCode}). ${tail}`.trim(), {
      details: { exitCode: result.exitCode },
    });
  }
  return false;
}

/** True when Studio's CLI does not know the `import` command at all (too old). */
function isMissingImportCommand(output: string): boolean {
  return /unknown (?:argument|command)|not a registered (?:wp )?command|is not a registered (?:wp )?command|did you mean|command not found/i.test(output);
}

async function readRange(file: string, start: number, length: number): Promise<Buffer> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
      const { bytesRead } = await fh.read(buf, done, length - done, start + done);
      if (bytesRead === 0) break;
      done += bytesRead;
    }
    return buf.subarray(0, done);
  } finally {
    await fh.close();
  }
}

function emptyStream() {
  return (async function* () {
    // An empty file.
  })();
}

/** Renames, or copies and deletes when the two folders are on different disks. */
async function move(from: string, to: string): Promise<void> {
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true });
    await rm(from, { recursive: true, force: true });
  }
}

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

async function writeRecord(backupDir: string, record: BackupRecord): Promise<void> {
  await writeFile(path.join(backupDir, 'shipcove-pull-backup.json'), JSON.stringify(record, null, 2) + '\n', 'utf8');
}

async function readRecord(backupDir: string): Promise<BackupRecord> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(backupDir, 'shipcove-pull-backup.json'), 'utf8'));
  } catch {
    throw new ShipcoveError('BACKUP_GONE', 'That copy of the Studio site is missing or damaged.');
  }
  const r = parsed as Partial<BackupRecord>;
  const dirOk = (list: unknown) => Array.isArray(list) && list.every((d) => (DEPLOYED_DIRS as readonly string[]).includes(d as string));
  if (r?.version !== 1 || typeof r.sitePath !== 'string' || !dirOk(r.moved) || !dirOk(r.created) || typeof r.database !== 'boolean') {
    throw new ShipcoveError('BACKUP_GONE', 'That copy of the Studio site is missing or damaged.');
  }
  return r as BackupRecord;
}

function stripSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function safeName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'site';
}

export type { EngineEvent };
