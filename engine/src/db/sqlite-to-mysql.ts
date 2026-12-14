import { createWriteStream, existsSync, statSync } from 'node:fs';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { WPShipError, throwIfAborted } from '../errors';
import { formatValue, quoteIdentifier, quoteString, type SqlValue } from './mysql-sql';
import { openSqlite, type Row, type SqliteDb } from './sqlite-reader';

/**
 * Fallback converter: SQLite (WordPress SQLite Database Integration) → MySQL dump.
 *
 * The preferred path is Studio's own `studio export --mode db`, which runs the
 * integration's `wp sqlite export`. This converter is used only when the
 * Studio CLI is not available.
 *
 * It does not guess column types from SQLite's loose types. Since version 2.2
 * the integration's "AST driver" keeps the original MySQL schema in its
 * `_wp_sqlite_mysql_information_schema_*` tables (column types, defaults,
 * AUTO_INCREMENT, indexes with prefix lengths, table engine and collation).
 * We rebuild each CREATE TABLE from those tables. A database without them
 * (made by the old driver and never opened by a recent Studio) is refused
 * with a clear message instead of being converted by guesswork.
 */

export interface ConvertOptions {
  sqliteFile: string;
  outFile: string;
  /** Only tables starting with this prefix are exported. Default: all WordPress tables. */
  tablePrefix?: string;
  /** Upper bound for one INSERT statement. Default 1 MiB, per PROTOCOL.md §5. */
  maxStatementBytes?: number;
  signal?: AbortSignal;
  onProgress?: (info: { table: string; tableIndex: number; tableCount: number; rows: number }) => void;
  onWarning?: (message: string) => void;
}

export interface ConvertResult {
  tables: { name: string; rows: number }[];
  bytes: number;
  driverVersion: string | undefined;
  reader: SqliteDb['driver'];
}

interface ColumnInfo {
  name: string;
  columnType: string;
  nullable: boolean;
  defaultValue: string | null;
  extra: string;
  comment: string;
  generation: string;
  dataType: string;
}

interface IndexInfo {
  name: string;
  unique: boolean;
  type: string;
  comment: string;
  parts: { column: string | null; subPart: number | null; expression: string | null; descending: boolean }[];
}

interface TableInfo {
  name: string;
  engine: string;
  collation: string;
  comment: string;
  createOptions: string;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
}

const IS = '_wp_sqlite_mysql_information_schema';
const INTERNAL_TABLE = /^(_wp_sqlite_|_mysql_data_types_cache$|sqlite_)/;

