import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectStudioSites, inspectSite, parseSites, resolveConfigPath, resolveSqlitePath, studioSiteUrl } from '../src/studio/detect';
import { evaluatePathExpression, parseWpConfig } from '../src/studio/wp-config';
import { makeStudioSite } from './helpers/site';

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function tmp(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-detect-'));
  cleanup.push(dir);
  return dir;
}
async function put(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

describe("reading Studio's site list", () => {
  it('reads ~/.studio/config.json and never keeps the admin password', async () => {
    const home = await tmp();
    await put(
      path.join(home, '.studio/config.json'),
      JSON.stringify({
        version: 2,
        sites: [
          { id: 'a1', name: 'Shop', path: '/sites/shop', port: 8881, phpVersion: '8.3', adminPassword: 'c2VjcmV0' },
          { id: 'b2', name: 'Blog', path: '/sites/blog', port: 8882, customDomain: 'blog.wp.local', enableHttps: true },
        ],
      }),
    );
    const result = await detectStudioSites({ homeDir: home, env: {} });
    expect(result.sites.map((s) => s.name)).toEqual(['Shop', 'Blog']);
    expect(result.sites[0]?.localUrl).toBe('http://localhost:8881');
    expect(result.sites[1]?.localUrl).toBe('https://blog.wp.local');
    expect(JSON.stringify(result)).not.toContain('c2VjcmV0');
  });

  it('follows the movedTo stub and the legacy files', async () => {
    const home = await tmp();
    await put(path.join(home, '.studio/cli.json'), JSON.stringify({ version: 2, movedTo: 'config.json' }));
    await put(path.join(home, '.studio/config.json'), JSON.stringify({ version: 2, sites: [{ id: 'x', name: 'X', path: '/x', port: 1 }] }));
    const result = await detectStudioSites({ homeDir: home, env: {} });
    expect(result.sites.map((s) => s.id)).toEqual(['x']);
  });

  it('copes with no Studio at all', async () => {
    const home = await tmp();
    const result = await detectStudioSites({ homeDir: home, env: {}, platform: 'win32' });
    expect(result.sites).toEqual([]);
    expect(result.searched.length).toBeGreaterThan(0);
  });

  it('skips malformed entries', () => {
    const sites = parseSites([{ id: 1 }, null, { id: 'ok', name: 'Ok', path: '/ok', port: 2 }], 'config.json');
    expect(sites.map((s) => s.id)).toEqual(['ok']);
    expect(studioSiteUrl({ port: 8080 })).toBe('http://localhost:8080');
  });
});

describe('wp-config.php', () => {
  it('ignores commented-out defines and reads the table prefix', () => {
    const info = parseWpConfig(`<?php\n// define('DB_NAME','old');\n/* define('DB_NAME','older'); */\ndefine( 'DB_NAME', 'real' );\n$table_prefix  = "wpx_";\n`);
    expect(info.defines.DB_NAME).toBe('real');
    expect(info.tablePrefix).toBe('wpx_');
  });

  it('evaluates simple path expressions', () => {
    expect(evaluatePathExpression("__DIR__ . '/database/.ht.sqlite'", { dir: '/s/wp-content' })).toBe('/s/wp-content/database/.ht.sqlite');
    expect(evaluatePathExpression("ABSPATH . 'db/x.sqlite'", { dir: '/', ABSPATH: '/s/' })).toBe('/s/db/x.sqlite');
    expect(evaluatePathExpression("getenv('X')", { dir: '/' })).toBeUndefined();
  });
});

describe('finding the SQLite database file', () => {
  it('reads DB_PATH from the Studio drop-in', async () => {
    const site = await tmp();
    const dropIn = `<?php\nif ( ! defined( 'DB_PATH' ) ) {\n\tdefine( 'DB_PATH', __DIR__ . '/database/.ht.sqlite' );\n}\n`;
    expect(await resolveSqlitePath(site, '<?php\n', dropIn)).toBe(path.join(site, 'wp-content/database/.ht.sqlite'));
  });

  it('prefers DB_PATH from wp-config.php over the drop-in', async () => {
    const site = await tmp();
    const config = `<?php\ndefine('DB_PATH', '/private/db.sqlite');\n`;
    const dropIn = `<?php\ndefine( 'DB_PATH', __DIR__ . '/database/.ht.sqlite' );\n`;
    expect(await resolveSqlitePath(site, config, dropIn)).toBe(path.normalize('/private/db.sqlite'));
  });

  it('follows the secret path in database/db-path.php (SQLite Database Integration 3.x)', async () => {
    const site = await tmp();
    await put(
      path.join(site, 'wp-content/database/db-path.php'),
      "<?php\n\n/**\n * SQLite database path.\n */\nreturn __DIR__ . '/.ht.0123abcd/.ht.sqlite';\n",
    );
    await put(path.join(site, 'wp-content/database/.ht.0123abcd/.ht.sqlite'), 'x');
    expect(await resolveSqlitePath(site, '<?php\n', '<?php // sqlite\n')).toBe(path.join(site, 'wp-content/database/.ht.0123abcd/.ht.sqlite'));
  });

  it('uses the legacy file (SQLite Database Integration 2.x) and DB_DIR/DB_FILE', async () => {
    const site = await tmp();
    await put(path.join(site, 'wp-content/database/.ht.sqlite'), 'x');
    expect(await resolveSqlitePath(site, '<?php\n', '<?php // sqlite\n')).toBe(path.join(site, 'wp-content/database/.ht.sqlite'));
    const config = `<?php\ndefine('DB_DIR', '/data/');\ndefine('DB_FILE', 'site.db');\n`;
    expect(await resolveSqlitePath(site, config, '<?php\n')).toBe(path.join('/data', 'site.db'));
  });

  it('inspects a whole Studio-style site', async () => {
    const site = await makeStudioSite();
    cleanup.push(site);
    const info = await inspectSite(site);
    expect(info).toMatchObject({ exists: true, isWordPress: true, database: 'sqlite', tablePrefix: 'wp_', wpVersion: '6.9', problems: [] });
    expect(info.sqliteFile).toBe(path.join(site, 'wp-content/database/.ht.sqlite'));
  });
});

describe('paths taken from PHP and config strings', () => {
  it("normalizes PHP's '/' to Windows separators", () => {
    const site = 'C:\\Users\\arun\\Studio\\my-site';
    expect(resolveConfigPath(site, site + '\\wp-content/database/.ht.sqlite', path.win32)).toBe(
      'C:\\Users\\arun\\Studio\\my-site\\wp-content\\database\\.ht.sqlite',
    );
    expect(resolveConfigPath(site, 'C:/Users/arun/Studio/my-site/wp-content/database/.ht.0123abcd/.ht.sqlite', path.win32)).toBe(
      'C:\\Users\\arun\\Studio\\my-site\\wp-content\\database\\.ht.0123abcd\\.ht.sqlite',
    );
    expect(resolveConfigPath(site, 'wp-content/db/../database/x.sqlite', path.win32)).toBe(
      'C:\\Users\\arun\\Studio\\my-site\\wp-content\\database\\x.sqlite',
    );
  });

  it('normalizes POSIX paths too', () => {
    expect(resolveConfigPath('/srv/site', '/srv/site/wp-content//database/./.ht.sqlite', path.posix)).toBe('/srv/site/wp-content/database/.ht.sqlite');
    expect(resolveConfigPath('/srv/site', 'wp-content/database/.ht.sqlite', path.posix)).toBe('/srv/site/wp-content/database/.ht.sqlite');
  });

  it("normalizes a site folder from Studio's config", () => {
    const [site] = parseSites([{ id: 'a', path: path.join(os.tmpdir(), 'x', '..', 'site') + '/' }], 'config.json');
    expect(site?.path).toBe(path.normalize(path.join(os.tmpdir(), 'site') + '/'));
  });
});
