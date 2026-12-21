import { existsSync } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import ignore, { type Ignore } from 'ignore';
import { throwIfAborted } from '../errors';

/**
 * Chooses which files under wp-content/ go into a deployment package.
 *
 * The rules combine:
 *  - what WordPress Studio's own export leaves out
 *    (apps/cli/lib/import-export/export/exporters/default-exporter.ts and
 *    packages/common/lib/sync/constants.ts in github.com/Automattic/studio):
 *    the SQLite drop-in and database folder, Studio's mu-plugins, caches,
 *    logs, .git and node_modules folders;
 *  - what the receiver would skip anyway (docs/PROTOCOL.md §4.3), so the
 *    package stays small: unknown top-level wp-content entries, the receiver
 *    plugin itself, and executable files in media folders;
 *  - the site's own `.deployignore` file (gitignore syntax, the same file
 *    Studio honours), plus patterns the user adds in Shipcove.
 *
 * Symlinks that stay inside the site folder are followed and the target's
 * content is packaged, because the receiver rejects symlinks in a package.
 * A link that points outside the site folder is skipped with a warning, so
 * unrelated files on the computer are never uploaded by accident.
 */

export const DEPLOYED_DIRS = ['themes', 'plugins', 'mu-plugins', 'uploads', 'languages', 'fonts'] as const;
const MEDIA_DIRS = new Set(['uploads', 'languages', 'fonts']);
const EXECUTABLE = /\.(php\d?|phtml|phar|pht|phps|shtml|cgi|pl|py|sh|asp|aspx|jsp)$/i;
const SERVER_CONFIG = new Set(['.htaccess', '.user.ini', 'web.config']);
const ALWAYS_SKIP_DIRS = new Set(['.git', 'node_modules', '.svn', '.hg']);
const ALWAYS_SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', 'debug.log', 'studio-error.log']);

export const STUDIO_MU_PLUGINS: ReadonlySet<string> = new Set([
  '99-studio-loader.php',
  // Written straight into mu-plugins/ by older Studio versions.
  '0-allowed-redirect-hosts.php',
  '0-auto-login.php',
  '0-check-theme-availability.php',
  '0-clear-stat-cache-before-upgrade.php',
  '0-deactivate-jetpack-modules.php',
  '0-disable-auto-updates.php',
  '0-enable-auto-updates.php',
  '0-http-request-timeout.php',
  '0-https-for-reverse-proxy.php',
  '0-permalinks.php',
  '0-redirect-to-siteurl-constant.php',
  '0-sqlite-command.php',
  '0-studio-admin-api.php',
  '0-studio-cli-commands.php',
  '0-suppress-dns-get-record-warnings.php',
  '0-thumbnails.php',
  '0-tmp-fix-hide-plugins-spinner.php',
  '0-tmp-fix-qm-plugin-sapi.php',
  '0-wp-admin-trailing-slash.php',
  '0-32bit-integer-warnings.php',
  '0-dns-functions.php',
  '0-sqlite.php',
  '0-wp-config-constants-polyfill.php',
]);

export interface CollectedFile {
  /** Path inside the package, always with forward slashes, e.g. `wp-content/themes/x/style.css`. */
  archivePath: string;
  /** Real file on disk (symlinks resolved). */
  sourcePath: string;
  size: number;
  mtime: Date;
}

export interface SkippedEntry {
  archivePath: string;
  reason: string;
  /** Worth telling the person about (shown as a warning, not just a debug line). */
  warn?: boolean;
}

export const OUTSIDE_LINK_REASON =
  'it is a link to a folder or file outside the site folder, so it was left out; copy it into the site if it should be published';

/** Reasons the builder leaves out of its summary of skipped files (they are expected and numerous). */
export const DEVELOPMENT_FOLDER_REASON = 'development folder';
export const LOG_FILE_REASON = 'log or system file';
const RECEIVER_KEPT_REASON = 'the production copy of Shipcove is always kept';
const STUDIO_HELPER_REASON = 'WordPress Studio helper, not part of the site';
export const DEPLOYIGNORE_REASON = 'excluded by the site\'s .deployignore file';
export const USER_EXCLUDED_REASON = 'on this site\'s "Don\'t publish" list in Shipcove';

export interface CollectOptions {
  sitePath: string;
  /** Which of the deployable wp-content folders to include. Default: all that exist. */
  include?: readonly (typeof DEPLOYED_DIRS)[number][];
  /** Extra gitignore-style patterns, relative to the site root (e.g. `wp-content/uploads/backups/`). */
  excludePatterns?: string[];
  /** Read `<site>/.deployignore`. Default true. */
  useDeployIgnore?: boolean;
  signal?: AbortSignal;
  onProgress?: (filesFound: number) => void;
}

