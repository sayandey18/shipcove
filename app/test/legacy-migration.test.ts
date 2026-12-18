import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARKER, migrateLegacyUserData } from '../src/main/legacy-migration';

let appData: string;
let oldDir: string;
let newDir: string;

const write = (dir: string, name: string, body: string) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), body);
};
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8');

beforeEach(() => {
  appData = fs.mkdtempSync(path.join(os.tmpdir(), 'shipcove-appdata-'));
  oldDir = path.join(appData, 'WPShip');
  newDir = path.join(appData, 'Shipcove');
});
afterEach(() => {
  fs.rmSync(appData, { recursive: true, force: true });
});

describe('first start after the rename from WPShip', () => {
  it("copies WPShip's targets, settings and the key file that decrypts the secrets", () => {
    write(oldDir, 'targets.json', '{"version":1,"targets":[{"id":"a"}]}');
    write(oldDir, 'settings.json', '{"theme":"dark"}');
    write(oldDir, 'Local State', '{"os_crypt":{}}');
    write(oldDir, 'Cookies', 'not copied');

    const result = migrateLegacyUserData(newDir, () => new Date('2026-12-18T00:00:00Z'));

    expect(result).toEqual({ migrated: true, copied: ['Local State', 'targets.json', 'settings.json'] });
    expect(read(newDir, 'targets.json')).toBe('{"version":1,"targets":[{"id":"a"}]}');
    expect(read(newDir, 'settings.json')).toBe('{"theme":"dark"}');
    expect(read(newDir, 'Local State')).toBe('{"os_crypt":{}}');
    expect(fs.existsSync(path.join(newDir, 'Cookies'))).toBe(false);
    expect(JSON.parse(read(newDir, MARKER))).toMatchObject({ at: '2026-12-18T00:00:00.000Z', files: ['Local State', 'targets.json', 'settings.json'] });
  });

  it('leaves the WPShip folder exactly as it was', () => {
    write(oldDir, 'targets.json', 'T');
    write(oldDir, 'Local State', 'L');
    migrateLegacyUserData(newDir);
    expect(fs.readdirSync(oldDir).sort()).toEqual(['Local State', 'targets.json']);
    expect(read(oldDir, 'targets.json')).toBe('T');
  });

  it('runs only once', () => {
    write(oldDir, 'targets.json', 'first');
    expect(migrateLegacyUserData(newDir).migrated).toBe(true);
    fs.rmSync(path.join(newDir, 'targets.json')); // e.g. the user removed every target since
    write(oldDir, 'targets.json', 'changed later');
    expect(migrateLegacyUserData(newDir)).toMatchObject({ migrated: false, reason: 'already-done' });
    expect(fs.existsSync(path.join(newDir, 'targets.json'))).toBe(false);
  });

  it("never mixes WPShip's data into data Shipcove already has", () => {
    write(oldDir, 'targets.json', 'old');
    write(newDir, 'settings.json', 'new');
    write(newDir, 'Local State', 'new key');
    expect(migrateLegacyUserData(newDir)).toMatchObject({ migrated: false, reason: 'already-has-data' });
    expect(read(newDir, 'Local State')).toBe('new key');
    expect(fs.existsSync(path.join(newDir, 'targets.json'))).toBe(false);
  });

  it('does nothing on a computer that never had WPShip', () => {
    expect(migrateLegacyUserData(newDir)).toMatchObject({ migrated: false, reason: 'nothing-to-copy' });
    expect(fs.existsSync(newDir)).toBe(false);
  });

  it('leaves a custom data folder (--user-data-dir, tests) empty', () => {
    write(oldDir, 'targets.json', 'x');
    const custom = path.join(appData, 'shipcove-smoke-123');
    expect(migrateLegacyUserData(custom)).toMatchObject({ migrated: false, reason: 'custom-folder' });
    expect(fs.existsSync(custom)).toBe(false);
  });

  it('never stops the app from starting', () => {
    write(oldDir, 'targets.json', 'x');
    fs.writeFileSync(path.join(appData, 'Shipcove'), 'a file where the folder should be');
    expect(migrateLegacyUserData(newDir)).toMatchObject({ migrated: false, reason: 'error' });
  });
});
