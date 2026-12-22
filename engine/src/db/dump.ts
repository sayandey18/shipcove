import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { ShipcoveError, throwIfAborted } from '../errors';

/**
 * Checks a MySQL dump against the SQL subset the receiver accepts
 * (docs/PROTOCOL.md §5) and writes a cleaned copy that holds only the
 * statements the receiver will run.
 *
 * The file is processed as bytes (latin1 in, latin1 out), so whatever bytes
 * are inside string literals pass through unchanged. Every byte that carries
 * meaning for the splitter (quotes, backslash, semicolon, comment markers)
 * is ASCII, so this is exact for UTF-8 input.
 *
 * Session statements (SET …, conditional comments, LOCK TABLES …) are
 * dropped: the receiver sets its own session and ignores them anyway, and
 * dropping them means a `SET @x=@@y` line in a tool's output can never make
 * the import fail.
 */

export interface DumpCheckOptions {
  input: string;
  output: string;
  tablePrefix: string;
  /** Largest single statement allowed. Default 16 MiB (PROTOCOL.md §4.4). */
  maxStatementBytes?: number;
  signal?: AbortSignal;
  onProgress?: (bytesRead: number) => void;
}

export interface DumpCheckResult {
  sha256: string;
  bytes: number;
  statements: number;
  dropped: { kind: string; count: number }[];
  tables: string[];
  insertStatements: number;
  largestStatementBytes: number;
  warnings: string[];
}

/** Splits SQL text into statements. Feed it text as it arrives; it calls back per statement. */
export class SqlStatementSplitter {
  private buffer = '';
  private statement = '';
  private state: 'normal' | 'single' | 'double' | 'backtick' | 'line-comment' | 'block-comment' = 'normal';
  private conditional = false;

  constructor(private readonly onStatement: (sql: string) => void) {}

  push(text: string): void {
    this.buffer += text;
    this.scan(false);
  }

  end(): void {
    this.scan(true);
    const rest = this.statement.trim();
    if (this.state === 'single' || this.state === 'double' || this.state === 'backtick') {
      throw new ShipcoveError('DUMP_INVALID', 'The SQL dump ends inside a quoted string.');
    }
    if (this.state === 'block-comment') {
      throw new ShipcoveError('DUMP_INVALID', 'The SQL dump ends inside a /* comment */.');
    }
    if (rest) {
      throw new ShipcoveError('DUMP_INVALID', `The SQL dump ends with a statement that has no closing semicolon: ${excerpt(rest)}`);
    }
  }

  private scan(final: boolean): void {
    const s = this.buffer;
    let i = 0;
    const n = s.length;
    // Leave the last 2 chars for the next chunk unless final, so 2-char tokens never split.
    const limit = final ? n : n - 2;
    let start = 0;
    const append = (to: number) => {
      this.statement += s.slice(start, to);
    };
    while (i < limit) {
      const ch = s[i]!;
      switch (this.state) {
        case 'normal': {
          const next = s[i + 1];
          if (ch === "'") this.state = 'single';
          else if (ch === '"') this.state = 'double';
          else if (ch === '`') this.state = 'backtick';
          else if (ch === '#' || (ch === '-' && next === '-' && /[\s]/.test(s[i + 2] ?? ' '))) {
            append(i);
            this.state = 'line-comment';
          } else if (ch === '/' && next === '*') {
            if (s[i + 2] === '!') {
              // MySQL conditional comment (/*!40101 … */): it is code, part of the statement.
              this.conditional = true;
              i += 3;
              continue;
            }
            append(i);
            this.state = 'block-comment';
            i += 2;
            continue;
          } else if (ch === '*' && next === '/' && this.conditional) {
            this.conditional = false;
            i += 2;
            continue;
          } else if (ch === ';') {
            append(i);
            const sql = this.statement.trim();
            this.statement = '';
            start = i + 1;
            if (sql) this.onStatement(sql);
          }
          break;
        }
        case 'single':
        case 'double':
        case 'backtick': {
          const quote = this.state === 'single' ? "'" : this.state === 'double' ? '"' : '`';
          if (ch === '\\' && this.state !== 'backtick') {
            i += 2; // skip the escaped character (limit keeps it inside the buffer)
            continue;
          }
          if (ch === quote) {
            if (s[i + 1] === quote) {
              i += 2; // doubled quote
              continue;
            }
            this.state = 'normal';
          }
          break;
        }
        case 'line-comment':
          if (ch === '\n') {
            this.state = 'normal';
            start = i + 1;
          }
          break;
        case 'block-comment':
          if (ch === '*' && s[i + 1] === '/') {
            this.state = 'normal';
            i += 2;
            start = i;
            this.statement += ' ';
            continue;
          }
          break;
      }
      i++;
    }
    if (this.state === 'normal' || this.state === 'single' || this.state === 'double' || this.state === 'backtick') {
      append(i);
    }
    this.buffer = s.slice(i);
  }
}

