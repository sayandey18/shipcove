import { createWriteStream, existsSync, statSync, type WriteStream } from 'node:fs';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { ShipcoveError, throwIfAborted } from '../errors';
import { formatValue, quoteIdentifier, quoteString, type SqlValue } from './mysql-sql';
import { openSqlite, type Row, type SqliteDb } from './sqlite-reader';

/**
 * Fallback converter: SQLite (WordPress SQLite Database Integration) → MySQL dump.
 *
 * The preferred path is Studio's own `studio export --mode db`, which runs the
 * integration's `wp sqlite export`. This converter is used only when the
 * Studio CLI is not available.
 *
 * It reads the original MySQL schema that the integration keeps, rather
 * than guessing from SQLite's loose types:
 *
 *  - The "AST driver" (2.2+ opt-in, default in 3.x) keeps it in its
 *    `_wp_sqlite_mysql_information_schema_*` tables (column types, defaults,
 *    AUTO_INCREMENT, indexes with prefix lengths, engine and collation).
 *  - The older driver (default in 2.x, used by older Studio sites) records
 *    each column's MySQL type and each index's kind in `_mysql_data_types_cache`.
 *    We rebuild CREATE TABLE from that plus SQLite's own table and index
 *    lists, following the integration's own reconstructor
 *    (WP_SQLite_Information_Schema_Reconstructor in mysql-on-sqlite, v2.2.23).
 *    Index prefix lengths were never recorded; we use the whole column where
 *    MySQL allows it and 191 characters otherwise, as WordPress core does.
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
    throw new ShipcoveError('DB_CONVERSION_FAILED', `SQLite database not found: ${options.sqliteFile}`);
  }
  const maxStatement = options.maxStatementBytes ?? 1024 * 1024;

  // Work on a copy, so a running site can't change the file under us and we never write to it.
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'shipcove-sqlite-'));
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
  let out: WriteStream | undefined;
  try {
    db = await openSqlite(copy);
    const driverVersion = readDriverVersion(db);
    const tables = loadSchema(db, options.tablePrefix, options.onWarning);
    const stream = createWriteStream(options.outFile, { encoding: 'utf8' });
    out = stream;
    let bytes = 0;
    const write = async (text: string) => {
      bytes += Buffer.byteLength(text, 'utf8');
      if (!stream.write(text)) await once(stream, 'drain');
    };

    await write(
      `-- MySQL dump written by Shipcove from a WordPress SQLite database\n` +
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
    stream.end();
    await once(stream, 'finish');
    return { tables: summary, bytes, driverVersion, reader: db.driver };
  } catch (error) {
    if (error instanceof ShipcoveError) throw error;
    throw new ShipcoveError('DB_CONVERSION_FAILED', `Converting the SQLite database failed: ${(error as Error).message}`, {
      cause: error,
    });
  } finally {
    // A conversion that stopped part way must not leave the output file open.
    if (out && !out.closed) {
      const closing = out;
      await new Promise<void>((resolve) => closing.once('close', () => resolve()).destroy());
    }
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

function loadSchema(db: SqliteDb, prefix: string | undefined, onWarning?: (message: string) => void): TableInfo[] {
  const sqliteTables = new Set(
    db
      .all(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .map((r) => String(r.name))
      .filter((name) => !INTERNAL_TABLE.test(name)),
  );
  const hasInfoSchema = db.all(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`, [`${IS}_tables`]).length > 0;
  if (!hasInfoSchema) return loadLegacySchema(db, [...sqliteTables].sort(), prefix, onWarning);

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
    throw new ShipcoveError(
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
  if (rows.length === 0) throw new ShipcoveError('DB_CONVERSION_FAILED', `No column information for table ${table}.`);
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

// ---------------------------------------------------------------------------
// Older driver: `_mysql_data_types_cache` + SQLite's own schema.

const LEGACY_CACHE = '_mysql_data_types_cache';
/** Longest index part, in characters, that fits every InnoDB row format with utf8mb4 (767 bytes). */
const SAFE_PREFIX = 191;
/** Longest whole-column index part on current MySQL/MariaDB (3072 bytes / 4). */
const MAX_FULL_COLUMN = 768;

