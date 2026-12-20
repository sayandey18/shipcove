import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { ShipcoveError, throwIfAborted } from '../errors';

/** Extensions that are already compressed; deflating them again only costs time. */
const STORED = /\.(jpe?g|png|gif|webp|avif|heic|ico|mp[34]|m4[av]|mov|avi|mkv|webm|ogg|oga|ogv|opus|flac|aac|wav|zip|gz|tgz|bz2|xz|7z|rar|woff2?|eot|pdf|docx|xlsx|pptx|odt|epub|br|zst)$/i;

export function shouldStore(name: string): boolean {
  return STORED.test(name);
}

export interface ZipFileInput {
  archivePath: string;
  sourcePath: string;
  size: number;
  mtime: Date;
  /** Put the file in without compression (already-compressed media, or data that compresses too well). */
  store?: boolean;
}

export interface WriteZipOptions {
  outFile: string;
  /** Files streamed from disk; each one's SHA-256 is computed from the exact bytes put in the zip. */
  files: ZipFileInput[];
  /**
   * Called once every streamed file is in, with their hashes. Returns entries to add last
   * (checksums.sha256 and manifest.json, which depend on those hashes).
   */
  finish: (hashes: Map<string, string>) => { name: string; data: Buffer }[];
  signal?: AbortSignal;
  onProgress?: (bytesDone: number, filesDone: number) => void;
}

export interface WriteZipResult {
  sha256: string;
  bytes: number;
  entries: number;
}

/**
 * Writes the package zip in one pass. Each file is hashed while it is read
 * into the zip, so the checksum always matches what was packaged even if
 * the file on disk changes a moment later. If a file's size changes while
 * it is read, yazl stops with an error and the build fails cleanly.
 */
export async function writeZip(options: WriteZipOptions): Promise<WriteZipResult> {
  throwIfAborted(options.signal);
  const zip = new yazl.ZipFile();
  const hashes = new Map<string, string>();
  const zipHash = createHash('sha256');
  let zipBytes = 0;
  let doneBytes = 0;
  let doneFiles = 0;
  let pendingFiles = options.files.length;
  let failed: unknown;

  const fail = (error: unknown) => {
    if (failed) return;
    failed = error;
    // Stop the output; pipeline below then rejects.
    counter.destroy(error instanceof Error ? error : new Error(String(error)));
  };

  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      zipHash.update(chunk);
      zipBytes += chunk.length;
      cb(null, chunk);
    },
  });

  const finishEntries = () => {
    try {
      for (const entry of options.finish(hashes)) {
        zip.addBuffer(entry.data, entry.name, { mtime: new Date(), mode: 0o100644, compress: true });
      }
      zip.end();
    } catch (error) {
      fail(error);
    }
  };

  const onAbort = () => fail(new ShipcoveError('CANCELLED', 'The operation was cancelled.'));
  options.signal?.addEventListener('abort', onAbort, { once: true });

  for (const file of options.files) {
    // yazl asks for each stream only when it reaches that entry, so one file is open at a time.
    zip.addReadStreamLazy(
      file.archivePath,
      { mtime: file.mtime, mode: 0o100644, compress: !(file.store || shouldStore(file.archivePath)), size: file.size },
      (cb) => {
        const hash = createHash('sha256');
        const read = createReadStream(file.sourcePath);
        // Hash exactly the bytes yazl receives.
        const tap = new Transform({
          transform(chunk: Buffer, _enc, done) {
            hash.update(chunk);
            doneBytes += chunk.length;
            done(null, chunk);
          },
          flush(done) {
            hashes.set(file.archivePath, hash.digest('hex'));
            doneFiles++;
            options.onProgress?.(doneBytes, doneFiles);
            pendingFiles--;
            if (pendingFiles === 0) setImmediate(finishEntries);
            done();
          },
        });
        read.on('error', (error) => {
          const wrapped = new ShipcoveError('PACKAGE_INVALID', `Could not read ${file.archivePath}: ${error.message}`, { cause: error });
          tap.destroy(wrapped);
          fail(wrapped);
        });
        read.pipe(tap);
        cb(null, tap);
      },
    );
  }
  if (options.files.length === 0) finishEntries();

  try {
    await pipeline(zip.outputStream, counter, createWriteStream(options.outFile));
  } catch (error) {
    throw failed ?? new ShipcoveError('PACKAGE_INVALID', `Writing the package failed: ${(error as Error).message}`, { cause: error });
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
  }
  if (failed) throw failed;
  return { sha256: zipHash.digest('hex'), bytes: zipBytes, entries: options.files.length };
}