type Classified =
  | { action: 'keep'; kind: 'create' | 'drop' | 'insert'; tables: string[] }
  | { action: 'drop'; kind: string };

const IGNORED: [RegExp, string][] = [
  [/^\/\*!\d*/, 'conditional comment'],
  [/^LOCK\s+TABLES\b/i, 'LOCK TABLES'],
  [/^UNLOCK\s+TABLES\b/i, 'UNLOCK TABLES'],
  [/^ALTER\s+TABLE\s+`[^`]+`\s+(DISABLE|ENABLE)\s+KEYS$/i, 'ALTER TABLE … KEYS'],
  [/^(START\s+TRANSACTION|BEGIN|COMMIT)\b/i, 'transaction control'],
];

export function classifyStatement(sql: string, prefix: string): Classified {
  const head = sql.slice(0, 200);
  for (const [re, kind] of IGNORED) if (re.test(head)) return { action: 'drop', kind };

  if (/^SET\s/i.test(head)) {
    if (/^SET\s+(GLOBAL|PERSIST|PERSIST_ONLY|PASSWORD|ROLE|DEFAULT\s+ROLE|@@GLOBAL)\b/i.test(head)) {
      throw new ShipcoveError('DUMP_INVALID', `The dump contains a statement that changes server settings: ${excerpt(sql)}`);
    }
    return { action: 'drop', kind: 'SET' };
  }

  const drop = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?/i.exec(head);
  const dropped = drop ? parseQuotedNameList(sql.slice(drop[0].length)) : undefined;
  if (dropped) {
    return { action: 'keep', kind: 'drop', tables: checkTables(dropped, prefix, sql) };
  }

  let m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(`(?:[^`]|``)+`)\s*\(/i.exec(head);
  if (m?.[1]) {
    const tables = checkTables([unquote(m[1])], prefix, sql);
    const options = sql.slice(sql.lastIndexOf(')') + 1);
    const engine = /ENGINE\s*=\s*(\w+)/i.exec(options)?.[1];
    if (engine && !/^(InnoDB|MyISAM|Aria)$/i.test(engine)) {
      throw new ShipcoveError('DUMP_INVALID', `Table ${tables[0]} uses the ${engine} engine, which the receiver does not accept.`);
    }
    if (/\b(DATA|INDEX)\s+DIRECTORY\b|\bCONNECTION\s*=/i.test(options)) {
      throw new ShipcoveError('DUMP_INVALID', `Table ${tables[0]} has storage options the receiver does not accept.`);
    }
    return { action: 'keep', kind: 'create', tables };
  }
  if (/^CREATE\s+TABLE\b/i.test(head)) {
    throw new ShipcoveError('DUMP_INVALID', `Unsupported CREATE TABLE form: ${excerpt(sql)}`);
  }

  m = /^(?:INSERT(?:\s+IGNORE)?|REPLACE)\s+INTO\s+(`(?:[^`]|``)+`)/i.exec(head);
  if (m?.[1]) {
    const tables = checkTables([unquote(m[1])], prefix, sql);
    if (/^\S+(?:\s+IGNORE)?\s+INTO\s+`(?:[^`]|``)+`\s*(?:\([^)]*\)\s*)?SELECT\b/i.test(head)) {
      throw new ShipcoveError('DUMP_INVALID', `INSERT … SELECT is not accepted: ${excerpt(sql)}`);
    }
    return { action: 'keep', kind: 'insert', tables };
  }

  throw new ShipcoveError('DUMP_INVALID', `The dump contains a statement the receiver does not accept: ${excerpt(sql)}`);
}

/**
 * Reads a list of backtick-quoted table names separated by commas, such as
 * "`wp_a`, `wp_b`" (a doubled backtick is a backtick inside a name). Returns
 * undefined for anything else. This is a single pass over the text on
 * purpose: the regular expression it replaces could take exponential time
 * on some names.
 */
