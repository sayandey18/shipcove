import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNDLED_RECEIVER_VERSION, compareVersions, isReceiverOutdated } from '../src/shared/receiver';

const pluginRoot = path.resolve(__dirname, '..', '..', 'plugin');

describe('the receiver plugin version this app ships with', () => {
  it('matches the plugin in this repository (header, constant and committed ZIP)', () => {
    const php = readFileSync(path.join(pluginRoot, 'shipcove-receiver', 'shipcove-receiver.php'), 'utf8');
    expect(/^\s*\*\s*Version:\s*(\S+)/m.exec(php)?.[1]).toBe(BUNDLED_RECEIVER_VERSION);
    expect(/define\(\s*'SHIPCOVE_RECEIVER_VERSION',\s*'([^']+)'\s*\)/.exec(php)?.[1]).toBe(BUNDLED_RECEIVER_VERSION);
    expect(readFileSync(path.join(pluginRoot, 'dist', `shipcove-receiver-${BUNDLED_RECEIVER_VERSION}.zip.sha256`), 'utf8')).toMatch(/^[0-9a-f]{64}/);
  });
});

describe('comparing plugin versions', () => {
  it('orders versions by number, not as text', () => {
    expect(compareVersions('1.1.0', '1.1.1')).toBeLessThan(0);
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('1.1.1', '1.1.1')).toBe(0);
    expect(compareVersions('2.0', '2.0.0')).toBe(0);
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBeLessThan(0);
    expect(compareVersions('1.2.0', '1.2.0-rc.1')).toBeGreaterThan(0);
  });

  it('claims nothing about a version it cannot read', () => {
    expect(compareVersions('dev', '1.1.1')).toBeNull();
    expect(isReceiverOutdated('dev')).toBe(false);
    expect(isReceiverOutdated(undefined)).toBe(false);
  });

  it('flags only a server plugin older than the bundled one', () => {
    expect(isReceiverOutdated('1.0.1', '1.1.1')).toBe(true);
    expect(isReceiverOutdated('1.1.1', '1.1.1')).toBe(false);
    expect(isReceiverOutdated('1.2.0', '1.1.1')).toBe(false);
  });
});
