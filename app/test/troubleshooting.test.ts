import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TROUBLESHOOTING_SECTIONS, TROUBLESHOOTING_URL, troubleshootingUrl } from '../src/shared/troubleshooting';

/** The link GitHub gives a Markdown heading: lower case, punctuation dropped (not - or _), spaces as dashes. */
function githubAnchor(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const guide = readFileSync(path.join(__dirname, '..', '..', 'docs', 'TROUBLESHOOTING.md'), 'utf8');
const anchors = new Set(guide.split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => githubAnchor(l.replace(/^#+ /, ''))));

describe('errors link to the troubleshooting guide', () => {
  it('every linked section exists in docs/TROUBLESHOOTING.md', () => {
    for (const [code, anchor] of Object.entries(TROUBLESHOOTING_SECTIONS)) expect(anchors.has(anchor), `${code} → #${anchor}`).toBe(true);
  });

  it('covers the common errors: busy, sign-in failed, disk full and protocol mismatch', () => {
    for (const code of ['BUSY', 'AUTH_FAILED', 'DISK_FULL', 'PROTOCOL_MISMATCH']) expect(troubleshootingUrl(code)).toBe(`${TROUBLESHOOTING_URL}#${TROUBLESHOOTING_SECTIONS[code]}`);
    expect(TROUBLESHOOTING_URL).toBe('https://github.com/sayandey18/shipcove/blob/main/docs/TROUBLESHOOTING.md');
  });

  it('gives no link for other codes, nothing, or names of built-in object properties', () => {
    expect(troubleshootingUrl('UNEXPECTED')).toBeNull();
    expect(troubleshootingUrl(undefined)).toBeNull();
    expect(troubleshootingUrl('')).toBeNull();
    expect(troubleshootingUrl('constructor')).toBeNull();
    expect(troubleshootingUrl('__proto__')).toBeNull();
  });

  it('works out anchors the way GitHub does', () => {
    expect(githubAnchor('NETWORK and TIMEOUT')).toBe('network-and-timeout');
    expect(githubAnchor('AUTH_FAILED')).toBe('auth_failed');
  });
});
