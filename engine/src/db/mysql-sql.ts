/**
 * Helpers for writing MySQL dump text safely.
 *
 * Strings are escaped the way mysql_real_escape_string() does. The dump sets
 * SQL_MODE without NO_BACKSLASH_ESCAPES, so backslash escapes are honoured
 * when the receiver imports it.
 */

export function quoteIdentifier(name: string): string {
  if (name.includes('\u0000')) throw new Error(`Invalid identifier: ${JSON.stringify(name)}`);
  return '`' + name.replace(/`/g, '``') + '`';
}

const ESCAPES: Record<string, string> = {
  '\u0000': '\\0',
  '\n': '\\n',
  '\r': '\\r',
  '\\': '\\\\',
  "'": "\\'",
  '"': '\\"',
  '\u001a': '\\Z',
};

export function escapeString(value: string): string {
  return value.replace(/[\u0000\n\r\\'"\u001a]/g, (ch) => ESCAPES[ch] ?? ch);
}

export function quoteString(value: string): string {
  return `'${escapeString(value)}'`;
}

export type SqlValue = null | number | bigint | string | Uint8Array | boolean;

/** Formats one value for an INSERT statement. */
export function formatValue(value: SqlValue | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return Number.isInteger(value) ? value.toFixed(0) : formatFloat(value);
    // MySQL has no NaN or infinity. Writing NULL would silently change data, so refuse.
    throw new Error(`Cannot represent ${value} in MySQL`);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value instanceof Uint8Array) return value.length === 0 ? "''" : `X'${Buffer.from(value).toString('hex')}'`;
  return quoteString(value);
}

function formatFloat(value: number): string {
  // Shortest round-trip representation, never in a form MySQL can't parse.
  const text = String(value);
  return /e/i.test(text) ? value.toExponential() : text;
}