function loadLegacySchema(
  db: SqliteDb,
  sqliteTables: string[],
  prefix: string | undefined,
  onWarning: ((message: string) => void) | undefined,
): TableInfo[] {
  const hasCache = db.all(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`, [LEGACY_CACHE]).length > 0;
  const cache = new Map<string, string>();
  if (hasCache) {
    for (const row of db.all(`SELECT "table" AS t, column_or_index AS c, mysql_type AS m FROM ${LEGACY_CACHE}`)) {
      cache.set(cacheKey(String(row.t), String(row.c)), String(row.m));
    }
  }
  const recorded = (table: string, name: string) => cache.get(cacheKey(table, name)) ?? cache.get(cacheKey(table, `\`${name}\``));

  const tables: TableInfo[] = [];
  const guessed: string[] = [];
  for (const name of sqliteTables) {
    if (prefix && !name.startsWith(prefix)) continue;
    const info = db.all(`PRAGMA table_info(${quoteSqliteIdentifier(name)})`);
    if (info.length === 0) continue;
    const createSql = String(db.all(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [name])[0]?.sql ?? '');
    const pkColumns = info
      .filter((c) => Number(c.pk) > 0)
      .sort((a, b) => Number(a.pk) - Number(b.pk))
      .map((c) => String(c.name));
    const autoIncrement = pkColumns.length === 1 && /\bAUTOINCREMENT\b/i.test(createSql);

    let anyGuessed = false;
    const columns: ColumnInfo[] = info.map((c) => {
      const colName = String(c.name);
      const raw = recorded(name, colName);
      let type = validCachedType(name, raw);
      if (raw && !type) {
        onWarning?.(`${name}.${colName} has a recorded type the converter does not accept (${JSON.stringify(raw.slice(0, 60))}), so its type was chosen from SQLite's.`);
      }
      if (!type) {
        type = affinityType(String(c.type ?? ''));
        anyGuessed = true;
      }
      const isAuto = autoIncrement && colName === pkColumns[0];
      const dflt = isAuto ? null : legacyDefault(type, c.dflt_value === null || c.dflt_value === undefined ? null : String(c.dflt_value));
      let columnType = type;
      if (dflt?.expression) columnType = 'datetime'; // MySQL allows CURRENT_TIMESTAMP only on date/time columns.
      return {
        name: colName,
        columnType,
        dataType: baseType(columnType),
        nullable: Number(c.notnull) !== 1 && !pkColumns.includes(colName),
        defaultValue: dflt ? dflt.value : null,
        extra: (isAuto ? 'auto_increment' : '') + (dflt?.expression ? ' DEFAULT_GENERATED' : ''),
        comment: '',
        generation: '',
      };
    });
    if (anyGuessed) guessed.push(name);

    const columnTypes = new Map(columns.map((c) => [c.name, c.columnType]));
    const indexes: IndexInfo[] = [];
    if (pkColumns.length > 0) {
      indexes.push({
        name: 'PRIMARY',
        unique: true,
        type: 'BTREE',
        comment: '',
        parts: pkColumns.map((column) => ({ column, subPart: indexPrefix(columnTypes.get(column), true, pkColumns.length), expression: null, descending: false })),
      });
    }
    const usedNames = new Set<string>(['primary']);
    for (const idx of db.all(`PRAGMA index_list(${quoteSqliteIdentifier(name)})`)) {
      if (String(idx.origin) === 'pk' || Number(idx.partial) === 1) continue;
      const sqliteName = String(idx.name);
      const kind = cachedIndexKind(recorded(name, sqliteName));
      const unique = kind === 'UNIQUE' || Number(idx.unique) === 1;
      const type = kind === 'FULLTEXT' ? 'FULLTEXT' : kind === 'SPATIAL' ? 'SPATIAL' : 'BTREE';
      const columnsOfIndex = db
        .all(`PRAGMA index_info(${quoteSqliteIdentifier(sqliteName)})`)
        .sort((a, b) => Number(a.seqno) - Number(b.seqno))
        .map((r) => (r.name === null || r.name === undefined ? null : String(r.name)));
      if (columnsOfIndex.length === 0 || columnsOfIndex.some((c) => c === null)) {
        onWarning?.(`Index ${sqliteName} on ${name} uses an expression and was left out.`);
        continue;
      }
      // The old driver named indexes "{table}__{name}"; SQLite names its own "sqlite_autoindex_{table}_{n}".
      let indexName = sqliteName.startsWith(`${name}__`) ? sqliteName.slice(name.length + 2) : sqliteName;
      if (indexName.startsWith('sqlite_autoindex_')) indexName = columnsOfIndex[0] as string;
      let unusedName = indexName;
      for (let n = 2; usedNames.has(unusedName.toLowerCase()); n++) unusedName = `${indexName}_${n}`;
      usedNames.add(unusedName.toLowerCase());
      indexes.push({
        name: unusedName,
        unique,
        type,
        comment: '',
        parts: (columnsOfIndex as string[]).map((column) => ({
          column,
          subPart: type === 'BTREE' ? indexPrefix(columnTypes.get(column), unique, columnsOfIndex.length) : null,
          expression: null,
          descending: false,
        })),
      });
    }

    tables.push({
      name,
      engine: 'InnoDB',
      collation: 'utf8mb4_unicode_520_ci',
      comment: '',
      createOptions: '',
      columns,
      indexes,
    });
  }
  if (guessed.length > 0) {
    onWarning?.(
      `Some columns of ${guessed.join(', ')} had no recorded MySQL type, so their type was chosen from SQLite's (text, int, double or blob).`,
    );
  }
  return tables;
}

