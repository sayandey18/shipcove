/**
 * The built-in SQLite converter writes the dump through a file stream. When the
 * conversion fails or is cancelled part way, that stream must still be closed,
 * or the half-written file stays open (on Windows it can't then be deleted).
 */
import type { WriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertSqliteToMysql } from '../src/db/sqlite-to-mysql';

const opened = vi.hoisted(() => [] as WriteStream[]);
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    createWriteStream: ((...args: Parameters<typeof real.createWriteStream>) => {
      const stream = real.createWriteStream(...args);
      opened.push(stream);
      return stream;
    }) as typeof real.createWriteStream,
  };
});

const FIXTURE = path.join(__dirname, 'fixtures/legacy-v2.ht.sqlite');
const cleanup: string[] = [];
afterEach(async () => {
  opened.splice(0);
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('a conversion that stops part way', () => {
  it('closes the output file when it is cancelled', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-close-'));
    cleanup.push(dir);
    const controller = new AbortController();
    controller.abort();
    await expect(
      convertSqliteToMysql({ sqliteFile: FIXTURE, outFile: path.join(dir, 'db.sql'), tablePrefix: 'wp_', signal: controller.signal }),
    ).rejects.toThrow();
    expect(opened).toHaveLength(1);
    expect(opened[0]!.closed).toBe(true);
  });

  it('closes the output file when a progress callback throws', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-close-'));
    cleanup.push(dir);
    await expect(
      convertSqliteToMysql({
        sqliteFile: FIXTURE,
        outFile: path.join(dir, 'db.sql'),
        tablePrefix: 'wp_',
        onProgress: () => {
          throw new Error('stop');
        },
      }),
    ).rejects.toThrow(/stop/);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.closed).toBe(true);
  });

  it('still closes the output file after a conversion that works', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-close-'));
    cleanup.push(dir);
    await convertSqliteToMysql({ sqliteFile: FIXTURE, outFile: path.join(dir, 'db.sql'), tablePrefix: 'wp_' });
    expect(opened).toHaveLength(1);
    expect(opened[0]!.closed).toBe(true);
  });
});
