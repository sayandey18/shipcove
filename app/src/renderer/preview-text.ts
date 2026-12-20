import { formatBytes } from './format';
import type { PublishPreview as Preview } from '../shared/types';

/** Left-out entries with the same reason, for the "Left out" list. */
export interface SkippedGroup {
  reason: string;
  warn: boolean;
  paths: string[];
}

/** Groups left-out entries by reason: the ones worth a warning first, then the largest groups. */
export function groupSkipped(skipped: Preview['skipped']): SkippedGroup[] {
  const groups = new Map<string, SkippedGroup>();
  for (const s of skipped) {
    const g = groups.get(s.reason) ?? { reason: s.reason, warn: false, paths: [] };
    g.warn ||= s.warn;
    g.paths.push(s.path);
    groups.set(s.reason, g);
  }
  return [...groups.values()].sort((a, b) => Number(b.warn) - Number(a.warn) || b.paths.length - a.paths.length || a.reason.localeCompare(b.reason));
}

/** "1,234 files (45.6 MB before compression) and 12 database tables". */
export function previewSummary(p: Preview): string {
  const files = `${p.files.count.toLocaleString('en-US')} ${p.files.count === 1 ? 'file' : 'files'}`;
  const tables = `${p.database.tables} database ${p.database.tables === 1 ? 'table' : 'tables'}`;
  return `${files} (${formatBytes(p.files.bytes)} before compression) and ${tables}`;
}
