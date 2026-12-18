import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { avatarTone, siteInitials } from '../src/renderer/components/site-avatar';
import type { StudioSite } from '../src/shared/types';

const APP = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(APP, p), 'utf8');

const site = (over: Partial<StudioSite> = {}): StudioSite => ({ id: 'a1', name: 'Bakery', path: '/sites/bakery', database: 'sqlite', source: 'studio', ...over });

describe('site avatars in the sidebar', () => {
  it('uses the first letters of the first two words', () => {
    expect(siteInitials('Harbor Cafe')).toBe('HC');
    expect(siteInitials('  old   shop  ')).toBe('OS');
    expect(siteInitials('Portfolio 2027')).toBe('P2');
  });

  it('uses two letters of a one-word name, and a question mark for no name', () => {
    expect(siteInitials('Bakery')).toBe('BA');
    expect(siteInitials('x')).toBe('X');
    expect(siteInitials('   ')).toBe('?');
  });

  it('keeps a site on the same colour, and marks an unknown database as a warning', () => {
    expect(avatarTone(site())).toBe(avatarTone(site()));
    expect(avatarTone(site({ database: 'unknown' }))).toContain('bg-warning');
  });
});

describe('the dark frame', () => {
  it('paints the window title bar in the frame colour of each theme', () => {
    // main.ts draws the native title bar buttons over the page's own strip, so the colours must match styles.css.
    const css = read('src/renderer/styles.css');
    const main = read('src/main/main.ts');
    const chrome = [...css.matchAll(/--c-chrome:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]!.toLowerCase());
    expect(chrome).toHaveLength(2);
    const light = /light:\s*\{\s*color:\s*'(#[0-9a-f]{6})'/i.exec(main)?.[1]?.toLowerCase();
    const dark = /dark:\s*\{\s*color:\s*'(#[0-9a-f]{6})'/i.exec(main)?.[1]?.toLowerCase();
    expect([light, dark]).toEqual(chrome);
  });

  it('keeps the four names the smoke and e2e tests click', () => {
    const shell = read('src/renderer/App.tsx');
    for (const name of ["label: 'Publish'", "label: 'History'", "label: 'Studio sites'", 'aria-label="Target hosts"']) expect(shell).toContain(name);
  });
});

describe('switching sites during a run', () => {
  it('guards the chosen site in the store, so no screen can switch it mid-run', () => {
    const store = read('src/renderer/state/store.tsx');
    expect(store).toMatch(/canChooseSite\(runNow, prev, id\)/);
  });

  it('greys out the other sites in the sidebar and on the Studio sites screen', () => {
    const app = read('src/renderer/App.tsx');
    expect(app).toMatch(/locked=\{!!lockReason && site\.id !== selectedSiteId/);
    expect(app).toMatch(/aria-disabled=\{locked/);
    const sitesScreen = read('src/renderer/screens/SitesScreen.tsx');
    expect(sitesScreen).toMatch(/disabled=\{!!locked\?\.publish\}/);
  });
});
