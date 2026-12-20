// electron-updater 6 still requires the deprecated lodash.isequal. package.json
// "overrides" installs fast-deep-equal under that name instead. These tests
// check that electron-updater loads it, that it compares update details the
// way lodash did, and that a downloaded update is still recognised.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const req = createRequire(import.meta.url);
const fromUpdater = createRequire(req.resolve('electron-updater'));
const isEqual = fromUpdater('lodash.isequal') as (a: unknown, b: unknown) => boolean;

const updateInfo = () => ({
  version: '0.6.2',
  files: [{ url: 'Shipcove-Setup-0.6.2.exe', sha512: 'abc==', size: 123 }],
  path: 'Shipcove-Setup-0.6.2.exe',
  sha512: 'abc==',
  releaseDate: '2026-12-01T10:00:00.000Z',
});

describe('lodash.isequal replacement', () => {
  it('is fast-deep-equal, as electron-updater loads it', () => {
    const entry = fromUpdater.resolve('lodash.isequal');
    expect((fromUpdater(path.join(path.dirname(entry), 'package.json')) as { name: string }).name).toBe('fast-deep-equal');
  });

  it('compares update details by value, like lodash', () => {
    expect(isEqual(updateInfo(), updateInfo())).toBe(true);
    const reordered = Object.fromEntries(Object.entries(updateInfo()).reverse());
    expect(isEqual(reordered, updateInfo())).toBe(true);
    expect(isEqual({ ...updateInfo(), version: '0.6.3' }, updateInfo())).toBe(false);
    const otherFile = updateInfo();
    otherFile.files[0]!.size = 124;
    expect(isEqual(otherFile, updateInfo())).toBe(false);
    expect(isEqual({ a: undefined }, {})).toBe(false);
    expect(isEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(isEqual(null, undefined)).toBe(false);
  });
});

describe('electron-updater with the replacement', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-isequal-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reuses an update downloaded in this session only while the details match', async () => {
    const { DownloadedUpdateHelper } = req('electron-updater/out/DownloadedUpdateHelper') as {
      DownloadedUpdateHelper: new (cacheDir: string) => {
        setDownloadedFile(file: string, pkg: string | null, info: unknown, fileInfo: unknown, name: string, save: boolean): Promise<void>;
        validateDownloadedPath(file: string, info: unknown, fileInfo: unknown, logger: unknown): Promise<string | null>;
      };
    };
    const file = path.join(dir, 'Shipcove-Setup-0.6.2.exe');
    await writeFile(file, 'installer');
    const fileInfo = () => ({ url: new URL('https://example.test/Shipcove-Setup-0.6.2.exe'), info: updateInfo().files[0] });
    const logger = { info() {}, warn() {}, error() {} };

    const helper = new DownloadedUpdateHelper(dir);
    await helper.setDownloadedFile(file, null, updateInfo(), fileInfo(), 'Shipcove-Setup-0.6.2.exe', false);
    expect(await helper.validateDownloadedPath(file, updateInfo(), fileInfo(), logger)).toBe(file);
    expect(await helper.validateDownloadedPath(file, { ...updateInfo(), version: '0.6.3' }, fileInfo(), logger)).toBeNull();
  });
});
