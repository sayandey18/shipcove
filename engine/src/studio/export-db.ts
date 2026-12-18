import { existsSync, statSync } from 'node:fs';
import { ShipcoveError } from '../errors';
import { convertSqliteToMysql } from '../db/sqlite-to-mysql';
import { locateStudioCli, runStudioCli, type LocateCliOptions, type StudioCli } from './cli';

/**
 * Producing a MySQL dump of a Studio site's SQLite database.
 *
 * Preferred: Studio's own `studio export <file>.sql --mode db --path <site>`.
 * In Studio 2.x this runs WP-CLI with the SQLite Database Integration's
 * `wp sqlite export --enable-ast-driver` (apps/cli/lib/import-export/export/
 * export-database.ts), which writes a mysqldump-style file: DROP/CREATE TABLE
 * with the original MySQL column types and keys, and INSERT statements.
 *
 * Fallback: our own converter (../db/sqlite-to-mysql.ts), used only when the
 * Studio CLI can't be found, or when the caller asks for it explicitly.
 */

export type DbExportStrategy = 'auto' | 'studio-cli' | 'converter';

export interface ExportDbOptions {
  sitePath: string;
  sqliteFile: string | undefined;
  tablePrefix: string;
  outFile: string;
  strategy?: DbExportStrategy;
  cli?: LocateCliOptions;
  signal?: AbortSignal;
  timeoutMs?: number;
  log?: (level: 'info' | 'warn' | 'debug', message: string) => void;
}

export interface ExportDbResult {
  method: 'studio-cli' | 'converter';
  detail: string;
}

export async function exportDatabase(options: ExportDbOptions): Promise<ExportDbResult> {
  const strategy = options.strategy ?? 'auto';
  const log = options.log ?? (() => undefined);

  if (strategy !== 'converter') {
    let cli: StudioCli | undefined;
    try {
      cli = locateStudioCli(options.cli);
    } catch (error) {
      if (strategy === 'studio-cli') throw error;
      log('warn', `${(error as Error).message} Using Shipcove's built-in SQLite converter instead.`);
    }
    if (cli) {
      log('info', `Exporting the database with WordPress Studio's CLI (${cli.foundVia}).`);
      const result = await runStudioCli(cli, ['export', options.outFile, '--mode', 'db', '--path', options.sitePath], {
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        cwd: options.sitePath,
        onLine: (line) => log('debug', `studio: ${line}`),
      });
      const produced = existsSync(options.outFile) && statSync(options.outFile).size > 0;
      if (result.exitCode !== 0 || !produced) {
        const tail = lastLines(`${result.stderr}\n${result.stdout}`, 6);
        throw new ShipcoveError(
          'EXPORT_FAILED',
          `WordPress Studio's export failed (exit code ${result.exitCode}${produced ? '' : ', no file written'}). ${tail}`.trim(),
          { details: { exitCode: result.exitCode } },
        );
      }
      return { method: 'studio-cli', detail: `studio export --mode db (${cli.foundVia})` };
    }
  }

  if (!options.sqliteFile) {
    throw new ShipcoveError('DB_UNSUPPORTED', 'This site has no SQLite database file to convert.');
  }
  log('info', 'Converting the SQLite database to MySQL with the built-in converter.');
  const converted = await convertSqliteToMysql({
    sqliteFile: options.sqliteFile,
    outFile: options.outFile,
    tablePrefix: options.tablePrefix,
    signal: options.signal,
    onWarning: (message) => log('warn', message),
  });
  return {
    method: 'converter',
    detail: `built-in converter (${converted.reader}, SQLite integration ${converted.driverVersion ?? 'unknown'}, ${converted.tables.length} tables)`,
  };
}

function lastLines(text: string, count: number): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-count)
    .join(' | ');
}
