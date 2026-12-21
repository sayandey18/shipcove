/**
 * A Studio site's "Don't publish" list: rules for files and folders under
 * wp-content that a publish leaves out, on top of the site's own
 * `.deployignore` file.
 *
 * People write a rule the way they see the site: relative to wp-content, like
 * `uploads/backups/` or `*.psd`, in gitignore syntax. The engine matches
 * patterns against paths from the site folder (`wp-content/uploads/…`), so
 * toEnginePatterns() anchors every rule that names a path inside wp-content.
 */

/** At most this many rules per site. */
export const MAX_EXCLUDE_RULES = 100;
/** At most this many characters per rule. */
export const MAX_EXCLUDE_RULE_LENGTH = 300;
/** At most this many sites keep a list; the oldest go first. */
export const MAX_EXCLUDE_SITES = 200;

export interface ParsedRules {
  /** The rules that can be used, cleaned up, once each, in the order written. */
  rules: string[];
  /** Plain-words problems, one per rule that can't be used. Empty when every line is fine. */
  problems: string[];
}

/**
 * Reads the text of the "Don't publish" box: one rule per line. Blank lines
 * and lines starting with `#` are skipped. A Windows path's backslashes become
 * forward slashes, and a leading `wp-content/` is dropped, since every rule is
 * already inside wp-content.
 */
export function parseExcludeRules(text: string): ParsedRules {
  const rules: string[] = [];
  const problems: string[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) return;
    const result = cleanRule(raw);
    if ('problem' in result) problems.push(`Line ${index + 1}: ${result.problem}`);
    else if (!rules.includes(result.rule)) rules.push(result.rule);
  });
  if (rules.length > MAX_EXCLUDE_RULES) problems.push(`Keep the list to ${MAX_EXCLUDE_RULES} rules or fewer; it has ${rules.length}.`);
  return { rules, problems };
}

/** One rule, cleaned, or why it can't be used. */
export function cleanRule(input: string): { rule: string } | { problem: string } {
  let rule = input.trim();
  if (rule.length > MAX_EXCLUDE_RULE_LENGTH) return { problem: `a rule can be at most ${MAX_EXCLUDE_RULE_LENGTH} characters long.` };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(rule)) return { problem: 'a rule can’t hold control characters.' };
  const negate = rule.startsWith('!');
  if (negate) rule = rule.slice(1);
  rule = rule.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const anchored = rule.startsWith('/');
  rule = rule.replace(/^\/+/, '');
  if (/^wp-content(\/|$)/i.test(rule)) rule = rule.replace(/^wp-content\/?/i, '');
  if (/^[A-Za-z]:/.test(rule)) return { problem: 'use a path inside wp-content, like uploads/backups/, not a full path on this computer.' };
  if (!rule || rule === '/') return { problem: 'that rule would leave out the whole of wp-content.' };
  const segments = rule.replace(/\/$/, '').split('/');
  if (segments.some((s) => s === '..' || s === '.')) return { problem: 'a rule can’t use “.” or “..” to point outside wp-content.' };
  if (rule.replace(/[*?/!\s]/g, '') === '') return { problem: 'that rule would leave out the whole of wp-content.' };
  return { rule: `${negate ? '!' : ''}${anchored ? '/' : ''}${rule}` };
}

/** The wp-content folders a publish replaces. A rule naming one of them alone means that folder, not any folder of that name. */
const TOP_FOLDERS = new Set(['themes', 'plugins', 'mu-plugins', 'uploads', 'languages', 'fonts']);

/**
 * The rules as the engine's exclude patterns (gitignore syntax, relative to
 * the site folder). A rule with a slash before its end names a path inside
 * wp-content (`uploads/backups/`), so it is anchored there, and so is a rule
 * that is just one of wp-content's own folders (`uploads/`, `fonts`), so it
 * never also catches a theme's `fonts` folder. Any other bare name (`*.psd`,
 * `backups/`) matches at any depth, as in .gitignore.
 */
export function toEnginePatterns(rules: readonly string[]): string[] {
  return rules.map((rule) => {
    const negate = rule.startsWith('!');
    let body = negate ? rule.slice(1) : rule;
    const bare = body.replace(/^\/+/, '').replace(/\/$/, '');
    const anchored = body.startsWith('/') || bare.includes('/') || TOP_FOLDERS.has(bare);
    body = body.replace(/^\/+/, '');
    return `${negate ? '!' : ''}${anchored ? `/wp-content/${body}` : body}`;
  });
}

/** Rules read from disk or sent by the page: only usable ones, capped. Anything else is dropped. */
export function sanitizeRules(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const result = cleanRule(value);
    if ('rule' in result && !out.includes(result.rule)) out.push(result.rule);
    if (out.length >= MAX_EXCLUDE_RULES) break;
  }
  return out;
}
