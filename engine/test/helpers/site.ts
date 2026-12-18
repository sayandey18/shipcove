import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Lays out a WordPress-on-SQLite site the way WordPress Studio does, using a
 * real database file that Studio created (test/fixtures/studio-site.ht.sqlite,
 * SQLite Database Integration 3.2.0, table prefix wp_).
 */
export async function makeStudioSite(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'shipcove-site-'));
  const put = async (rel: string, content: string | Buffer) => {
    const file = path.join(root, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  await put(
    'wp-config.php',
    `<?php\n// define('DB_NAME', 'commented_out');\ndefine( 'DB_NAME', 'database_name_here' );\ndefine( 'DB_USER', 'username_here' );\n$table_prefix = 'wp_';\nrequire_once ABSPATH . 'wp-settings.php';\n`,
  );
  await put('wp-includes/version.php', `<?php\n$wp_version = '6.9';\n`);
  await put('wp-load.php', '<?php\n');
  await put('wp-content/index.php', '<?php\n// Silence is golden.\n');
  await put('wp-content/db.php', `<?php\n// sqlite-database-integration drop-in\ndefine( 'SQLITE_DB_DROPIN_VERSION', '1.8.0' );\n`);
  await mkdir(path.join(root, 'wp-content/database'), { recursive: true });
  await copyFile(path.join(__dirname, '../fixtures/studio-site.ht.sqlite'), path.join(root, 'wp-content/database/.ht.sqlite'));
  await put('wp-content/database/.htaccess', 'Deny from all\n');
  await put('wp-content/themes/mytheme/style.css', '/* Theme Name: My Theme */\n');
  await put('wp-content/themes/mytheme/functions.php', '<?php\n');
  await put('wp-content/plugins/hello/hello.php', '<?php\n/* Plugin Name: Hello */\n');
  await put('wp-content/plugins/hello/node_modules/x/index.js', 'x');
  await put('wp-content/plugins/hello/.git/HEAD', 'ref: refs/heads/main\n');
  await put('wp-content/uploads/2026/12/photo.jpg', Buffer.alloc(4096, 7));
  await put('wp-content/uploads/2026/12/notes ünïcode.txt', 'hello\n');
  await put('wp-content/uploads/evil.php', '<?php echo 1;');
  await put('wp-content/uploads/.htaccess', 'Options -Indexes\n');
  await put('wp-content/mu-plugins/99-studio-loader.php', '<?php\n');
  await put('wp-content/mu-plugins/sqlite-database-integration/load.php', '<?php\n');
  await put('wp-content/mu-plugins/my-mu.php', '<?php\n');
  await put('wp-content/debug.log', 'log\n');
  await put('wp-content/cache/page.html', 'cached');
  await put('wp-content/upgrade/tmp.txt', 'x');
  return root;
}

import { readZipEntries } from '../../src/package/zip';

/** Reads whole zip entries into memory (fine for the small test packages). */
export async function readAll(file: string, only?: string[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  await readZipEntries(file, async (name, stream) => {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    if (!only || only.includes(name)) out.set(name, Buffer.concat(chunks));
  });
  return out;
}
