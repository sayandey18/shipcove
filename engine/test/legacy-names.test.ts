import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { envSetting, envSettingWithName } from '../src/env';
import { normaliseErrorCode } from '../src/http/client';
import { formatConnectionString, parseConnectionString } from '../src/http/connection';
import { collectWpContent } from '../src/package/files';
import { makeStudioSite } from './helpers/site';

// Shipcove was called WPShip up to app 0.5.0 and plugin 1.0.6. What users
// saved or set up under the old names must keep working.

const SECRET = 'Zt0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN';
const KEY = 'wpk_3f9a1c2b7d4e5f60';

describe('the old WPShip names', () => {
  it('accepts a wpship1. connection string from WPShip Receiver', () => {
    const json = JSON.stringify({ v: 1, url: 'https://shop.example.org/', keyId: KEY, secret: SECRET });
    const old = 'wpship1.' + Buffer.from(json).toString('base64url');
    expect(parseConnectionString(`  ${old}\n`)).toEqual({ url: 'https://shop.example.org', keyId: KEY, secret: SECRET });
  });

  it('still writes new connection strings with the shipcove1. prefix', () => {
    expect(formatConnectionString({ url: 'https://a.example', keyId: KEY, secret: SECRET }).startsWith('shipcove1.')).toBe(true);
  });

  it('reads wpship_ error codes as shipcove_ ones', () => {
    expect(normaliseErrorCode('wpship_clock_skew')).toBe('shipcove_clock_skew');
    expect(normaliseErrorCode('shipcove_busy')).toBe('shipcove_busy');
    expect(normaliseErrorCode('rest_no_route')).toBe('rest_no_route');
  });

  it('reads WPSHIP_ environment settings when the SHIPCOVE_ one is not set', () => {
    expect(envSetting('CONNECTION', { WPSHIP_CONNECTION: 'old' })).toBe('old');
    expect(envSetting('CONNECTION', { WPSHIP_CONNECTION: 'old', SHIPCOVE_CONNECTION: 'new' })).toBe('new');
    expect(envSetting('CONNECTION', {})).toBeUndefined();
    expect(envSettingWithName('STUDIO_CLI', { WPSHIP_STUDIO_CLI: '/x' })).toEqual({ value: '/x', variable: 'WPSHIP_STUDIO_CLI' });
  });
});

describe('packages leave out the receiver under either name', () => {
  let site: string;
  beforeAll(async () => {
    site = await makeStudioSite();
    const content = path.join(site, 'wp-content');
    for (const dir of ['plugins/shipcove-receiver', 'plugins/wpship-receiver', 'plugins/wpship-receiver-addon']) {
      await mkdir(path.join(content, dir), { recursive: true });
    }
    await writeFile(path.join(content, 'plugins/shipcove-receiver/shipcove-receiver.php'), '<?php\n');
    await writeFile(path.join(content, 'plugins/wpship-receiver/wpship-receiver.php'), '<?php\n');
    await writeFile(path.join(content, 'plugins/wpship-receiver-addon/addon.php'), '<?php\n');
    await writeFile(path.join(content, 'mu-plugins/wpship-guard.php'), '<?php\n');
    await writeFile(path.join(content, 'mu-plugins/shipcove-guard.php'), '<?php\n');
  }, 60_000);
  afterAll(async () => {
    await rm(site, { recursive: true, force: true });
  });

  it('skips both receiver folders and both guards, and nothing else', async () => {
    const result = await collectWpContent({ sitePath: site });
    const files = result.files.map((f) => f.archivePath);
    const skipped = result.skipped.map((s) => s.archivePath);
    for (const p of [
      'wp-content/plugins/shipcove-receiver/',
      'wp-content/plugins/wpship-receiver/',
      'wp-content/mu-plugins/wpship-guard.php',
      'wp-content/mu-plugins/shipcove-guard.php',
    ]) {
      expect(skipped).toContain(p);
    }
    expect(files.some((f) => f.includes('/shipcove-receiver/') || f.includes('/wpship-receiver/') || f.endsWith('-guard.php'))).toBe(false);
    expect(files).toContain('wp-content/plugins/wpship-receiver-addon/addon.php');
  });
});
