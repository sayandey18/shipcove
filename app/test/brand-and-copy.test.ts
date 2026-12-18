import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUTTON_SIZES } from '../src/renderer/components/button-sizes';
import { STEP_LABELS } from '../src/renderer/state/run';

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '..');

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? filesUnder(full) : /\.(tsx?|html)$/.test(e.name) ? [full] : [];
  });
}

describe('buttons', () => {
  it('uses the same text size for the big hero button as for normal buttons', () => {
    expect(BUTTON_SIZES.lg).toContain('text-body');
    expect(BUTTON_SIZES.md).toContain('text-body');
    expect(BUTTON_SIZES.lg).not.toMatch(/text-\[\d+px\]/);
  });
});

describe('host-neutral wording', () => {
  it('never names a hosting control panel in the app', () => {
    // Shipcove works with Plesk, cPanel and other hosts, so the app says
    // "target host", "live site" or "the server" (DESIGN.md, Principles).
    const offenders = filesUnder(path.join(APP, 'src')).filter((f) => /\b(plesk|cpanel)\b/i.test(fs.readFileSync(f, 'utf8')));
    expect(offenders.map((f) => path.relative(APP, f))).toEqual([]);
  });

  it('names the upload step after the server, not a panel', () => {
    expect(STEP_LABELS.upload).toBe('Upload to the server');
  });
});

describe('logo', () => {
  it('ships the same logo in the app as the brand master', () => {
    const master = fs.readFileSync(path.join(ROOT, 'brand', 'shipcove-logo.svg'), 'utf8');
    expect(fs.readFileSync(path.join(APP, 'src', 'renderer', 'assets', 'shipcove-logo.svg'), 'utf8')).toBe(master);
  });

  it('has the Windows icon and the window icon in place', () => {
    const ico = fs.readFileSync(path.join(ROOT, 'installer', 'resources', 'icon.ico'));
    expect(ico.readUInt16LE(2)).toBe(1); // icon file
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + i * 16] || 256);
    expect(sizes).toEqual(expect.arrayContaining([16, 24, 32, 48, 256]));
    const png = fs.readFileSync(path.join(APP, 'src', 'renderer', 'public', 'icon.png'));
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  });
});
