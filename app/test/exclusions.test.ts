import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { collectWpContent } from '@shipcove/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRule, MAX_EXCLUDE_RULES, MAX_EXCLUDE_SITES, parseExcludeRules, sanitizeRules, toEnginePatterns } from '../src/shared/exclusions';
import { sanitizeExcludeRules, SettingsStore, withExcludeRules } from '../src/main/settings-store';

describe("reading a site's Don't publish list", () => {
  it('takes one rule per line, skips blanks and notes, and keeps each rule once', () => {
    expect(parseExcludeRules('uploads/backups/\n\n# design files\n*.psd\r\n  uploads/backups/  \n')).toEqual({
      rules: ['uploads/backups/', '*.psd'],
      problems: [],
    });
  });

  it('accepts a Windows path and a leading wp-content/', () => {
    expect(cleanRule('uploads\\backups\\')).toEqual({ rule: 'uploads/backups/' });
    expect(cleanRule('wp-content/uploads/old/')).toEqual({ rule: 'uploads/old/' });
    expect(cleanRule('/wp-content/themes/draft/')).toEqual({ rule: '/themes/draft/' });
    expect(cleanRule('!uploads/keep.jpg')).toEqual({ rule: '!uploads/keep.jpg' });
  });

  it('names the line of each rule it cannot use', () => {
    const { rules, problems } = parseExcludeRules('*.psd\n../wp-config.php\nC:/Users/me/site/wp-content/uploads\n*\nwp-content\n' + 'x'.repeat(400));
    expect(rules).toEqual(['*.psd']);
    expect(problems).toHaveLength(5);
    expect(problems[0]).toMatch(/^Line 2: .*outside wp-content/);
    expect(problems[1]).toMatch(/^Line 3: .*not a full path/);
    expect(problems[2]).toMatch(/^Line 4: .*whole of wp-content/);
    expect(problems[3]).toMatch(/^Line 5: .*whole of wp-content/);
    expect(problems[4]).toMatch(/^Line 6: .*at most 300 characters/);
  });

  it('refuses a list longer than the limit', () => {
    const text = Array.from({ length: MAX_EXCLUDE_RULES + 1 }, (_, i) => `file-${i}.zip`).join('\n');
    expect(parseExcludeRules(text).problems).toEqual([`Keep the list to ${MAX_EXCLUDE_RULES} rules or fewer; it has ${MAX_EXCLUDE_RULES + 1}.`]);
  });
});

describe("turning the Don't publish list into the engine's patterns", () => {
  it('anchors a path inside wp-content and lets a bare name match anywhere', () => {
    expect(toEnginePatterns(['uploads/backups/', '*.psd', 'backups/', '/themes/draft/', '!uploads/keep.jpg', 'uploads/', 'fonts'])).toEqual([
      '/wp-content/uploads/backups/',
      '*.psd',
      'backups/',
      '/wp-content/themes/draft/',
      '!/wp-content/uploads/keep.jpg',
      '/wp-content/uploads/',
      '/wp-content/fonts',
    ]);
  });

  it('leaves out what a person would expect, and nothing else, when the engine collects the files', async () => {
    const site = await mkdtemp(path.join(os.tmpdir(), 'shipcove-ex-site-'));
    try {
      const files = [
        'wp-content/uploads/backups/old.zip',
        'wp-content/uploads/2026/12/logo.psd',
        'wp-content/uploads/2026/12/logo.png',
        'wp-content/uploads/keep.zip',
        'wp-content/uploads/old.zip',
        'wp-content/themes/t/style.css',
        'wp-content/themes/t/uploads/backups/x.css',
        'wp-content/themes/t/fonts/a.woff2',
        'wp-content/fonts/b.woff2',
        'wp-content/plugins/thing/backups/a.sql',
        'wp-content/plugins/thing/thing.php',
      ];
      for (const f of files) {
        await mkdir(path.dirname(path.join(site, f)), { recursive: true });
        await writeFile(path.join(site, f), f);
      }
      const collect = async (rules: string[]) =>
        (await collectWpContent({ sitePath: site, excludePatterns: toEnginePatterns(rules) })).files.map((f) => f.archivePath).sort();
      expect(await collect(['uploads/backups/', '*.psd', 'backups/', 'uploads/*.zip', '!uploads/keep.zip'])).toEqual([
        'wp-content/fonts/b.woff2',
        'wp-content/plugins/thing/thing.php',
        'wp-content/themes/t/fonts/a.woff2',
        'wp-content/themes/t/style.css',
        'wp-content/uploads/2026/12/logo.png',
        'wp-content/uploads/keep.zip',
      ].sort());
      // A rule naming one of wp-content's own folders means that folder only, not a theme's folder of the same name.
      expect(await collect(['fonts/'])).toContain('wp-content/themes/t/fonts/a.woff2');
      expect(await collect(['fonts/'])).not.toContain('wp-content/fonts/b.woff2');
      // A path inside wp-content is anchored there; a bare folder name matches at any depth.
      expect(await collect(['uploads/backups/'])).toContain('wp-content/themes/t/uploads/backups/x.css');
      expect(await collect(['uploads/backups/'])).not.toContain('wp-content/uploads/backups/old.zip');
      expect(await collect(['backups/'])).not.toContain('wp-content/themes/t/uploads/backups/x.css');
      // A whole folder: nothing from it is sent, so the live site keeps its own copy.
      expect((await collect(['uploads/'])).some((f) => f.startsWith('wp-content/uploads/'))).toBe(false);
      expect(await collect(['uploads/'])).toContain('wp-content/themes/t/style.css');
    } finally {
      await rm(site, { recursive: true, force: true });
    }
  });
});

describe("Don't publish lists on disk", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-ex-'));
  });
  afterEach(async () => rm(dir, { recursive: true, force: true }));

  it('keeps usable rules for valid site ids only', () => {
    expect(
      sanitizeExcludeRules({
        'site-1': ['uploads/backups/', 7, '../x', 'uploads/backups/', '*.psd'],
        '../bad': ['*.zip'],
        empty: [],
        wrong: 'uploads/',
      }),
    ).toEqual({ 'site-1': ['uploads/backups/', '*.psd'] });
    expect(sanitizeExcludeRules(null)).toEqual({});
    expect(sanitizeRules(Array.from({ length: MAX_EXCLUDE_RULES + 10 }, (_, i) => `f${i}.zip`))).toHaveLength(MAX_EXCLUDE_RULES);
  });

  it('removes a site whose list is emptied and keeps only the newest sites', () => {
    const all = withExcludeRules({ a: ['*.psd'] }, 'b', ['uploads/']);
    expect(withExcludeRules(all, 'a', [])).toEqual({ b: ['uploads/'] });
    const many = Object.fromEntries(Array.from({ length: MAX_EXCLUDE_SITES }, (_, i) => [`s${i}`, ['*.psd']]));
    const next = withExcludeRules(many, 'new', ['*.zip']);
    expect(Object.keys(next)).toHaveLength(MAX_EXCLUDE_SITES);
    expect(next.s0).toBeUndefined();
    expect(Object.keys(next).at(-1)).toBe('new');
  });

  it('survives a restart', async () => {
    const file = path.join(dir, 'settings.json');
    await new SettingsStore(file).update((s) => ({ ...s, excludeRules: withExcludeRules(s.excludeRules, 'site-1', ['uploads/backups/']) }));
    expect((await new SettingsStore(file).get()).excludeRules).toEqual({ 'site-1': ['uploads/backups/'] });
  });
});