function parseQuotedNameList(text: string): string[] | undefined {
  const names: string[] = [];
  let i = 0;
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text.charAt(i))) i++;
  };
  for (;;) {
    if (text.charAt(i) !== '`') return undefined;
    i++;
    let name = '';
    for (;;) {
      if (i >= text.length) return undefined;
      const c = text.charAt(i);
      if (c === '`') {
        if (text.charAt(i + 1) !== '`') break;
        name += '`';
        i += 2;
      } else {
        name += c;
        i++;
      }
    }
    i++;
    if (name === '') return undefined;
    names.push(name);
    skipSpace();
    if (i >= text.length) return names;
    if (text.charAt(i) !== ',') return undefined;
    i++;
    skipSpace();
  }
}

function unquote(identifier: string): string {
  return identifier.slice(1, -1).replace(/``/g, '`');
}

function checkTables(tables: string[], prefix: string, sql: string): string[] {
  for (const table of tables) {
    if (!table.startsWith(prefix)) {
      throw new ShipcoveError(
        'DUMP_INVALID',
        `Table ${table} does not start with the site's table prefix "${prefix}": ${excerpt(sql)}`,
      );
    }
  }
  return tables;
}

function excerpt(sql: string): string {
  const flat = sql.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
}

export async function checkAndCleanDump(options: DumpCheckOptions): Promise<DumpCheckResult> {
  const maxStatement = options.maxStatementBytes ?? 16 * 1024 * 1024;
  const hash = createHash('sha256');
  const out = createWriteStream(options.output);
  const dropped = new Map<string, number>();
  const tables = new Set<string>();
  const warnings: string[] = [];
  let bytes = 0;
  let statements = 0;
  let inserts = 0;
  let largest = 0;
  const queue: string[] = [];
  let failure: unknown;

  const splitter = new SqlStatementSplitter((sql) => {
    if (failure) return;
    try {
      // latin1: one char per byte.
      if (sql.length > maxStatement) {
        throw new ShipcoveError(
          'DUMP_INVALID',
          `A statement in the dump is ${sql.length} bytes, over the ${maxStatement}-byte limit: ${excerpt(sql)}`,
        );
      }
      const result = classifyStatement(sql, options.tablePrefix);
      if (result.action === 'drop') {
        dropped.set(result.kind, (dropped.get(result.kind) ?? 0) + 1);
        return;
      }
      if (result.kind === 'create') for (const t of result.tables) tables.add(t);
      if (result.kind === 'insert') inserts++;
      largest = Math.max(largest, sql.length);
      statements++;
      queue.push(sql + ';\n');
    } catch (error) {
      failure = error;
    }
  });

  /** Writes every statement the splitter has queued, in order, honouring backpressure. */
  const writeQueued = async () => {
    for (const text of queue.splice(0)) {
      const buf = Buffer.from(text, 'latin1');
      hash.update(buf);
      bytes += buf.length;
      if (!out.write(buf)) await once(out, 'drain');
    }
  };

  let read = 0;
  const input = createReadStream(options.input, { encoding: 'latin1', highWaterMark: 1024 * 1024 });
  try {
    for await (const chunk of input as AsyncIterable<string>) {
      throwIfAborted(options.signal);
      read += chunk.length;
      splitter.push(chunk);
      if (failure) throw failure;
      await writeQueued();
      options.onProgress?.(read);
    }
    splitter.end();
    if (failure) throw failure;
    await writeQueued();
  } catch (error) {
    input.destroy();
    out.destroy();
    throw error;
  }
  out.end();
  await once(out, 'finish');

  if (tables.size === 0) {
    throw new ShipcoveError('DUMP_INVALID', 'The database dump creates no tables.');
  }
  for (const core of ['options', 'posts', 'users']) {
    if (!tables.has(options.tablePrefix + core)) {
      warnings.push(`The dump has no ${options.tablePrefix}${core} table.`);
    }
  }
  if (!tables.has(options.tablePrefix + 'options')) {
    throw new ShipcoveError('DUMP_INVALID', `The dump has no ${options.tablePrefix}options table, so it is not a complete WordPress database.`);
  }

  return {
    sha256: hash.digest('hex'),
    bytes,
    statements,
    dropped: [...dropped].map(([kind, count]) => ({ kind, count })),
    tables: [...tables].sort(),
    insertStatements: inserts,
    largestStatementBytes: largest,
    warnings,
  };
}
