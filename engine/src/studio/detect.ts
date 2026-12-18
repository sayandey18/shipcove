import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ShipcoveError } from '../errors';
import { evaluatePathExpression, parseWpConfig, pathDefineExpressions, stripPhpComments, type PathConstant } from './wp-config';

/**
 * Finding WordPress Studio's local sites.
 *
 * Studio (github.com/Automattic/studio) keeps one config file for the Desktop
 * app and its CLI: `~/.studio/config.json` (`%USERPROFILE%\.studio\config.json`
 * on Windows). Its `sites` array lists every local site with its folder,
 * port, PHP version and URL settings (packages/common/lib/config/schema.ts).
 *
 * Older builds kept the list elsewhere, and Studio imports those on its next
 * start (packages/common/lib/config/legacy-import.ts):
 *  - `~/.studio/cli.json` (`sites`), from the split-config builds, and
 *  - `%APPDATA%\Studio\appdata-v1.json` (`sites`), from builds before 1.7.7.
 * We read them only when config.json is missing, the same order Studio uses.
 * A file whose content is `{ "version": 2, "movedTo": "config.json" }` is a
 * stub Studio left behind and is skipped.
 */

export type StudioConfigSource = 'config.json' | 'cli.json' | 'appdata-v1.json' | 'override';

export interface StudioSite {
  id: string;
  name: string;
  /** Absolute path to the site's WordPress folder. */
  path: string;
  port: number | undefined;
  phpVersion: string | undefined;
  /** The URL Studio serves the site at, worked out the same way Studio does. */
  localUrl: string | undefined;
  customDomain: string | undefined;
  /** Where we found this site. */
  source: StudioConfigSource;
}

export interface SiteInspection {
  exists: boolean;
  isWordPress: boolean;
  /**
   * 'sqlite' when the SQLite Database Integration drop-in is present (Studio's
   * normal setup), 'mysql' when wp-config.php has real MySQL settings and no
   * drop-in, 'unknown' otherwise. We never assume MySQL.
   */
  database: 'sqlite' | 'mysql' | 'unknown';
  sqliteFile: string | undefined;
  tablePrefix: string | undefined;
  wpVersion: string | undefined;
  problems: string[];
}

export interface DetectOptions {
  /** Folder holding config.json. Defaults to `$DEV_CONFIG_DIR` (as Studio does) or `~/.studio`. */
  studioConfigDir?: string;
  /** Explicit config file to read instead of searching. */
  configFile?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

export interface DetectResult {
  sites: StudioSite[];
  /** Files that were looked at, in order, and whether each was used. */
  searched: { file: string; found: boolean; used: boolean; note?: string }[];
}

export function studioConfigDir(options: DetectOptions = {}): string {
  const env = options.env ?? process.env;
  if (options.studioConfigDir) return options.studioConfigDir;
  if (env.DEV_CONFIG_DIR) return env.DEV_CONFIG_DIR;
  return path.join(options.homeDir ?? os.homedir(), '.studio');
}

function legacyAppDataDir(options: DetectOptions): string | undefined {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? os.homedir();
  if (platform === 'win32') return env.APPDATA ? path.join(env.APPDATA, 'Studio') : undefined;
  if (platform === 'linux') return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Studio');
  return path.join(home, 'Library', 'Application Support', 'Studio');
}

export async function detectStudioSites(options: DetectOptions = {}): Promise<DetectResult> {
  const searched: DetectResult['searched'] = [];

  const candidates: { file: string; source: StudioConfigSource }[] = [];
  if (options.configFile) {
    candidates.push({ file: options.configFile, source: 'override' });
  } else {
    const dir = studioConfigDir(options);
    candidates.push({ file: path.join(dir, 'config.json'), source: 'config.json' });
    candidates.push({ file: path.join(dir, 'cli.json'), source: 'cli.json' });
    const legacy = legacyAppDataDir(options);
    if (legacy) candidates.push({ file: path.join(legacy, 'appdata-v1.json'), source: 'appdata-v1.json' });
  }

  for (const candidate of candidates) {
    if (!existsSync(candidate.file)) {
      searched.push({ file: candidate.file, found: false, used: false });
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(candidate.file, 'utf8'));
    } catch (error) {
      searched.push({ file: candidate.file, found: true, used: false, note: `not valid JSON: ${(error as Error).message}` });
      continue;
    }
    if (!isRecord(raw)) {
      searched.push({ file: candidate.file, found: true, used: false, note: 'not a JSON object' });
      continue;
    }
    if (raw.movedTo !== undefined) {
      searched.push({ file: candidate.file, found: true, used: false, note: `stub, moved to ${String(raw.movedTo)}` });
      continue;
    }
    if (typeof raw.version === 'number' && candidate.source === 'config.json' && raw.version > 2) {
      // Newer Studio builds may reshape things; the site list has kept its shape so far,
      // so read it, but say so in case something looks off.
      searched.push({ file: candidate.file, found: true, used: true, note: `config version ${raw.version} is newer than the tested version 2` });
    } else {
      searched.push({ file: candidate.file, found: true, used: true });
    }
    const sites = parseSites(raw.sites, candidate.source);
    return { sites, searched };
  }