export interface ZipEntryInfo {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  isDirectory: boolean;
  isSymlink: boolean;
  /** Unix file type bits from the external attributes, when the zip was made on Unix. */
  unixMode: number | undefined;
}

/** How every package is opened for reading: one entry at a time, with sizes and names checked. */
const YAUZL_OPTIONS: yauzl.Options = { lazyEntries: true, decodeStrings: true, validateEntrySizes: true, strictFileNames: true };

/** Lists a zip's entries without extracting. */
export function listZip(file: string): Promise<ZipEntryInfo[]> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, YAUZL_OPTIONS, (err, zipfile) => {
      if (err || !zipfile) return reject(new ShipcoveError('PACKAGE_INVALID', `Not a readable zip: ${err?.message ?? 'unknown error'}`, { cause: err }));
      const entries: ZipEntryInfo[] = [];
      zipfile.on('entry', (entry: yauzl.Entry) => {
        const madeBy = entry.versionMadeBy >> 8;
        const unixMode = madeBy === 3 ? (entry.externalFileAttributes >>> 16) & 0xffff : undefined;
        entries.push({
          name: entry.fileName,
          compressedSize: entry.compressedSize,
          uncompressedSize: entry.uncompressedSize,
          isDirectory: entry.fileName.endsWith('/'),
          isSymlink: unixMode !== undefined && (unixMode & 0o170000) === 0o120000,
          unixMode,
        });
        zipfile.readEntry();
      });
      zipfile.on('end', () => resolve(entries));
      zipfile.on('error', (e: Error) => reject(new ShipcoveError('PACKAGE_INVALID', `Corrupt zip: ${e.message}`, { cause: e })));
      zipfile.readEntry();
    });
  });
}

/** Streams every file entry through `onEntry`, which gets a readable stream of its content. */
export function readZipEntries(
  file: string,
  onEntry: (name: string, stream: NodeJS.ReadableStream) => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, YAUZL_OPTIONS, (err, zipfile) => {
      if (err || !zipfile) return reject(new ShipcoveError('PACKAGE_INVALID', `Not a readable zip: ${err?.message ?? 'unknown error'}`, { cause: err }));
      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName.endsWith('/')) return zipfile.readEntry();
        zipfile.openReadStream(entry, (openErr, stream) => {
          if (openErr || !stream) {
            zipfile.close();
            return reject(new ShipcoveError('PACKAGE_INVALID', `Cannot read ${entry.fileName}: ${openErr?.message}`, { cause: openErr }));
          }
          onEntry(entry.fileName, stream).then(
            () => zipfile.readEntry(),
            (e: unknown) => {
              zipfile.close();
              reject(e);
            },
          );
        });
      });
      zipfile.on('end', () => resolve());
      zipfile.on('error', (e: Error) => reject(new ShipcoveError('PACKAGE_INVALID', `Corrupt zip: ${e.message}`, { cause: e })));
      zipfile.readEntry();
    });
  });
}

export async function sha256File(file: string, signal?: AbortSignal): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  await pipeline(
    createReadStream(file),
    new Transform({
      transform(chunk: Buffer, _e, cb) {
        hash.update(chunk);
        bytes += chunk.length;
        cb();
      },
    }),
    { signal },
  );
  return { sha256: hash.digest('hex'), bytes };
}