export interface CollectResult {
  files: CollectedFile[];
  skipped: SkippedEntry[];
  totalBytes: number;
}

export async function collectWpContent(options: CollectOptions): Promise<CollectResult> {
  const wpContent = path.join(options.sitePath, 'wp-content');
  const files: CollectedFile[] = [];
  const skipped: SkippedEntry[] = [];
  const siteRoot = await realpath(options.sitePath).catch(() => path.resolve(options.sitePath));
  const insideSite = (real: string) => isInside(siteRoot, real);
  const filter = await buildIgnore(options);
  const included = new Set(options.include ?? DEPLOYED_DIRS);
  const seenNames = new Map<string, string>();
  let totalBytes = 0;

  const addFile = async (sourcePath: string, archivePath: string) => {
    const info = await stat(sourcePath);
    if (!info.isFile()) {
      skipped.push({ archivePath, reason: 'not a regular file' });
      return;
    }
    // Two names that differ only by case would collide on a case-insensitive server disk.
    const lower = archivePath.toLowerCase();
    const clash = seenNames.get(lower);
    if (clash !== undefined) {
      skipped.push({ archivePath, reason: `same name as ${clash} apart from letter case` });
      return;
    }
    seenNames.set(lower, archivePath);
    files.push({ archivePath, sourcePath, size: info.size, mtime: info.mtime });
    totalBytes += info.size;
    if (files.length % 500 === 0) options.onProgress?.(files.length);
  };

  let entries: string[] = [];
  try {
    entries = (await readdir(wpContent)).sort();
  } catch {
    return { files, skipped: [{ archivePath: 'wp-content/', reason: 'wp-content folder not found' }], totalBytes };
  }

  for (const name of entries) {
    throwIfAborted(options.signal);
    const full = path.join(wpContent, name);
    const archivePath = `wp-content/${name}`;
    if (name === 'index.php') {
      const ignored = filter.reason(archivePath);
      if (ignored) {
        skipped.push({ archivePath, reason: ignored });
        continue;
      }
      const real = await realpath(full).catch(() => undefined);
      if (real && !insideSite(real)) skipped.push({ archivePath, reason: OUTSIDE_LINK_REASON, warn: true });
      else await addFile(full, archivePath);
      continue;
    }
    if (!(DEPLOYED_DIRS as readonly string[]).includes(name)) {
      const isDir = await stat(full).then((st) => st.isDirectory(), () => false);
      skipped.push({ archivePath: isDir ? `${archivePath}/` : archivePath, reason: reasonForTopLevel(name) });
      continue;
    }
    if (!included.has(name as (typeof DEPLOYED_DIRS)[number])) {
      skipped.push({ archivePath: `${archivePath}/`, reason: 'not selected for this deployment' });
      continue;
    }
    const info = await stat(full).catch(() => undefined);
    if (!info?.isDirectory()) {
      skipped.push({ archivePath, reason: 'expected a folder' });
      continue;
    }
    // A whole folder on the list is left out of the package, so the receiver
    // leaves the live site's copy of it as it is (PROTOCOL.md §4.3).
    const ignoredTop = filter.reason(`${archivePath}/`);
    if (ignoredTop) {
      skipped.push({ archivePath: `${archivePath}/`, reason: ignoredTop });
      continue;
    }
    const topReal = await realpath(full);
    if (!insideSite(topReal)) {
      skipped.push({ archivePath: `${archivePath}/`, reason: OUTSIDE_LINK_REASON, warn: true });
      continue;
    }
    await walk(full, archivePath, name, new Set([topReal]));
  }

  return { files, skipped, totalBytes };

  async function walk(dir: string, archiveDir: string, top: string, ancestors: Set<string>): Promise<void> {
    throwIfAborted(options.signal);
    const names = (await readdir(dir)).sort();
    for (const name of names) {
      const full = path.join(dir, name);
      const archivePath = `${archiveDir}/${name}`;
      if (name.includes('\\')) {
        skipped.push({ archivePath, reason: 'file name contains a backslash' });
        continue;
      }
      const link = await lstat(full);
      let info = link;
      let resolved = full;
      if (link.isSymbolicLink()) {
        try {
          resolved = await realpath(full);
          info = await stat(resolved);
        } catch {
          skipped.push({ archivePath, reason: 'broken symbolic link' });
          continue;
        }
        if (!insideSite(resolved)) {
          skipped.push({ archivePath: info.isDirectory() ? `${archivePath}/` : archivePath, reason: OUTSIDE_LINK_REASON, warn: true });
          continue;
        }
      }
      if (info.isDirectory()) {
        if (ALWAYS_SKIP_DIRS.has(name)) {
          skipped.push({ archivePath: `${archivePath}/`, reason: DEVELOPMENT_FOLDER_REASON });
          continue;
        }
        if (isRuleSkippedDir(top, archiveDir, name)) {
          skipped.push({ archivePath: `${archivePath}/`, reason: ruleSkipReason(top, name) });
          continue;
        }
        const ignoredDir = filter.reason(`${archivePath}/`);
        if (ignoredDir) {
          skipped.push({ archivePath: `${archivePath}/`, reason: ignoredDir });
          continue;
        }
        const real = await realpath(full);
        if (ancestors.has(real)) {
          skipped.push({ archivePath: `${archivePath}/`, reason: 'symbolic link loop' });
          continue;
        }
        await walk(full, archivePath, top, new Set([...ancestors, real]));
        continue;
      }
      if (!info.isFile()) {
        skipped.push({ archivePath, reason: 'not a regular file' });
        continue;
      }
      if (ALWAYS_SKIP_FILES.has(name)) {
        skipped.push({ archivePath, reason: LOG_FILE_REASON });
        continue;
      }
      if (top === 'mu-plugins' && archiveDir === 'wp-content/mu-plugins') {
        if (STUDIO_MU_PLUGINS.has(name)) {
          skipped.push({ archivePath, reason: STUDIO_HELPER_REASON });
          continue;
        }
        // wpship-*.php: the guard of WPShip Receiver, the receiver's old name.
        if (/^(shipcove|wpship)-.*\.php$/i.test(name)) {
          skipped.push({ archivePath, reason: RECEIVER_KEPT_REASON });
          continue;
        }
      }
      if (MEDIA_DIRS.has(top) && (EXECUTABLE.test(name) || SERVER_CONFIG.has(name.toLowerCase()))) {
        skipped.push({ archivePath, reason: `code or server settings are not deployed into ${top}/` });
        continue;
      }
      const ignored = filter.reason(archivePath);
      if (ignored) {
        skipped.push({ archivePath, reason: ignored });
        continue;
      }
      await addFile(resolved, archivePath);
    }
  }
}

