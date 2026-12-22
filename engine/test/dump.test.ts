import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkAndCleanDump, classifyStatement, SqlStatementSplitter } from '../src/db/dump';
import { escapeString, formatValue, quoteIdentifier } from '../src/db/mysql-sql';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-dump-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function split(text: string, pieces = 7): string[] {
  const out: string[] = [];
  const s = new SqlStatementSplitter((sql) => out.push(sql));
  // Feed in awkward pieces so quotes and comments cross chunk boundaries.
  for (let i = 0; i < text.length; i += pieces) s.push(text.slice(i, i + pieces));
  s.end();
  return out;
}

describe('splitting SQL', () => {
  it('ignores semicolons inside strings, identifiers and comments', () => {
    const sql = "INSERT INTO `wp_a;b` VALUES ('x;y', \"q\\\";\", 'it''s;');\n-- c;\n/* d; */ INSERT INTO `wp_c` VALUES (1);\n";
    const parts = split(sql);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toContain("'x;y'");
    expect(parts[1]).toContain('`wp_c`');
  });

  it('refuses text that ends inside a string', () => {
    expect(() => split("INSERT INTO `wp_a` VALUES ('open;")).toThrow();
  });
});

describe('classifying statements', () => {
  it('keeps table statements for the site prefix and drops session noise', () => {
    expect(classifyStatement('SET NAMES utf8mb4', 'wp_')).toMatchObject({ action: 'drop' });
    expect(classifyStatement('LOCK TABLES `wp_posts` WRITE', 'wp_')).toMatchObject({ action: 'drop' });
    expect(classifyStatement('DROP TABLE IF EXISTS `wp_posts`', 'wp_')).toMatchObject({ action: 'keep', kind: 'drop' });
    expect(classifyStatement('CREATE TABLE `wp_x` (id int) ENGINE=InnoDB', 'wp_')).toMatchObject({ action: 'keep', kind: 'create' });
    expect(classifyStatement('INSERT INTO `wp_x` VALUES (1)', 'wp_')).toMatchObject({ action: 'keep', kind: 'insert' });
  });

  it('reads DROP TABLE lists with several names and escaped backticks', () => {
    expect(classifyStatement('DROP TABLE IF EXISTS `wp_a`, `wp_b` ,`wp_c`', 'wp_')).toEqual({ action: 'keep', kind: 'drop', tables: ['wp_a', 'wp_b', 'wp_c'] });
    expect(classifyStatement('DROP TABLE `wp_odd``name`', 'wp_')).toEqual({ action: 'keep', kind: 'drop', tables: ['wp_odd`name'] });
    expect(classifyStatement('drop\ttable\n`wp_x`  ', 'wp_')).toEqual({ action: 'keep', kind: 'drop', tables: ['wp_x'] });
    for (const bad of [
      'DROP TABLE wp_a',
      'DROP TABLE `wp_a` `wp_b`',
      'DROP TABLE `wp_a`,',
      'DROP TABLE ``',
      'DROP TABLE `wp_a',
      'DROP TABLE `wp_a`; DROP DATABASE wp',
      'DROP TABLE `wp_a`, `other_b`',
    ]) {
      expect(() => classifyStatement(bad, 'wp_'), bad).toThrow();
    }
  });

  it('checks a hostile DROP TABLE statement quickly', () => {
    // These shapes made the old pattern take exponential time.
    const started = performance.now();
    for (const tail of ['_``'.repeat(5000), '````'.repeat(5000), '\t`_`'.repeat(5000), '\t'.repeat(20000)]) {
      expect(() => classifyStatement(`drop\ttable\t\`${tail}!`, 'wp_')).toThrow();
    }
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses anything outside the accepted subset', () => {
    for (const bad of [
      'SET GLOBAL max_connections = 1',
      'INSERT INTO `other_x` VALUES (1)',
      'CREATE TABLE `wp_x` (id int) ENGINE=FEDERATED',
      "CREATE TABLE `wp_x` (id int) DATA DIRECTORY='/tmp'",
      'INSERT INTO `wp_x` SELECT * FROM mysql.user',
      'DROP DATABASE wp',
      'GRANT ALL ON *.* TO x',
      "SELECT 1 INTO OUTFILE '/tmp/x'",
    ]) {
      expect(() => classifyStatement(bad, 'wp_'), bad).toThrow();
    }
  });
});

describe('cleaning a dump', () => {
  it('writes only accepted statements, counts them and hashes the output', async () => {
    const input = path.join(dir, 'in.sql');
    const output = path.join(dir, 'out.sql');
    await writeFile(input, "SET NAMES utf8mb4;\nSET @a = 1;\nDROP TABLE IF EXISTS `wp_t`;\nCREATE TABLE `wp_t` (v text);\nINSERT INTO `wp_t` VALUES ('é ✓');\nINSERT INTO `wp_t` VALUES ('b');\nCREATE TABLE `wp_options` (v text);\n");
    const result = await checkAndCleanDump({ input, output, tablePrefix: 'wp_' });
    expect([...result.tables].sort()).toEqual(['wp_options', 'wp_t']);
    expect(result.insertStatements).toBe(2);
    const text = await readFile(output, 'utf8');
    expect(text).not.toMatch(/SET /);
    expect(text).toContain('é ✓');
  });

  it('refuses a statement over the size limit', async () => {
    const input = path.join(dir, 'big.sql');
    await writeFile(input, `INSERT INTO \`wp_t\` VALUES ('${'x'.repeat(5000)}');\n`);
    await expect(checkAndCleanDump({ input, output: path.join(dir, 'o2.sql'), tablePrefix: 'wp_', maxStatementBytes: 1000 })).rejects.toMatchObject({ code: 'DUMP_INVALID' });
  });
});

describe('writing SQL values', () => {
  it('escapes strings and identifiers safely', () => {
    expect(escapeString("a'b\\c\0d\n\r\x1a")).toBe("a\\'b\\\\c\\0d\\n\\r\\Z");
    expect(quoteIdentifier('wp_a`b')).toBe('`wp_a``b`');
    expect(formatValue(null)).toBe('NULL');
    expect(formatValue(new Uint8Array([0, 255]))).toBe("X'00ff'");
  });
});
