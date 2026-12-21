import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import yazl from 'yazl';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPackage, type BuiltPackage } from '../src/package/builder';
import { collectWpContent, DEPLOYIGNORE_REASON, isInside, USER_EXCLUDED_REASON } from '../src/package/files';
import { previewPackage } from '../src/package/preview';
import { validateManifest } from '../src/package/manifest';
import { verifyPackage } from '../src/package/verify';
import { listZip } from '../src/package/zip';
import { EventBus, type EngineEvent } from '../src/events';
import { makeStudioSite, readAll } from './helpers/site';

let site: string;
let out: string;
let built: BuiltPackage;
const events: EngineEvent[] = [];

beforeAll(async () => {
  site = await makeStudioSite();
  out = await mkdtemp(path.join(os.tmpdir(), 'shipcove-pkg-test-'));
  const bus = new EventBus();
  bus.on((e) => events.push(e));
  built = await buildPackage({
    site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3', name: 'Demo' },
    outFile: path.join(out, 'package.zip'),
    dbStrategy: 'converter',
    bus,
  });
}, 120_000);

afterAll(async () => {
  await built?.cleanup();
  await rm(site, { recursive: true, force: true });
  await rm(out, { recursive: true, force: true });
});

describe('collecting wp-content', () => {
  it('keeps site content and leaves out Studio internals, caches and risky files', async () => {
    const result = await collectWpContent({ sitePath: site });
    const files = result.files.map((f) => f.archivePath).sort();
    expect(files).toEqual([
      'wp-content/index.php',
      'wp-content/mu-plugins/my-mu.php',
      'wp-content/plugins/hello/hello.php',
      'wp-content/themes/mytheme/functions.php',
      'wp-content/themes/mytheme/style.css',
      'wp-content/uploads/2026/12/notes ünïcode.txt',
      'wp-content/uploads/2026/12/photo.jpg',
    ]);
    const skipped = result.skipped.map((s) => s.archivePath);
    for (const expected of [
      'wp-content/database/',
      'wp-content/db.php',
      'wp-content/debug.log',
      'wp-content/cache/',
      'wp-content/upgrade/',
      'wp-content/plugins/hello/.git/',
      'wp-content/plugins/hello/node_modules/',
      'wp-content/mu-plugins/99-studio-loader.php',
      'wp-content/mu-plugins/sqlite-database-integration/',
      'wp-content/uploads/evil.php',
      'wp-content/uploads/.htaccess',
    ]) {
      expect(skipped).toContain(expected);
    }
  });

  it('honours .deployignore and extra patterns', async () => {
    await writeFile(path.join(site, '.deployignore'), 'wp-content/uploads/2026/12/*.txt\n');
    try {
      const result = await collectWpContent({ sitePath: site, excludePatterns: ['functions.php'] });
      const files = result.files.map((f) => f.archivePath);
      expect(files).not.toContain('wp-content/uploads/2026/12/notes ünïcode.txt');
      expect(files).not.toContain('wp-content/themes/mytheme/functions.php');
      expect(files).toContain('wp-content/uploads/2026/12/photo.jpg');
    } finally {
      await rm(path.join(site, '.deployignore'));
    }
  });

  it("says whether .deployignore or the Don't publish list left a file out", async () => {
    await writeFile(path.join(site, '.deployignore'), 'wp-content/uploads/2026/12/*.txt\n');
    try {
      const result = await collectWpContent({ sitePath: site, excludePatterns: ['wp-content/themes/mytheme/', 'photo.jpg'] });
      const reasons = new Map(result.skipped.map((s) => [s.archivePath, s.reason]));
      expect(reasons.get('wp-content/uploads/2026/12/notes ünïcode.txt')).toBe(DEPLOYIGNORE_REASON);
      expect(reasons.get('wp-content/themes/mytheme/')).toBe(USER_EXCLUDED_REASON);
      expect(reasons.get('wp-content/uploads/2026/12/photo.jpg')).toBe(USER_EXCLUDED_REASON);
      expect(result.files.some((f) => f.archivePath.startsWith('wp-content/themes/mytheme/'))).toBe(false);
    } finally {
      await rm(path.join(site, '.deployignore'));
    }
  });

  it('leaves a whole wp-content folder out when the list names it', async () => {
    const result = await collectWpContent({ sitePath: site, excludePatterns: ['/wp-content/uploads/'] });
    expect(result.files.some((f) => f.archivePath.startsWith('wp-content/uploads/'))).toBe(false);
    expect(result.skipped).toContainEqual({ archivePath: 'wp-content/uploads/', reason: USER_EXCLUDED_REASON });
    expect(result.files.some((f) => f.archivePath.startsWith('wp-content/themes/'))).toBe(true);
  });

  it("can't bring back with ! what .deployignore leaves out", async () => {
    await writeFile(path.join(site, '.deployignore'), 'wp-content/uploads/2026/12/photo.jpg\n');
    try {
      const result = await collectWpContent({ sitePath: site, excludePatterns: ['!wp-content/uploads/2026/12/photo.jpg'] });
      expect(result.files.map((f) => f.archivePath)).not.toContain('wp-content/uploads/2026/12/photo.jpg');
    } finally {
      await rm(path.join(site, '.deployignore'));
    }
  });
});