/** Whether `real` is `root` or inside it (letter case ignored on Windows and macOS). */
export function isInside(root: string, real: string): boolean {
  const fold = process.platform === 'win32' || process.platform === 'darwin';
  const a = fold ? root.toLowerCase() : root;
  const b = fold ? real.toLowerCase() : real;
  const rel = path.relative(a, b);
  // Outside means the first segment is exactly "..". A name like "..notes" is inside.
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** The receiver plugin's folder, and its folder under the old name (WPShip Receiver). Never packaged. */
const RECEIVER_DIRS = new Set(['shipcove-receiver', 'wpship-receiver']);

function isRuleSkippedDir(top: string, archiveDir: string, name: string): boolean {
  if (top === 'plugins' && archiveDir === 'wp-content/plugins' && RECEIVER_DIRS.has(name)) return true;
  if (top === 'mu-plugins' && archiveDir === 'wp-content/mu-plugins' && name === 'sqlite-database-integration') return true;
  return false;
}

function ruleSkipReason(top: string, name: string): string {
  if (name === 'shipcove-receiver') return RECEIVER_KEPT_REASON;
  if (name === 'wpship-receiver') return 'WPShip Receiver, the old name of the Shipcove receiver, is not deployed';
  if (top === 'mu-plugins') return STUDIO_HELPER_REASON;
  return 'excluded';
}

function reasonForTopLevel(name: string): string {
  switch (name) {
    case 'db.php':
      return 'SQLite drop-in (production uses MySQL)';
    case 'database':
      return 'local SQLite database (exported separately as database.sql)';
    case 'object-cache.php':
    case 'advanced-cache.php':
    case 'cache':
      return 'cache, rebuilt on the server';
    case 'upgrade':
    case 'upgrade-temp-backup':
      return 'temporary WordPress update files';
    default:
      return 'not one of the folders the receiver deploys';
  }
}

/**
 * The site's `.deployignore` and the patterns the user added in Shipcove, kept
 * apart so a left-out file says which of the two left it out. A pattern in
 * one list can't bring back (`!`) a file the other leaves out.
 */
interface IgnoreRules {
  reason(archivePath: string): string | undefined;
}

async function buildIgnore(options: CollectOptions): Promise<IgnoreRules> {
  let deployIgnore: Ignore | undefined;
  if (options.useDeployIgnore !== false) {
    const file = path.join(options.sitePath, '.deployignore');
    if (existsSync(file)) deployIgnore = ignore().add(await readFile(file, 'utf8'));
  }
  const user = options.excludePatterns?.length ? ignore().add(options.excludePatterns) : undefined;
  return {
    reason(archivePath) {
      if (deployIgnore?.ignores(archivePath)) return DEPLOYIGNORE_REASON;
      if (user?.ignores(archivePath)) return USER_EXCLUDED_REASON;
      return undefined;
    },
  };
}