function cacheKey(table: string, name: string): string {
  return `${table.toLowerCase()}\u0000${name.toLowerCase()}`;
}

function quoteSqliteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Column types the converter accepts from the older driver's cache: the types its translator records, plus set, json and the spatial types. */
const CACHED_BASE_TYPES = new Set([
  'bit', 'bool', 'boolean', 'tinyint', 'smallint', 'mediumint', 'int', 'integer', 'bigint',
  'float', 'double', 'real', 'decimal', 'dec', 'numeric', 'fixed',
  'date', 'datetime', 'timestamp', 'time', 'year',
  'char', 'varchar', 'binary', 'varbinary',
  'tinyblob', 'blob', 'mediumblob', 'longblob', 'tinytext', 'text', 'mediumtext', 'longtext',
  'enum', 'set', 'json',
  'geometry', 'point', 'linestring', 'polygon', 'multipoint', 'multilinestring', 'multipolygon',
  'geometrycollection', 'geomcollection',
]);
const NUMERIC_BASE_TYPES = new Set([
  'bit', 'tinyint', 'smallint', 'mediumint', 'int', 'integer', 'bigint',
  'float', 'double', 'real', 'decimal', 'dec', 'numeric', 'fixed',
]);
const CACHED_TYPE_SHAPE = /^([a-z]+)\s*(?:\((.*)\))?((?:\s+(?:unsigned|zerofill))*)$/is;
const NUMBER_ARGS = /^\s*\d+\s*(?:,\s*\d+\s*)?$/;
const QUOTED_VALUE = "'(?:[^'\\\\]|''|\\\\.)*'";
const QUOTED_ARGS = new RegExp(`^\\s*${QUOTED_VALUE}(?:\\s*,\\s*${QUOTED_VALUE})*\\s*$`, 's');

/**
 * A recorded column type, if it is one the converter accepts. It must be an
 * allow-listed MySQL type name, then at most one or two numbers in brackets
 * (quoted values for enum and set), then only "unsigned" or "zerofill" on a
 * numeric type. Anything else returns undefined, and the caller uses SQLite's
 * own type and says so. Old driver versions sometimes stored broken values
 * ("decimal(26," or an index read as a column); see
 * get_cached_mysql_data_type() in the integration's reconstructor.
 */
