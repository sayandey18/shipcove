import { readFile } from 'node:fs/promises';

/**
 * Reads a few values out of wp-config.php without running PHP. We only need
 * literal values (table prefix, SQLite file overrides). Anything computed at
 * run time (a define() whose value is an expression) is reported as unknown
 * rather than guessed.
 */
export interface WpConfigInfo {
  tablePrefix: string | undefined;
  /** Literal string defines, e.g. DB_FILE, DB_DIR, DB_NAME, WP_HOME. */
  defines: Record<string, string>;
}

const PREFIX_RE = /^\s*\$table_prefix\s*=\s*(['"])([A-Za-z0-9_]*)\1\s*;/m;
// define( 'NAME', 'value' ) with a single- or double-quoted literal value.
const DEFINE_RE = /define\s*\(\s*(['"])([A-Z0-9_]+)\1\s*,\s*(['"])((?:\\.|(?!\3).)*)\3\s*\)/g;

export function parseWpConfig(source: string): WpConfigInfo {
  const code = stripPhpComments(source);
  const prefixMatch = PREFIX_RE.exec(code);
  const defines: Record<string, string> = {};
  for (const match of code.matchAll(DEFINE_RE)) {
    const name = match[2];
    const raw = match[4];
    if (name === undefined || raw === undefined) continue;
    // The first definition wins in PHP (later define() calls are ignored with a notice).
    if (!(name in defines)) defines[name] = raw.replace(/\\(['"\\])/g, '$1');
  }
  return { tablePrefix: prefixMatch?.[2], defines };
}

export async function readWpConfig(file: string): Promise<WpConfigInfo> {
  return parseWpConfig(await readFile(file, 'utf8'));
}

/** Removes PHP comments so commented-out defines are ignored. Strings are kept intact. */
export function stripPhpComments(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      while (j < n && source[j] !== quote) {
        if (source[j] === '\\') j++;
        j++;
      }
      out += source.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
    } else if ((ch === '/' && next === '/') || ch === '#') {
      const end = source.indexOf('\n', i);
      i = end === -1 ? n : end;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}
