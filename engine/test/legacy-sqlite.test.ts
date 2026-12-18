/**
 * Sites made by the older SQLite Database Integration driver (2.x default):
 * MySQL types live in `_mysql_data_types_cache`, with no information-schema
 * tables. The fixture is a real database written by WordPress 7.2 running on
 * SQLite Database Integration v2.2.23, including a plugin-style table with
 * FULLTEXT, UNIQUE, a TEXT index and decimal/datetime defaults.
 */
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkAndCleanDump } from '../src/db/dump';
import { affinityType, cachedIndexKind, convertSqliteToMysql, indexPrefix, legacyDefault, validCachedType } from '../src/db/sqlite-to-mysql';

const FIXTURE = path.join(__dirname, 'fixtures/legacy-v2.ht.sqlite');
let dir: string;
let sql: string;
const warnings: string[] = [];

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-legacy-'));
  await convertSqliteToMysql({ sqliteFile: FIXTURE, outFile: path.join(dir, 'db.sql'), tablePrefix: 'wp_', onWarning: (w) => warnings.push(w) });
  sql = await readFile(path.join(dir, 'db.sql'), 'utf8');
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function createTable(name: string): string {
  const start = sql.indexOf(`CREATE TABLE \`${name}\``);
  return sql.slice(start, sql.indexOf(';\n', start));
}

describe('converting an older-driver database', () => {
  it('rebuilds every WordPress table from the recorded MySQL types', () => {
    for (const t of ['wp_options', 'wp_posts', 'wp_postmeta', 'wp_users', 'wp_usermeta', 'wp_terms', 'wp_comments', 'wp_legacy_custom']) {
      expect(sql).toContain(`CREATE TABLE \`${t}\``);
    }
    expect(sql).not.toContain('_mysql_data_types_cache');
    const options = createTable('wp_options');
    expect(options).toContain('`option_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT');
    expect(options).toContain('`option_name` varchar(191) NOT NULL');
    expect(options).toContain('`option_value` longtext NOT NULL');
    expect(options).toContain('UNIQUE KEY `option_name` (`option_name`)');
    expect(options).toContain('PRIMARY KEY (`option_id`)');
    // WordPress core's own prefix for meta keys.
    expect(createTable('wp_postmeta')).toContain('KEY `meta_key` (`meta_key`(191))');
  });

  it('keeps index kinds, decimal precision and safe defaults on a plugin table', () => {
    const custom = createTable('wp_legacy_custom');
    expect(custom).toContain('`amount` decimal(26,8) NOT NULL DEFAULT \'0\'');
    expect(custom).toContain("`created` datetime NOT NULL DEFAULT '0000-00-00 00:00:00'");
    // The old driver gave TEXT columns a '' default that MySQL refuses; it is dropped.
    expect(custom).toContain('`body` longtext NOT NULL,');
    expect(custom).toContain('FULLTEXT KEY `body` (`body`)');
    expect(custom).toContain('UNIQUE KEY `slug` (`slug`)');
    expect(custom).toContain('KEY `note` (`note`(191))');
    expect(custom).toContain('KEY `flag_created` (`flag`, `created`)');
    expect(custom).toMatch(/AUTO_INCREMENT=3 /);
  });

  it('copies rows exactly and passes the receiver SQL rules', async () => {
    expect(sql).toContain("'Legacy ✓ \\\"quoted\\\" post'");
    expect(sql).toContain('123.45678901');
    const result = await checkAndCleanDump({ input: path.join(dir, 'db.sql'), output: path.join(dir, 'clean.sql'), tablePrefix: 'wp_' });
    expect(result.tables).toContain('wp_legacy_custom');
    expect(warnings).toEqual([]);
  });
});

describe('a recorded type outside the allow-list', () => {
  it('is not copied into the dump; the column falls back to the SQLite type with a warning', async () => {
    const copy = path.join(dir, 'tampered.ht.sqlite');
    await copyFile(FIXTURE, copy);
    const db = new DatabaseSync(copy);
    db.prepare(`UPDATE _mysql_data_types_cache SET mysql_type = ? WHERE "table" = 'wp_legacy_custom' AND column_or_index = 'note'`).run(
      'text) ENGINE=MEMORY; DROP TABLE wp_users; -- ',
    );
    db.close();
    const seen: string[] = [];
    const out = path.join(dir, 'tampered.sql');
    await convertSqliteToMysql({ sqliteFile: copy, outFile: out, tablePrefix: 'wp_', onWarning: (w) => seen.push(w) });
    const dump = await readFile(out, 'utf8');
    expect(dump).not.toContain('ENGINE=MEMORY');
    expect(dump).not.toContain('DROP TABLE wp_users');
    expect(seen.some((w) => w.includes('wp_legacy_custom.note') && w.includes('does not accept'))).toBe(true);
    const start = dump.indexOf('CREATE TABLE `wp_legacy_custom`');
    expect(dump.slice(start, dump.indexOf(';\n', start))).toMatch(/`note` (text|longtext)/);
    const checked = await checkAndCleanDump({ input: out, output: path.join(dir, 'tampered-clean.sql'), tablePrefix: 'wp_' });
    expect(checked.tables).toContain('wp_legacy_custom');
  });
});