export function validCachedType(table: string, value: string | undefined): string | undefined {
  if (!value) return undefined;
  const type = value.trim();
  const wooTable = table.includes('wc_') || table.includes('woocommerce_');
  const woo = /^decimal\s*\(\s*(\d+)\s*,\s*$/i.exec(type);
  if (wooTable && woo) {
    const fixed: Record<string, string> = { '26': 'decimal(26,8)', '19': 'decimal(19,4)', '3': 'decimal(3,2)' };
    if (fixed[woo[1]!]) return fixed[woo[1]!];
  }
  const m = CACHED_TYPE_SHAPE.exec(type);
  if (!m) return undefined;
  const base = m[1]!.toLowerCase();
  const args = m[2];
  const modifiers = (m[3] ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!CACHED_BASE_TYPES.has(base)) return undefined;
  if (modifiers.length > 0 && !NUMERIC_BASE_TYPES.has(base)) return undefined;
  if (new Set(modifiers).size !== modifiers.length) return undefined;
  if (base === 'enum' || base === 'set') {
    if (args === undefined || !QUOTED_ARGS.test(args)) return undefined;
  } else if (args !== undefined && !NUMBER_ARGS.test(args)) {
    return undefined;
  }
  const argText = args === undefined ? '' : base === 'enum' || base === 'set' ? `(${args.trim()})` : `(${args.replace(/\s+/g, '')})`;
  return base + argText + (modifiers.length ? ' ' + modifiers.join(' ') : '');
}

/** The recorded kind of an index (KEY, UNIQUE, FULLTEXT or SPATIAL), or '' when none is recorded or it is not one of those. */
export function cachedIndexKind(value: string | undefined): string {
  const kind = (value ?? '').trim().toUpperCase().replace(/\s+KEY$/, '');
  return ['KEY', 'INDEX', 'UNIQUE', 'FULLTEXT', 'SPATIAL'].includes(kind) ? kind : '';
}

/** SQLite affinity rules (sqlite.org/datatype3.html §3.1) to a MySQL type, as the reconstructor does. */
export function affinityType(sqliteType: string): string {
  const t = sqliteType.toUpperCase();
  if (t.includes('INT')) return 'int';
  if (t.includes('TEXT') || t.includes('CHAR') || t.includes('CLOB')) return 'text';
  if (t.includes('BLOB') || t === '') return 'blob';
  if (t.includes('REAL') || t.includes('FLOA')) return 'float';
  if (t.includes('DOUB')) return 'double';
  return 'text';
}

function baseType(columnType: string): string {
  return (/^[a-z]+/i.exec(columnType.trim())?.[0] ?? columnType).toLowerCase();
}

const NO_DEFAULT_TYPES = /^(tiny|medium|long)?(text|blob)$|^(json|geometry|point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection|geomcollection)$/;
const DATE_TYPES = new Set(['datetime', 'date', 'time', 'timestamp', 'year']);

/**
 * An SQLite column default as a MySQL default: `{ value }` is a literal (quoted
 * later), `expression` marks CURRENT_TIMESTAMP. Null means no default.
 */
export function legacyDefault(mysqlType: string, sqliteDefault: string | null): { value: string; expression?: boolean } | null {
  if (sqliteDefault === null || sqliteDefault === '') return null;
  const base = baseType(mysqlType);
  // MySQL refuses defaults on TEXT/BLOB/JSON/geometry columns; the old driver gave TEXT columns '' by itself.
  if (NO_DEFAULT_TYPES.test(base)) return null;
  if (sqliteDefault === "''" && DATE_TYPES.has(base)) return null;
  const first = sqliteDefault[0];
  if (first === "'" || first === '"' || first === '`') {
    return { value: sqliteDefault.slice(1, -1).split(first + first).join(first) };
  }
  const upper = sqliteDefault.toUpperCase();
  if (upper === 'NULL' || upper === 'CURRENT_DATE' || upper === 'CURRENT_TIME') return null;
  if (upper === 'TRUE') return { value: '1' };
  if (upper === 'FALSE') return { value: '0' };
  if (upper === 'CURRENT_TIMESTAMP') return { value: 'CURRENT_TIMESTAMP', expression: true };
  const plain = sqliteDefault.replace(/_/g, '');
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain)) return { value: plain };
  if (/^0x[0-9a-f]+$/i.test(plain)) return { value: BigInt(plain).toString() };
  if (/^x'[0-9a-f]*'$/i.test(sqliteDefault)) return { value: Buffer.from(sqliteDefault.slice(2, -1), 'hex').toString('utf8') };
  return { value: sqliteDefault };
}

/**
 * Prefix length for one index part. The old driver never recorded prefixes.
 * TEXT/BLOB need one; long VARCHARs get 191 (as WordPress core uses) unless the
 * index is a single-column UNIQUE that fits whole, so uniqueness stays exact.
 */
export function indexPrefix(columnType: string | undefined, unique: boolean, partCount: number): number | null {
  if (!columnType) return null;
  const base = baseType(columnType);
  const length = Number(/\((\d+)/.exec(columnType)?.[1] ?? NaN);
  if (/(text|blob)$/.test(base)) return SAFE_PREFIX;
  if (/char$|binary$/.test(base)) {
    if (!Number.isFinite(length) || length <= SAFE_PREFIX) return null;
    if (unique && partCount === 1 && length <= MAX_FULL_COLUMN) return null;
    return SAFE_PREFIX;
  }
  return null;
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
      const ident = quoteSqliteIdentifier(c.name);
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
        `SELECT rowid AS __shipcove_rowid, ${select} FROM ${quoteSqliteIdentifier(table.name)} WHERE rowid > ? ORDER BY rowid LIMIT ${pageSize}`,
        [lastRowid],
      );
    } catch (error) {
      if (first) {
        // WITHOUT ROWID table: read it in one go.
        page = db.all(`SELECT ${select} FROM ${quoteSqliteIdentifier(table.name)}`);
        await emitPage(page);
        await flush();
        return total;
      }
      throw error;
    }
    first = false;
    if (page.length === 0) break;
    const lastRow = page[page.length - 1];
    lastRowid = (lastRow?.__shipcove_rowid as bigint | number | undefined) ?? lastRowid;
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
          throw new ShipcoveError(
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
