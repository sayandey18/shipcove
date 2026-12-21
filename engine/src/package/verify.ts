import { createHash } from 'node:crypto';
import { ShipcoveError } from '../errors';
import {
  CHECKSUMS_FILE,
  DATABASE_FILE,
  MANIFEST_FILE,
  REUSE_FILE,
  isSafeArchivePath,
  parseChecksums,
  validateManifest,
  type PackageManifest,
} from './manifest';
import { listZip, readZipEntries } from './zip';

export interface PackageLimits {
  maxPackageBytes: number;
  maxUncompressedBytes: number;
  maxEntries: number;
  /** Largest compression ratio allowed for an entry over 1 MiB. */
  maxRatio: number;
}

/** Entries at or below this size are not held to the compression-ratio limit (same as the plugin). */
export const RATIO_CHECK_MIN_BYTES = 1024 * 1024;

/**
 * True when a ZIP entry compresses more than `maxRatio`:1 and is big enough
 * for the receiver's zip-bomb guard to refuse it.
 */
export function exceedsRatio(
  entry: { uncompressedSize: number; compressedSize: number },
  maxRatio: number,
): boolean {
  return (
    entry.uncompressedSize > RATIO_CHECK_MIN_BYTES &&
    entry.compressedSize > 0 &&
    entry.uncompressedSize / entry.compressedSize > maxRatio
  );
}

/** The receiver's defaults (PROTOCOL.md §4.4). The server's GET /status values win when known. */
export const DEFAULT_LIMITS: PackageLimits = {
  maxPackageBytes: 2 * 1024 ** 3,
  maxUncompressedBytes: 8 * 1024 ** 3,
  maxEntries: 200_000,
  maxRatio: 200,
};

export interface VerifyResult {
  manifest: PackageManifest;
  /** Files the server copies from the live site (reuse.sha256), path to SHA-256; empty for a package that sends everything. */
  reuse: Map<string, string>;
  entries: number;
  uncompressedBytes: number;
  problems: string[];
}

/**
 * Checks a finished package the way the receiver will: structure, paths,
 * limits, manifest, and (with `deep`) every file's SHA-256 against
 * checksums.sha256. Throws PACKAGE_INVALID listing every problem found.
 */