describe('older-driver helpers', () => {
  it('repairs or rejects broken recorded types like the integration does', () => {
    expect(validCachedType('wp_x', 'bigint(20) unsigned')).toBe('bigint(20) unsigned');
    expect(validCachedType('wp_wc_orders', 'decimal(26,')).toBe('decimal(26,8)');
    expect(validCachedType('wp_x', 'decimal(26,')).toBeUndefined();
    expect(validCachedType('wp_x', 'timestamp(timestamp)')).toBeUndefined();
    expect(validCachedType('wp_x', "enum('a','b')")).toBe("enum('a','b')");
  });

  it('accepts only allow-listed column types', () => {
    expect(validCachedType('wp_x', 'longtext')).toBe('longtext');
    expect(validCachedType('wp_x', 'DATETIME')).toBe('datetime');
    expect(validCachedType('wp_x', 'decimal(10, 2) unsigned zerofill')).toBe('decimal(10,2) unsigned zerofill');
    expect(validCachedType('wp_x', "set('x,y','it''s','a)b')")).toBe("set('x,y','it''s','a)b')");
    // Not a type, an index kind, or something more than a type.
    expect(validCachedType('wp_x', 'UNIQUE KEY')).toBeUndefined();
    expect(validCachedType('wp_x', 'KEY')).toBeUndefined();
    expect(validCachedType('wp_x', 'varchar')).toBe('varchar');
    expect(validCachedType('wp_x', 'varchr(10)')).toBeUndefined();
    expect(validCachedType('wp_x', 'int; DROP TABLE wp_users')).toBeUndefined();
    expect(validCachedType('wp_x', 'int) ENGINE=MEMORY')).toBeUndefined();
    expect(validCachedType('wp_x', 'int(11) NOT NULL DEFAULT 0')).toBeUndefined();
    expect(validCachedType('wp_x', 'text unsigned')).toBeUndefined();
    expect(validCachedType('wp_x', 'int unsigned unsigned')).toBeUndefined();
    expect(validCachedType('wp_x', 'int(1,2,3)')).toBeUndefined();
    expect(validCachedType('wp_x', "enum(1,2)")).toBeUndefined();
    expect(validCachedType('wp_x', "enum('a'")).toBeUndefined();
    expect(validCachedType('wp_x', "enum('a') COMMENT 'x'")).toBeUndefined();
    expect(validCachedType('wp_x', 'varchar(255) CHARACTER SET latin1')).toBeUndefined();
  });

  it('reads recorded index kinds separately', () => {
    expect(cachedIndexKind('UNIQUE KEY')).toBe('UNIQUE');
    expect(cachedIndexKind('fulltext')).toBe('FULLTEXT');
    expect(cachedIndexKind('KEY')).toBe('KEY');
    expect(cachedIndexKind('bigint(20)')).toBe('');
    expect(cachedIndexKind(undefined)).toBe('');
  });

  it('maps SQLite affinity and defaults', () => {
    expect(affinityType('INTEGER')).toBe('int');
    expect(affinityType('TEXT')).toBe('text');
    expect(affinityType('')).toBe('blob');
    expect(affinityType('REAL')).toBe('float');
    expect(legacyDefault('varchar(20)', "'it''s'")).toEqual({ value: "it's" });
    expect(legacyDefault('longtext', "''")).toBeNull();
    expect(legacyDefault('datetime', "''")).toBeNull();
    expect(legacyDefault('datetime', 'CURRENT_TIMESTAMP')).toEqual({ value: 'CURRENT_TIMESTAMP', expression: true });
    expect(legacyDefault('int', 'NULL')).toBeNull();
    expect(legacyDefault('int', '1_000')).toEqual({ value: '1000' });
  });

  it('chooses index prefixes MySQL accepts', () => {
    expect(indexPrefix('varchar(191)', false, 1)).toBeNull();
    expect(indexPrefix('varchar(255)', false, 1)).toBe(191);
    expect(indexPrefix('varchar(255)', true, 1)).toBeNull();
    expect(indexPrefix('varchar(255)', true, 2)).toBe(191);
    expect(indexPrefix('longtext', false, 1)).toBe(191);
    expect(indexPrefix('bigint(20) unsigned', false, 1)).toBeNull();
  });
});