describe('building a package from a Studio site', () => {
  it('produces the layout and manifest the receiver expects', async () => {
    const entries = await listZip(built.file);
    const names = entries.map((e) => e.name);
    expect(names.slice(-2)).toEqual(['checksums.sha256', 'manifest.json']);
    expect(names).toContain('database.sql');
    expect(names.every((n) => n === 'database.sql' || n === 'checksums.sha256' || n === 'manifest.json' || n.startsWith('wp-content/'))).toBe(true);
    const m = validateManifest(built.manifest);
    expect(m.sourceUrl).toBe('http://localhost:8881');
    expect(m.tablePrefix).toBe('wp_');
    expect(m.wpVersion).toBe('6.9');
    expect(m.files.count).toBe(7);
    expect(built.dbExport!.method).toBe('converter');
    expect(built.dbExport!.tables).toContain('wp_options');
  });

  it('writes a database.sql that only uses the accepted SQL subset', async () => {
    const data = await readAll(built.file, ['database.sql']);
    const sql = data.get('database.sql')!.toString('utf8');
    expect(sql).toMatch(/CREATE TABLE `wp_posts`/);
    expect(sql).not.toMatch(/^SET /m);
    // The NUL byte, emoji and quotes in the fixture post survive.
    expect(sql).toContain("Quotes \\' \\\" back\\\\slash");
    expect(sql).toContain('NUL[\\0]');
    expect(sql).toContain('🚀');
  });

  it('passes its own deep verification and reports progress events', async () => {
    const result = await verifyPackage(built.file, { deep: true });
    expect(result.entries).toBe(10);
    const phases = events.filter((e) => e.type === 'phase' && e.status === 'done').map((e) => (e as { phase: string }).phase);
    expect(phases).toEqual(['detect', 'export-db', 'collect-files', 'build-package', 'verify-package']);
  });

  it('detects a tampered file', async () => {
    const tampered = path.join(out, 'tampered.zip');
    const entries = await readAll(built.file);
    const zip = new yazl.ZipFile();
    for (const [name, data] of entries) {
      zip.addBuffer(name === 'wp-content/themes/mytheme/style.css' ? Buffer.from('/* changed */') : data, name);
    }
    zip.end();
    const chunks: Buffer[] = [];
    for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
    await writeFile(tampered, Buffer.concat(chunks));
    await expect(verifyPackage(tampered, { deep: true })).rejects.toMatchObject({ code: 'PACKAGE_INVALID' });
  });

  it('rejects unsafe paths', async () => {
    const bad = path.join(out, 'traversal.zip');
    const entries = await readAll(built.file);
    const zip = new yazl.ZipFile();
    for (const [name, data] of entries) zip.addBuffer(data, name);
    // yazl refuses "..", so write a same-length placeholder and patch the name bytes afterwards.
    zip.addBuffer(Buffer.from('x'), 'wp-content/QQ/wp-config.php');
    zip.end();
    const chunks: Buffer[] = [];
    for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const needle = Buffer.from('wp-content/QQ/');
    let at = bytes.indexOf(needle);
    expect(at).toBeGreaterThan(0);
    while (at >= 0) {
      bytes.write('..', at + 'wp-content/'.length, 'latin1');
      at = bytes.indexOf(needle, at + 1);
    }
    await writeFile(bad, bytes);
    await expect(verifyPackage(bad, { deep: true })).rejects.toMatchObject({ code: 'PACKAGE_INVALID' });
  });

  it('refuses a package over the size limit before uploading', async () => {
    await expect(
      buildPackage({
        site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' },
        dbStrategy: 'converter',
        limits: { maxUncompressedBytes: 1000 },
      }),
    ).rejects.toMatchObject({ code: 'PACKAGE_TOO_LARGE' });
  });

  it('never assumes MySQL: a site without the SQLite drop-in is refused', async () => {
    const copy = await makeStudioSite();
    try {
      await rm(path.join(copy, 'wp-content/db.php'));
      await writeFile(path.join(copy, 'wp-config.php'), `<?php\ndefine('DB_NAME','real');\ndefine('DB_USER','u');\ndefine('DB_PASSWORD','p');\ndefine('DB_HOST','localhost');\n$table_prefix='wp_';\n`);
      await expect(buildPackage({ site: { path: copy, localUrl: 'http://localhost:1', phpVersion: '8.3' }, dbStrategy: 'converter' })).rejects.toMatchObject({
        code: 'DB_UNSUPPORTED',
      });
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  });

  it('keeps the manifest byte-identical to what it reports', async () => {
    const data = await readAll(built.file, ['manifest.json']);
    expect(JSON.parse(data.get('manifest.json')!.toString('utf8'))).toEqual(built.manifest);
    const sum = (await readFile(built.file)).length;
    expect(sum).toBe(built.bytes);
  });
  it('stores very repetitive large files uncompressed so the server zip-bomb guard accepts them', async () => {
    const copy = await makeStudioSite();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-ratio-'));
    try {
      await writeFile(path.join(copy, 'wp-content/uploads/repetitive.txt'), 'Lorem ipsum '.repeat(300_000));
      const logs: string[] = [];
      const pkg = await buildPackage({
        site: { path: copy, localUrl: 'http://localhost:8881', phpVersion: '8.3' },
        outFile: path.join(dir, 'p.zip'),
        dbStrategy: 'converter',
        onEvent: (e) => { if (e.type === 'log') logs.push(e.message); },
      });
      const entry = (await listZip(pkg.file)).find((e) => e.name === 'wp-content/uploads/repetitive.txt')!;
      expect(entry.compressedSize).toBe(entry.uncompressedSize);
      expect(logs.some((m) => m.includes('without compression'))).toBe(true);
      // Smaller files still get compressed.
      const db = (await listZip(pkg.file)).find((e) => e.name === 'database.sql')!;
      expect(db.compressedSize).toBeLessThan(db.uncompressedSize);
      await verifyPackage(pkg.file, { deep: true });
      await pkg.cleanup();
    } finally {
      await rm(copy, { recursive: true, force: true });
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
  it.skipIf(process.platform === 'win32')('leaves out links that point outside the site folder, with a warning', async () => {
    const copy = await makeStudioSite();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'shipcove-outside-'));
    try {
      await writeFile(path.join(outside, 'private.txt'), 'not part of the site');
      await mkdir(path.join(outside, 'folder'));
      await writeFile(path.join(outside, 'folder', 'notes.txt'), 'also private');
      const uploads = path.join(copy, 'wp-content/uploads');
      await mkdir(uploads, { recursive: true });
      await symlink(path.join(outside, 'private.txt'), path.join(uploads, 'linked-file.txt'));
      await symlink(path.join(outside, 'folder'), path.join(uploads, 'linked-folder'));
      // A link that stays inside the site is still followed.
      await writeFile(path.join(copy, 'wp-content/themes/inside.txt'), 'inside');
      await symlink(path.join(copy, 'wp-content/themes/inside.txt'), path.join(uploads, 'inside-link.txt'));

      const result = await collectWpContent({ sitePath: copy });
      const names = result.files.map((f) => f.archivePath);
      expect(names).toContain('wp-content/uploads/inside-link.txt');
      expect(names.some((n) => n.includes('linked-file') || n.includes('linked-folder'))).toBe(false);
      expect(result.files.some((f) => f.sourcePath.startsWith(outside))).toBe(false);
      const warned = result.skipped.filter((x) => x.warn).map((x) => x.archivePath);
      expect(warned).toEqual(expect.arrayContaining(['wp-content/uploads/linked-file.txt', 'wp-content/uploads/linked-folder/']));

      const pkg = await buildPackage({ site: { path: copy, localUrl: 'http://localhost:8881', phpVersion: '8.3' }, dbStrategy: 'converter' });
      expect(pkg.warnings.some((w) => w.includes('linked-folder') && w.includes('outside the site folder'))).toBe(true);
      await pkg.cleanup();
    } finally {
      await rm(copy, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('counts a name that only starts with two dots, like ..notes, as inside the site', () => {
    const root = path.join(os.tmpdir(), 'site');
    expect(isInside(root, path.join(root, '..notes'))).toBe(true);
    expect(isInside(root, path.join(root, '...', 'file.txt'))).toBe(true);
    expect(isInside(root, root)).toBe(true);
    expect(isInside(root, path.dirname(root))).toBe(false);
    expect(isInside(root, path.join(path.dirname(root), 'other', 'file.txt'))).toBe(false);
    expect(isInside(root, path.join(path.dirname(root), 'site-copy'))).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('follows a link to a site folder whose name starts with two dots', async () => {
    const copy = await makeStudioSite();
    try {
      await mkdir(path.join(copy, '..shared'));
      await writeFile(path.join(copy, '..shared', 'notes.txt'), 'part of the site');
      const uploads = path.join(copy, 'wp-content/uploads');
      await mkdir(uploads, { recursive: true });
      await symlink(path.join(copy, '..shared'), path.join(uploads, 'shared'));
      const result = await collectWpContent({ sitePath: copy });
      expect(result.files.map((f) => f.archivePath)).toContain('wp-content/uploads/shared/notes.txt');
      expect(result.skipped.filter((x) => x.warn).map((x) => x.archivePath)).not.toContain('wp-content/uploads/shared/');
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  });

  it('leaves the PHP version out of the manifest when it is unknown', async () => {
    const pkg = await buildPackage({
      site: { path: site, localUrl: 'http://localhost:8881', phpVersion: undefined },
      dbStrategy: 'converter',
      studio: { configFile: path.join(out, 'no-such-config.json') },
    });
    try {
      expect(pkg.manifest).not.toHaveProperty('phpVersion');
      expect(pkg.manifest.wpVersion).toMatch(/^\d/);
      const data = await readAll(pkg.file, ['manifest.json']);
      expect(JSON.parse(data.get('manifest.json')!.toString('utf8'))).not.toHaveProperty('phpVersion');
    } finally {
      await pkg.cleanup();
    }
  });
  it('reads the PHP version from Studio when the caller did not give one', async () => {
    const config = path.join(out, 'studio-config.json');
    await writeFile(config, JSON.stringify({ version: 2, sites: [{ id: 'a', name: 'A', path: site, port: 8881, phpVersion: '8.2' }] }));
    const pkg = await buildPackage({
      site: { path: site, localUrl: 'http://localhost:8881', phpVersion: undefined },
      dbStrategy: 'converter',
      studio: { configFile: config },
    });
    try {
      expect(pkg.manifest.phpVersion).toBe('8.2');
    } finally {
      await pkg.cleanup();
    }
  });
});

describe('files-only and database-only packages', () => {
  it('a files-only package has no database.sql and no db in its manifest, and needs no database export', async () => {
    const seen: EngineEvent[] = [];
    const pkg = await buildPackage({
      site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' },
      outFile: path.join(out, 'files-only.zip'),
      // The Studio CLI would be needed for the database; a files-only package never asks for it.
      dbStrategy: 'studio-cli',
      cli: { override: path.join(out, 'no-such-studio-cli') },
      scope: 'files',
      onEvent: (e) => seen.push(e),
    });
    try {
      const names = (await listZip(pkg.file)).map((e) => e.name);
      expect(names).not.toContain('database.sql');
      expect(names.filter((n) => n.startsWith('wp-content/'))).toHaveLength(7);
      expect(pkg.manifest).not.toHaveProperty('db');
      expect(pkg.dbExport).toBeUndefined();
      const verified = await verifyPackage(pkg.file, { deep: true });
      expect(verified.entries).toBe(9);
      expect(seen.some((e) => e.type === 'phase' && e.phase === 'export-db')).toBe(false);
    } finally {
      await rm(pkg.file, { force: true });
    }
  });

  it('a database-only package has database.sql and no wp-content files', async () => {
    const pkg = await buildPackage({
      site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' },
      outFile: path.join(out, 'db-only.zip'),
      dbStrategy: 'converter',
      scope: 'database',
    });
    try {
      const names = (await listZip(pkg.file)).map((e) => e.name);
      expect(names.sort()).toEqual(['checksums.sha256', 'database.sql', 'manifest.json']);
      expect(pkg.manifest.files.count).toBe(0);
      expect(pkg.manifest.db?.bytes).toBeGreaterThan(0);
      expect(pkg.skipped).toEqual([]);
      await verifyPackage(pkg.file, { deep: true });
    } finally {
      await rm(pkg.file, { force: true });
    }
  });

  it('refuses a files-only package with no files in it', async () => {
    await expect(
      buildPackage({
        site: { path: site, localUrl: 'http://localhost:8881', phpVersion: '8.3' },
        outFile: path.join(out, 'empty.zip'),
        scope: 'files',
        excludePatterns: ['/wp-content/*'],
      }),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('verify refuses a package whose database.sql and manifest disagree', async () => {
    const zip = new yazl.ZipFile();
    const sums = '';
    const manifest = { ...built.manifest };
    delete (manifest as { db?: unknown }).db;
    zip.addBuffer(Buffer.from('SELECT 1;'), 'database.sql');
    zip.addBuffer(Buffer.from(`${sums}`), 'checksums.sha256');
    zip.addBuffer(Buffer.from(JSON.stringify(manifest)), 'manifest.json');
    zip.end();
    const file = path.join(out, 'stray-db.zip');
    const { createWriteStream } = await import('node:fs');
    await new Promise<void>((resolve, reject) => zip.outputStream.pipe(createWriteStream(file)).on('close', resolve).on('error', reject));
    await expect(verifyPackage(file)).rejects.toMatchObject({ code: 'PACKAGE_INVALID', message: expect.stringContaining('describes no database') });
  });
});

describe('previewing a publish', () => {
  it('lists the same files a package would hold, with sizes, what is left out and the database tables', async () => {
    const preview = await previewPackage({ sitePath: site });
    const collected = await collectWpContent({ sitePath: site });
    expect(preview.files.count).toBe(collected.files.length);
    expect(preview.files.bytes).toBe(collected.totalBytes);
    expect(preview.skipped).toEqual(collected.skipped);
    // Folders add up to the total, largest first.
    expect(preview.files.byFolder.reduce((n, f) => n + f.bytes, 0)).toBe(preview.files.bytes);
    expect(preview.files.byFolder[0]).toMatchObject({ folder: 'uploads', count: 2 });
    expect(preview.files.byFolder.map((f) => f.folder).sort()).toEqual(['(wp-content)', 'mu-plugins', 'plugins', 'themes', 'uploads']);
    expect(preview.files.largest[0]).toEqual({ path: 'wp-content/uploads/2026/12/photo.jpg', bytes: 4096 });
    // The fixture database is a real Studio site with the standard WordPress tables.
    expect(preview.tablePrefix).toBe('wp_');
    expect(preview.database.tables).toContain('wp_options');
    expect(preview.database.tables).toContain('wp_posts');
    expect(preview.database.tables.every((t) => t.startsWith('wp_'))).toBe(true);
    // The same tables the real build exported.
    expect([...preview.database.tables].sort()).toEqual([...built.dbExport!.tables].sort());
    expect(preview.database.sqliteBytes).toBeGreaterThan(0);
  });

  it('honours .deployignore like the build does', async () => {
    await writeFile(path.join(site, '.deployignore'), 'wp-content/uploads/2026/12/*.jpg\n');
    try {
      const preview = await previewPackage({ sitePath: site });
      expect(preview.files.largest.map((f) => f.path)).not.toContain('wp-content/uploads/2026/12/photo.jpg');
      expect(preview.skipped.some((s) => s.archivePath === 'wp-content/uploads/2026/12/photo.jpg')).toBe(true);
    } finally {
      await rm(path.join(site, '.deployignore'));
    }
  });

  it('refuses a folder that is not a Studio site', async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), 'shipcove-not-a-site-'));
    try {
      await expect(previewPackage({ sitePath: empty })).rejects.toMatchObject({ code: 'SITE_INVALID' });
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