  return { sites: [], searched };
}

export function parseSites(value: unknown, source: StudioConfigSource): StudioSite[] {
  if (!Array.isArray(value)) return [];
  const sites: StudioSite[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const id = asString(entry.id);
    const sitePath = asString(entry.path);
    if (!id || !sitePath) continue;
    const port = typeof entry.port === 'number' ? entry.port : undefined;
    const customDomain = asString(entry.customDomain);
    sites.push({
      id,
      name: asString(entry.name) ?? path.basename(sitePath),
      // Studio writes native paths, but normalize in case a hand-edited config uses '/' on Windows.
      path: path.normalize(sitePath),
      port,
      phpVersion: asString(entry.phpVersion),
      customDomain,
      localUrl: studioSiteUrl({
        url: asString(entry.url),
        customDomain,
        enableHttps: entry.enableHttps === true,
        port,
      }),
      source,
    });
    // Note: entries also carry adminPassword. We deliberately never copy it.
  }
  return sites;
}

/** Same rules as Studio's getSiteUrl() in apps/cli/lib/cli-config/sites.ts. */
export function studioSiteUrl(site: {
  url?: string | undefined;
  customDomain?: string | undefined;
  enableHttps?: boolean;
  port?: number | undefined;
}): string | undefined {
  if (site.url) return site.url;
  if (site.customDomain) return `${site.enableHttps ? 'https' : 'http'}://${site.customDomain}`;
  if (site.port !== undefined) return `http://localhost:${site.port}`;
  return undefined;
}

/** Looks at a site folder and works out what kind of database it uses. */
export async function inspectSite(sitePath: string): Promise<SiteInspection> {
  const problems: string[] = [];
  const result: SiteInspection = {
    exists: existsSync(sitePath),
    isWordPress: false,
    database: 'unknown',
    sqliteFile: undefined,
    tablePrefix: undefined,
    wpVersion: undefined,
    problems,
  };
  if (!result.exists) {
    problems.push(`The site folder ${sitePath} does not exist.`);
    return result;
  }
  const wpContent = path.join(sitePath, 'wp-content');
  const hasCore = existsSync(path.join(sitePath, 'wp-load.php')) && existsSync(path.join(sitePath, 'wp-includes'));
  result.isWordPress = hasCore && existsSync(wpContent);
  if (!result.isWordPress) problems.push('The folder does not look like a WordPress install (wp-load.php, wp-includes or wp-content missing).');

  result.wpVersion = await readWpVersion(sitePath);

  const wpConfigPath = path.join(sitePath, 'wp-config.php');
  let defines: Record<string, string> = {};
  if (existsSync(wpConfigPath)) {
    const info = parseWpConfig(await readFile(wpConfigPath, 'utf8'));
    result.tablePrefix = info.tablePrefix;
    defines = info.defines;
    if (!info.tablePrefix) problems.push('Could not read $table_prefix from wp-config.php.');
  } else {
    problems.push('wp-config.php is missing.');
  }

  const dropIn = path.join(wpContent, 'db.php');
  const dropInSource = existsSync(dropIn) ? await readFile(dropIn, 'utf8') : '';
  if (dropInSource.toLowerCase().includes('sqlite')) {
    result.database = 'sqlite';
    const configSource = existsSync(wpConfigPath) ? await readFile(wpConfigPath, 'utf8') : '';
    result.sqliteFile = await resolveSqlitePath(sitePath, configSource, dropInSource);
    if (!result.sqliteFile) {
      problems.push('Could not find the SQLite database file of this site.');
    } else if (!existsSync(result.sqliteFile)) {
      problems.push(`The SQLite database file ${result.sqliteFile} was not found.`);
    }
  } else if (defines.DB_NAME && defines.DB_USER && defines.DB_USER !== 'username_here') {
    result.database = 'mysql';
  }
  return result;
}

/**
 * A path taken from a PHP or config string, made absolute against the site
 * folder and normalized. PHP code writes '/' even on Windows, so without this
 * a Windows path comes out as C:\\site\\wp-content/database/.ht.sqlite, which
 * does not compare equal to the same path written with '\\'.
 */
export function resolveConfigPath(sitePath: string, p: string, api: path.PlatformPath = path): string {
  if (api.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)) return api.normalize(p);
  return api.resolve(sitePath, p);
}

/**
 * Finds the SQLite file the way SQLite Database Integration does (2.x and
 * 3.x): DB_PATH, then FQDB, then FQDBDIR/DB_DIR + DB_FILE, then the secret
 * path recorded in database/db-path.php (3.x), then the legacy
 * database/.ht.sqlite. wp-config.php is read before the db.php drop-in, and
 * the first definition of a constant wins, as in PHP.
 */