export async function verifyPackage(
  file: string,
  options: { limits?: Partial<PackageLimits>; deep?: boolean; packageBytes?: number } = {},
): Promise<VerifyResult> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const problems: string[] = [];
  const entries = await listZip(file);

  const names = new Set<string>();
  let uncompressed = 0;
  let fileEntries = 0;
  for (const entry of entries) {
    if (names.has(entry.name)) problems.push(`duplicate entry ${entry.name}`);
    names.add(entry.name);
    if (!isSafeArchivePath(entry.name)) problems.push(`unsafe path ${JSON.stringify(entry.name)}`);
    if (entry.isSymlink) problems.push(`symbolic link ${entry.name}`);
    if (entry.unixMode !== undefined && !entry.isDirectory) {
      const type = entry.unixMode & 0o170000;
      if (type !== 0 && type !== 0o100000) problems.push(`special file ${entry.name}`);
    }
    if (entry.isDirectory) continue;
    fileEntries++;
    uncompressed += entry.uncompressedSize;
    if (exceedsRatio(entry, limits.maxRatio)) {
      problems.push(`${entry.name} compresses more than ${limits.maxRatio}:1`);
    }
    const root = entry.name === MANIFEST_FILE || entry.name === CHECKSUMS_FILE || entry.name === DATABASE_FILE || entry.name === REUSE_FILE;
    if (!root && !entry.name.startsWith('wp-content/')) problems.push(`${entry.name} is outside wp-content/`);
  }
  for (const required of [MANIFEST_FILE, CHECKSUMS_FILE]) {
    if (!names.has(required)) problems.push(`${required} is missing`);
  }
  if (entries.length > limits.maxEntries) problems.push(`${entries.length} entries, over the limit of ${limits.maxEntries}`);
  if (uncompressed > limits.maxUncompressedBytes) {
    problems.push(`${uncompressed} bytes uncompressed, over the limit of ${limits.maxUncompressedBytes}`);
  }
  if (options.packageBytes !== undefined && options.packageBytes > limits.maxPackageBytes) {
    problems.push(`package is ${options.packageBytes} bytes, over the limit of ${limits.maxPackageBytes}`);
  }
  if (problems.length > 0) throw invalid(problems);

  // Read the small root files, and hash everything when deep.
  let manifestText = '';
  let checksumsText = '';
  let reuseText: string | undefined;
  const actual = new Map<string, string>();
  await readZipEntries(file, async (name, stream) => {
    const wantText = name === MANIFEST_FILE || name === CHECKSUMS_FILE || name === REUSE_FILE;
    if (!wantText && !options.deep) {
      stream.resume();
      await new Promise((resolve, reject) => {
        stream.on('end', resolve);
        stream.on('error', reject);
      });
      return;
    }
    const hash = createHash('sha256');
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      hash.update(chunk);
      if (wantText) {
        size += chunk.length;
        if (size > 64 * 1024 * 1024) throw invalid([`${name} is too large`]);
        parts.push(chunk);
      }
    }
    actual.set(name, hash.digest('hex'));
    if (name === MANIFEST_FILE) manifestText = Buffer.concat(parts).toString('utf8');
    if (name === CHECKSUMS_FILE) checksumsText = Buffer.concat(parts).toString('utf8');
    if (name === REUSE_FILE) reuseText = Buffer.concat(parts).toString('utf8');
  });

  if (Buffer.byteLength(manifestText) > 1024 * 1024) problems.push('manifest.json is over 1 MiB');
  let manifest: PackageManifest;
  try {
    manifest = validateManifest(JSON.parse(manifestText));
  } catch (error) {
    throw invalid([...problems, (error as Error).message]);
  }

  const listed = parseChecksums(checksumsText);
  const expectedNames = new Set([...names].filter((n) => !n.endsWith('/') && n !== MANIFEST_FILE && n !== CHECKSUMS_FILE && n !== REUSE_FILE));
  for (const name of expectedNames) if (!listed.has(name)) problems.push(`${name} is not listed in ${CHECKSUMS_FILE}`);
  for (const name of listed.keys()) if (!expectedNames.has(name)) problems.push(`${CHECKSUMS_FILE} lists ${name}, which is not in the zip`);

  const checksumsHash = actual.get(CHECKSUMS_FILE);
  if (checksumsHash && checksumsHash !== manifest.files.checksumsSha256) problems.push('checksums.sha256 does not match manifest');
  if (manifest.db) {
    if (!names.has(DATABASE_FILE)) problems.push(`${DATABASE_FILE} is missing`);
    else if (listed.get(DATABASE_FILE) !== manifest.db.sha256) problems.push('database.sql hash differs between manifest and checksums');
  } else if (names.has(DATABASE_FILE)) {
    problems.push('database.sql is in the package, but the manifest describes no database');
  }
  const wpFiles = [...listed.keys()].filter((n) => n.startsWith('wp-content/'));
  if (wpFiles.length !== manifest.files.count) problems.push(`manifest says ${manifest.files.count} files, zip has ${wpFiles.length}`);
  let reuse = new Map<string, string>();
  if (manifest.files.reuse) {
    if (reuseText === undefined) problems.push(`${REUSE_FILE} is missing`);
    else {
      if (actual.get(REUSE_FILE) !== manifest.files.reuseSha256) problems.push(`${REUSE_FILE} does not match manifest`);
      reuse = parseChecksums(reuseText, REUSE_FILE);
      if (reuse.size !== manifest.files.reuseCount) problems.push(`manifest says ${manifest.files.reuseCount} reused files, ${REUSE_FILE} lists ${reuse.size}`);
      for (const name of reuse.keys()) {
        if (!name.startsWith('wp-content/') || !isSafeArchivePath(name)) problems.push(`${REUSE_FILE} lists an unsafe path ${JSON.stringify(name)}`);
        else if (listed.has(name)) problems.push(`${name} is both in the zip and in ${REUSE_FILE}`);
      }
    }
  } else if (reuseText !== undefined) {
    problems.push(`${REUSE_FILE} is in the package, but the manifest does not mention it`);
  }
  if (!manifest.db && wpFiles.length === 0 && reuse.size === 0) problems.push('the package has neither a database nor files, so there is nothing to publish');

  if (options.deep) {
    for (const [name, sha] of listed) {
      const got = actual.get(name);
      if (got !== sha) problems.push(`${name}: content does not match its checksum`);
    }
  }
  if (problems.length > 0) throw invalid(problems);
  return { manifest, reuse, entries: fileEntries, uncompressedBytes: uncompressed, problems };
}

function invalid(problems: string[]): ShipcoveError {
  const shown = problems.slice(0, 10).join('; ');
  const more = problems.length > 10 ? ` (and ${problems.length - 10} more)` : '';
  return new ShipcoveError('PACKAGE_INVALID', `The package is not valid: ${shown}${more}.`, { details: { problems } });
}
