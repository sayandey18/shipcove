import { readFileSync } from 'node:fs';
import { ShipcoveError } from '../errors';
import type { SqlValue } from './mysql-sql';

/**
 * Read-only access to a SQLite file.
 *
 * Uses Node's built-in `node:sqlite` (Node 22.13+, unflagged; Electron 35+),
 * reading integers as BigInt so 64-bit IDs survive. When that module is not
 * available, falls back to `sql.js` (pure WebAssembly) if it is installed.
 */
export type Row = Record<string, SqlValue>;

export interface SqliteDb {
  readonly driver: 'node:sqlite' | 'sql.js';
  all(sql: string, params?: (string | number | bigint | null)[]): Row[];
  close(): void;
}

export async function openSqlite(file: string): Promise<SqliteDb> {
  const nodeDb = tryNodeSqlite(file);
  if (nodeDb) return nodeDb;
  const wasmDb = await trySqlJs(file);
  if (wasmDb) return wasmDb;
  throw new ShipcoveError(
    'DB_UNSUPPORTED',
    'No SQLite reader is available: this Node/Electron build has no node:sqlite, and sql.js is not installed.',
  );
}

function tryNodeSqlite(file: string): SqliteDb | undefined {
  let mod: typeof import('node:sqlite');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('node:sqlite') as typeof import('node:sqlite');
  } catch {
    return undefined;
  }
  const db = new mod.DatabaseSync(file, { readOnly: true });
  return {
    driver: 'node:sqlite',
    all(sql, params = []) {
      const statement = db.prepare(sql);
      statement.setReadBigInts(true);
      return statement.all(...params) as Row[];
    },
    close() {
      db.close();
    },
  };
}

async function trySqlJs(file: string): Promise<SqliteDb | undefined> {
  let init: (config?: unknown) => Promise<{ Database: new (data: Uint8Array) => SqlJsDatabase }>;
  try {
    const moduleName = 'sql.js';
    // Optional dependency: resolved at run time only.
    const loaded = (await import(moduleName)) as { default: typeof init };
    init = loaded.default;
  } catch {
    return undefined;
  }
  const SQL = await init();
  const db = new SQL.Database(readFileSync(file));
  return {
    driver: 'sql.js',
    all(sql, params = []) {
      const statement = db.prepare(sql);
      try {
        statement.bind(params.map((p) => (typeof p === 'bigint' ? Number(p) : p)));
        const rows: Row[] = [];
        while (statement.step()) rows.push(statement.getAsObject() as Row);
        return rows;
      } finally {
        statement.free();
      }
    },
    close() {
      db.close();
    },
  };
}

interface SqlJsDatabase {
  prepare(sql: string): {
    bind(values: unknown[]): void;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): void;
  };
  close(): void;
}