export async function resolveSqlitePath(sitePath: string, wpConfigSource: string, dropInSource: string): Promise<string | undefined> {
  const absPath = sitePath.endsWith(path.sep) ? sitePath : sitePath + path.sep;
  const fromConfig = pathDefineExpressions(wpConfigSource);
  const fromDropIn = pathDefineExpressions(dropInSource);
  let contentDir = path.join(sitePath, 'wp-content');
  if (fromConfig.WP_CONTENT_DIR) {
    contentDir = evaluatePathExpression(fromConfig.WP_CONTENT_DIR, { dir: sitePath, ABSPATH: absPath }) ?? contentDir;
  }
  const value = (name: PathConstant): string | undefined => {
    if (fromConfig[name] !== undefined) {
      return evaluatePathExpression(fromConfig[name] as string, { dir: sitePath, ABSPATH: absPath, WP_CONTENT_DIR: contentDir });
    }
    // The drop-in only defines DB_PATH when none of the path constants is set already.
    const configHasAny = (['DB_PATH', 'FQDB', 'FQDBDIR', 'DB_DIR', 'DB_FILE'] as const).some((n) => fromConfig[n] !== undefined);
    if (fromDropIn[name] !== undefined && !configHasAny) {
      return evaluatePathExpression(fromDropIn[name] as string, { dir: contentDir, ABSPATH: absPath, WP_CONTENT_DIR: contentDir });
    }
    return undefined;
  };
  const resolve = (p: string) => resolveConfigPath(sitePath, p);

  const dbPath = value('DB_PATH') ?? value('FQDB');
  if (dbPath) return resolve(dbPath);
  const dir = value('FQDBDIR') ?? value('DB_DIR') ?? path.join(contentDir, 'database');
  const file = value('DB_FILE');
  if (file) return path.join(resolve(dir), file);

  const root = resolve(dir);
  // 3.x: the secret path is recorded as `return __DIR__ . '/.ht.<random>/.ht.sqlite';`
  const recorded = path.join(root, 'db-path.php');
  if (existsSync(recorded)) {
    const source = stripPhpComments(await readFile(recorded, 'utf8'));
    const expr = /return\s+([^;]+);/.exec(source)?.[1];
    const found = expr ? evaluatePathExpression(expr, { dir: root }) : undefined;
    if (found) return resolve(found);
  }
  for (const legacy of ['.ht.sqlite', '.ht.sqlite.php']) {
    if (existsSync(path.join(root, legacy))) return path.join(root, legacy);
  }
  // A randomized folder without its db-path.php: accept it only if there is exactly one.
  try {
    const candidates = (await readdir(root)).filter((n) => n.startsWith('.ht.') && existsSync(path.join(root, n, '.ht.sqlite')));
    if (candidates.length === 1) return path.join(root, candidates[0] as string, '.ht.sqlite');
  } catch {
    // no database folder
  }
  return path.join(root, '.ht.sqlite');
}

async function readWpVersion(sitePath: string): Promise<string | undefined> {
  const file = path.join(sitePath, 'wp-includes', 'version.php');
  try {
    const source = await readFile(file, 'utf8');
    return /\$wp_version\s*=\s*'([^']+)'/.exec(source)?.[1];
  } catch {
    return undefined;
  }
}

/**
 * The PHP version Studio records for the site in this folder, if Studio knows
 * the folder. Never throws: a missing or unreadable Studio config just means unknown.
 */
export async function studioPhpVersionFor(sitePath: string, options: DetectOptions = {}): Promise<string | undefined> {
  try {
    const { sites } = await detectStudioSites(options);
    return sites.find((site) => samePath(site.path, path.resolve(sitePath)))?.phpVersion;
  } catch {
    return undefined;
  }
}

export async function findSite(
  idOrPath: string,
  options: DetectOptions = {},
): Promise<StudioSite> {
  const { sites } = await detectStudioSites(options);
  const resolved = path.resolve(idOrPath);
  const match = sites.find(
    (site) =>
      site.id === idOrPath ||
      samePath(site.path, resolved) ||
      site.name.toLowerCase() === idOrPath.toLowerCase(),
  );
  if (match) return match;
  try {
    if ((await stat(resolved)).isDirectory()) {
      throw new ShipcoveError(
        'SITE_NOT_FOUND',
        `${resolved} is not one of WordPress Studio's sites. Add it to Studio first, so Studio's own export can read it.`,
      );
    }
  } catch (error) {
    if (error instanceof ShipcoveError) throw error;
  }
  throw new ShipcoveError('SITE_NOT_FOUND', `No WordPress Studio site matches "${idOrPath}".`);
}

function samePath(a: string, b: string): boolean {
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

function resolveFrom(base: string, p: string): string {
  return path.isAbsolute(p) ? p : path.join(base, p);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