export async function convertSqliteToMysql(options: ConvertOptions): Promise<ConvertResult> {
  if (!existsSync(options.sqliteFile)) {
    throw new WPShipError('DB_CONVERSION_FAILED', `SQLite database not found: ${options.sqliteFile}`);
  }
  const maxStatement = options.maxStatementBytes ?? 1024 * 1024;

  // Work on a copy, so a running site can't change the file under us and we never write to it.
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'wpship-sqlite-'));
  const copy = path.join(tmp, 'db.sqlite');
  await copyFile(options.sqliteFile, copy);
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(options.sqliteFile + suffix)) {
      await copyFile(options.sqliteFile + suffix, copy + suffix);
      if (suffix === '-wal' && statSync(options.sqliteFile + suffix).size > 0) {
        options.onWarning?.(
          'The site database has unsaved write-ahead log data. Stop the site in Studio before publishing for a fully consistent copy.',
        );
      }
    }
  }

  let db: SqliteDb | undefined;
  try {
    db = await openSqlite(copy);
    const driverVersion = readDriverVersion(db);
    const tables = loadSchema(db, options.tablePrefix);
    const out = createWriteStream(options.outFile, { encoding: 'utf8' });
    let bytes = 0;
    const write = async (text: string) => {
      bytes += Buffer.byteLength(text, 'utf8');
      if (!out.write(text)) await once(out, 'drain');
    };

    await write(
      `-- MySQL dump written by WPShip from a WordPress SQLite database\n` +
        `-- SQLite Database Integration driver ${driverVersion ?? 'unknown'}\n\n` +
        `SET NAMES utf8mb4;\n` +
        `SET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n` +
        `SET FOREIGN_KEY_CHECKS=0;\n\n`,
    );

    const summary: ConvertResult['tables'] = [];
    for (const [index, table] of tables.entries()) {
      throwIfAborted(options.signal);
      const autoIncrement = readAutoIncrement(db, table.name);
      await write(`--\n-- Table structure for table ${quoteIdentifier(table.name)}\n--\n\n`);
      await write(`DROP TABLE IF EXISTS ${quoteIdentifier(table.name)};\n`);
      await write(buildCreateTable(table, autoIncrement) + ';\n\n');
      const invalidText = new Set<string>();
      const rows = await writeRows(db, table, maxStatement, write, options.signal, invalidText, (rowsSoFar) =>
        options.onProgress?.({ table: table.name, tableIndex: index, tableCount: tables.length, rows: rowsSoFar }),
      );
      for (const column of invalidText) {
        options.onWarning?.(`${column} holds text that is not valid UTF-8; it was copied byte for byte.`);
      }
      summary.push({ name: table.name, rows });
      options.onProgress?.({ table: table.name, tableIndex: index + 1, tableCount: tables.length, rows });
    }

    await write(`\n-- Dump completed on ${new Date().toISOString()}\n`);
    out.end();
    await once(out, 'finish');
    return { tables: summary, bytes, driverVersion, reader: db.driver };
  } catch (error) {
    if (error instanceof WPShipError) throw error;
    throw new WPShipError('DB_CONVERSION_FAILED', `Converting the SQLite database failed: ${(error as Error).message}`, {
      cause: error,
    });
  } finally {
    db?.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

function readDriverVersion(db: SqliteDb): string | undefined {
  try {
    const row = db.all(`SELECT value FROM _wp_sqlite_global_variables WHERE name = '_wp_sqlite_driver_version'`)[0];
    return row ? String(row.value) : undefined;
  } catch {
    return undefined;
  }
}

function loadSchema(db: SqliteDb, prefix: string | undefined): TableInfo[] {
  const sqliteTables = new Set(
    db
      .all(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .map((r) => String(r.name))
      .filter((name) => !INTERNAL_TABLE.test(name)),
  );
  const hasInfoSchema = db.all(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`, [`${IS}_tables`]).length > 0;
  if (!hasInfoSchema) {
    throw new WPShipError(
      'DB_UNSUPPORTED',
      'This SQLite database was made by an older SQLite Database Integration and has no MySQL schema information. ' +
        "Install WordPress Studio's CLI so WPShip can use Studio's own export, or start the site once in a current version of Studio and try again.",
    );
  }

  const tableRows = db.all(
    `SELECT TABLE_SCHEMA, TABLE_NAME, ENGINE, TABLE_COLLATION, TABLE_COMMENT, CREATE_OPTIONS
       FROM ${IS}_tables WHERE TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`,
  );

  const tables: TableInfo[] = [];
  const seen = new Set<string>();
  for (const row of tableRows) {
    const name = String(row.TABLE_NAME);
    const schema = String(row.TABLE_SCHEMA);
    if (seen.has(name) || !sqliteTables.has(name)) continue;
    if (prefix && !name.startsWith(prefix)) continue;
    seen.add(name);
    tables.push({
      name,
      engine: String(row.ENGINE || 'InnoDB'),
      collation: String(row.TABLE_COLLATION || 'utf8mb4_unicode_520_ci'),
      comment: String(row.TABLE_COMMENT ?? ''),
      createOptions: String(row.CREATE_OPTIONS ?? ''),
      columns: loadColumns(db, schema, name),
      indexes: loadIndexes(db, schema, name),
    });
  }

  const missing = [...sqliteTables].filter((t) => !seen.has(t) && (!prefix || t.startsWith(prefix)));
  if (missing.length > 0) {
    throw new WPShipError(
      'DB_CONVERSION_FAILED',
      `These tables have no MySQL schema information, so they can't be converted safely: ${missing.join(', ')}.`,
      { details: { tables: missing } },
    );
  }
  return tables;
}

function loadColumns(db: SqliteDb, schema: string, table: string): ColumnInfo[] {
  const rows = db.all(
    `SELECT COLUMN_NAME, COLUMN_TYPE, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA, COLUMN_COMMENT, GENERATION_EXPRESSION
       FROM ${IS}_columns WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [schema, table],
  );
  if (rows.length === 0) throw new WPShipError('DB_CONVERSION_FAILED', `No column information for table ${table}.`);
  return rows.map((r) => ({
    name: String(r.COLUMN_NAME),
    columnType: String(r.COLUMN_TYPE),
    dataType: String(r.DATA_TYPE).toLowerCase(),
    nullable: String(r.IS_NULLABLE).toUpperCase() === 'YES',
    defaultValue: r.COLUMN_DEFAULT === null || r.COLUMN_DEFAULT === undefined ? null : String(r.COLUMN_DEFAULT),
    extra: String(r.EXTRA ?? ''),
    comment: String(r.COLUMN_COMMENT ?? ''),
    generation: String(r.GENERATION_EXPRESSION ?? ''),
  }));
}

function loadIndexes(db: SqliteDb, schema: string, table: string): IndexInfo[] {
  const rows = db.all(
    `SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, COLLATION, SUB_PART, INDEX_TYPE, INDEX_COMMENT, EXPRESSION
       FROM ${IS}_statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY rowid`,
    [schema, table],
  );
  const byName = new Map<string, IndexInfo>();
  const seqs = new Map<string, number[]>();
  for (const r of rows) {
    const name = String(r.INDEX_NAME);
    let index = byName.get(name);
    if (!index) {
      index = {
        name,
        unique: Number(r.NON_UNIQUE) === 0,
        type: String(r.INDEX_TYPE || 'BTREE').toUpperCase(),
        comment: String(r.INDEX_COMMENT ?? ''),
        parts: [],
      };
      byName.set(name, index);
      seqs.set(name, []);
    }
    index.parts.push({
      column: r.COLUMN_NAME === null ? null : String(r.COLUMN_NAME),
      subPart: r.SUB_PART === null || r.SUB_PART === undefined ? null : Number(r.SUB_PART),
      expression: r.EXPRESSION === null || r.EXPRESSION === undefined ? null : String(r.EXPRESSION),
      descending: String(r.COLLATION ?? '').toUpperCase() === 'D',
    });
    seqs.get(name)?.push(Number(r.SEQ_IN_INDEX));
  }
  // Keep columns in SEQ_IN_INDEX order even if rows were stored differently.
  for (const [name, index] of byName) {
    const order = seqs.get(name) ?? [];
    index.parts = index.parts.map((part, i) => ({ part, seq: order[i] ?? i })).sort((a, b) => a.seq - b.seq).map((x) => x.part);
  }
  const all = [...byName.values()];
  return [...all.filter((i) => i.name.toUpperCase() === 'PRIMARY'), ...all.filter((i) => i.name.toUpperCase() !== 'PRIMARY')];
}

function readAutoIncrement(db: SqliteDb, table: string): bigint | undefined {
  try {
    const row = db.all(`SELECT seq FROM sqlite_sequence WHERE name = ?`, [table])[0];
    if (!row) return undefined;
    const seq = BigInt(row.seq as bigint | number);
    return seq > 0n ? seq + 1n : undefined;
  } catch {
    return undefined;
  }
}


export function columnDefinition(column: ColumnInfo): string {
  let sql = `${quoteIdentifier(column.name)} ${column.columnType}`;
  const extraLower = column.extra.toLowerCase();
  if (column.generation) {
    const stored = extraLower.includes('stored') ? 'STORED' : 'VIRTUAL';
    sql += ` GENERATED ALWAYS AS (${column.generation}) ${stored}`;
    if (!column.nullable) sql += ' NOT NULL';
    return withComment(sql, column.comment);
  }
  if (!column.nullable) sql += ' NOT NULL';
  if (column.defaultValue !== null) {
    if (extraLower.includes('default_generated')) {
      // An expression such as CURRENT_TIMESTAMP, stored as written.
      sql += ` DEFAULT ${column.defaultValue}`;
    } else {
      // Quoted for every type, as mysqldump and `wp sqlite export` do; MySQL casts '0' for numbers.
      sql += ` DEFAULT ${quoteString(column.defaultValue)}`;
    }
  } else if (column.nullable && !extraLower.includes('auto_increment')) {
    sql += ' DEFAULT NULL';
  }
  if (extraLower.includes('auto_increment')) sql += ' AUTO_INCREMENT';
  const onUpdate = /on update (current_timestamp(?:\(\d*\))?)/i.exec(column.extra);
  if (onUpdate?.[1]) sql += ` ON UPDATE ${onUpdate[1].toUpperCase()}`;
  return withComment(sql, column.comment);
}

function withComment(sql: string, comment: string): string {
  return comment ? `${sql} COMMENT ${quoteString(comment)}` : sql;
}

export function indexDefinition(index: IndexInfo): string {
  const parts = index.parts
    .map((p) => {
      if (p.column === null) return `(${p.expression ?? ''})`;
      let text = quoteIdentifier(p.column);
      if (p.subPart !== null) text += `(${p.subPart})`;
      if (p.descending) text += ' DESC';
      return text;
    })
    .join(', ');
  let sql: string;
  if (index.name.toUpperCase() === 'PRIMARY') sql = `PRIMARY KEY (${parts})`;
  else if (index.type === 'FULLTEXT') sql = `FULLTEXT KEY ${quoteIdentifier(index.name)} (${parts})`;
  else if (index.type === 'SPATIAL') sql = `SPATIAL KEY ${quoteIdentifier(index.name)} (${parts})`;
  else if (index.unique) sql = `UNIQUE KEY ${quoteIdentifier(index.name)} (${parts})`;
  else sql = `KEY ${quoteIdentifier(index.name)} (${parts})`;
  return index.comment ? `${sql} COMMENT ${quoteString(index.comment)}` : sql;
}

export function buildCreateTable(table: TableInfo, autoIncrement: bigint | undefined): string {
  const lines = [...table.columns.map(columnDefinition), ...table.indexes.map(indexDefinition)];
  const charset = table.collation.split('_')[0] || 'utf8mb4';
  let options = `ENGINE=${table.engine}`;
  if (autoIncrement !== undefined && table.columns.some((c) => c.extra.toLowerCase().includes('auto_increment'))) {
    options += ` AUTO_INCREMENT=${autoIncrement}`;
  }
  options += ` DEFAULT CHARSET=${charset} COLLATE=${table.collation}`;
  if (table.comment) options += ` COMMENT=${quoteString(table.comment)}`;
  return `CREATE TABLE ${quoteIdentifier(table.name)} (\n  ${lines.join(',\n  ')}\n) ${options}`;
}

const BINARY_TYPES = /binary|blob/;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return UTF8.decode(bytes);
  } catch {
    return undefined;
  }
}

async function writeRows(
  db: SqliteDb,
  table: TableInfo,
  maxStatement: number,
  write: (text: string) => Promise<void>,
  signal: AbortSignal | undefined,
  invalidText: Set<string>,
  onRows: (rows: number) => void,
): Promise<number> {
  const insertable = table.columns.filter((c) => !c.generation);
  const columnList = insertable.map((c) => quoteIdentifier(c.name)).join(', ');
  // Text is read as raw bytes: some SQLite bindings stop a text value at its
  // first NUL byte, and WordPress content can legitimately contain one.
  const select = insertable
    .map((c) => {
      const ident = `"${c.name.replace(/"/g, '""')}"`;
      return `CASE WHEN typeof(${ident}) = 'text' THEN CAST(${ident} AS BLOB) ELSE ${ident} END AS ${ident}`;
    })
    .join(', ');
  const head = `INSERT INTO ${quoteIdentifier(table.name)} (${columnList}) VALUES\n`;
  const headBytes = Buffer.byteLength(head, 'utf8');

  let pending: string[] = [];
  let pendingBytes = headBytes;
  let total = 0;
  const flush = async () => {
    if (pending.length === 0) return;
    await write(head + pending.join(',\n') + ';\n');
    pending = [];
    pendingBytes = headBytes;
  };

  let first = true;
  const pageSize = 500;
  let lastRowid: bigint | number = -9223372036854775808n;
  // Page by rowid so huge tables never sit in memory at once.
  for (;;) {
    throwIfAborted(signal);
    let page: Row[];
    try {
      page = db.all(
        `SELECT rowid AS __wpship_rowid, ${select} FROM "${table.name.replace(/"/g, '""')}" WHERE rowid > ? ORDER BY rowid LIMIT ${pageSize}`,
        [lastRowid],
      );
    } catch (error) {
      if (first) {
        // WITHOUT ROWID table: read it in one go.
        page = db.all(`SELECT ${select} FROM "${table.name.replace(/"/g, '""')}"`);
        await emitPage(page);
        await flush();
        return total;
      }
      throw error;
    }
    first = false;
    if (page.length === 0) break;
    const lastRow = page[page.length - 1];
    lastRowid = (lastRow?.__wpship_rowid as bigint | number | undefined) ?? lastRowid;
    await emitPage(page);
    onRows(total);
    if (page.length < pageSize) break;
  }
  await flush();
  return total;

  async function emitPage(page: Row[]) {
    for (const row of page) {
      const values = insertable.map((column) => {
        let value = row[column.name] as SqlValue;
        if (typeof value === 'string' && BINARY_TYPES.test(column.dataType)) {
          value = Buffer.from(value, 'utf8');
        } else if (value instanceof Uint8Array && !BINARY_TYPES.test(column.dataType)) {
          // A text column: write it as a string when it is valid UTF-8, else keep the exact bytes.
          const text = decodeUtf8(value);
          if (text === undefined) {
            invalidText.add(`${table.name}.${column.name}`);
          } else {
            value = text;
          }
        }
        try {
          return formatValue(value);
        } catch (error) {
          throw new WPShipError(
            'DB_CONVERSION_FAILED',
            `Table ${table.name}, column ${column.name}: ${(error as Error).message}.`,
          );
        }
      });
      const tuple = `(${values.join(',')})`;
      const tupleBytes = Buffer.byteLength(tuple, 'utf8') + 2;
      if (pending.length > 0 && pendingBytes + tupleBytes > maxStatement) await flush();
      pending.push(tuple);
      pendingBytes += tupleBytes;
      total++;
    }
  }
}
