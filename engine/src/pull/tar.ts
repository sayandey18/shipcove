import { open } from 'node:fs/promises';
import { ShipcoveError } from '../errors';

/**
 * Reading the tar archive the receiver writes for a pull (PROTOCOL.md §9):
 * ustar headers, with pax extended headers for long or non-ASCII names and
 * sizes of 8 GiB or more. Only regular files are accepted; any other entry
 * type (links, devices, folders) makes the archive invalid, because the
 * receiver never writes one.
 */

export interface TarEntry {
  name: string;
  size: number;
  /** Where the entry's data starts in the archive. */
  offset: number;
}

const BLOCK = 512;

export async function listTar(file: string, onEntry: (entry: TarEntry) => Promise<void> | void, maxEntries = 500_000): Promise<number> {
  const fh = await open(file, 'r');
  try {
    const { size: total } = await fh.stat();
    let pos = 0;
    let count = 0;
    let pax: Record<string, string> = {};
    const header = Buffer.alloc(BLOCK);
    for (;;) {
      if (pos + BLOCK > total) throw invalid('the archive ends in the middle of an entry');
      await readExactly(fh, header, pos);
      if (header.every((b) => b === 0)) return count;
      if (!checksumOk(header)) throw invalid(`a header at byte ${pos} is damaged`);
      const type = String.fromCharCode(header[156] ?? 0);
      const name = cString(header, 0, 100);
      const prefix = cString(header, 345, 155);
      let size = parseOctal(header, 124, 12);
      const dataStart = pos + BLOCK;
      if (type === 'x') {
        if (size > 1024 * 1024) throw invalid('a pax header is too large');
        const body = Buffer.alloc(size);
        await readExactly(fh, body, dataStart);
        pax = parsePax(body);
        pos = dataStart + padded(size);
        continue;
      }
      if (type !== '0' && type !== '\0') throw invalid(`the archive holds something other than a plain file (type ${JSON.stringify(type)})`);
      if (pax.size !== undefined) {
        if (!/^\d{1,16}$/.test(pax.size)) throw invalid('a pax size is not a number');
        size = Number(pax.size);
      }
      const full = pax.path ?? (prefix ? `${prefix}/${name}` : name);
      pax = {};
      if (dataStart + size > total) throw invalid(`${full} is cut short`);
      count += 1;
      if (count > maxEntries) throw invalid(`the archive has more than ${maxEntries} files`);
      await onEntry({ name: full, size, offset: dataStart });
      pos = dataStart + padded(size);
    }
  } finally {
    await fh.close();
  }
}

async function readExactly(fh: Awaited<ReturnType<typeof open>>, buf: Buffer, position: number): Promise<void> {
  let done = 0;
  while (done < buf.length) {
    const { bytesRead } = await fh.read(buf, done, buf.length - done, position + done);
    if (bytesRead === 0) throw invalid('the archive ends early');
    done += bytesRead;
  }
}

function padded(size: number): number {
  return Math.ceil(size / BLOCK) * BLOCK;
}

function checksumOk(h: Buffer): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : (h[i] as number);
  return parseOctal(h, 148, 8) === sum;
}

function cString(h: Buffer, start: number, length: number): string {
  const slice = h.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end < 0 ? length : end).toString('utf8');
}

function parseOctal(h: Buffer, start: number, length: number): number {
  const text = h.subarray(start, start + length).toString('ascii').replace(/[\0 ]+$/g, '').trim();
  if (!/^[0-7]*$/.test(text)) throw invalid('a header number is not octal');
  return text === '' ? 0 : parseInt(text, 8);
}

/** "<len> key=value\n" records. */
function parsePax(body: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = 0;
  while (pos < body.length) {
    const space = body.indexOf(0x20, pos);
    if (space < 0) throw invalid('a pax header is malformed');
    const len = Number(body.subarray(pos, space).toString('ascii'));
    if (!Number.isInteger(len) || len <= 0 || pos + len > body.length) throw invalid('a pax header is malformed');
    const record = body.subarray(space + 1, pos + len - 1).toString('utf8');
    const eq = record.indexOf('=');
    if (eq < 0) throw invalid('a pax header is malformed');
    out[record.slice(0, eq)] = record.slice(eq + 1);
    pos += len;
  }
  return out;
}

function invalid(why: string): ShipcoveError {
  return new ShipcoveError('PULL_FAILED', `The export from the live site is not valid: ${why}.`);
}
