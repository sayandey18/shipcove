import { redactSecrets } from './errors';
import type { RunKind } from '../shared/types';

/** The most a saved log may hold, in characters (the renderer keeps far fewer lines). */
export const MAX_LOG_CHARS = 8 * 1024 * 1024;

/** A file name like shipcove-publish-2026-12-21-1405.log, from when the run started (in local time). */
export function logFileName(kind: RunKind, startedAt: string): string {
  const d = new Date(startedAt);
  const when = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}`;
  return `shipcove-${kind === 'deploy' ? 'publish' : 'rollback'}-${stamp}.log`;
}

/**
 * The saved file: a few lines about this copy of Shipcove and the run (handy in
 * a bug report), then the log as shown. Secrets are scrubbed again, though the
 * lines were already scrubbed when the run sent them.
 */
export function logFileText(opts: {
  lines: string;
  kind: RunKind;
  startedAt: string;
  appVersion: string;
  platform: string;
  arch?: string;
  osVersion?: string;
  savedAt?: Date;
}): string {
  const system = [opts.osVersion ?? opts.platform, opts.arch].filter(Boolean).join(', ');
  const header = [
    `Shipcove ${opts.appVersion} activity log`,
    `${opts.kind === 'deploy' ? 'Publish' : 'Rollback'} started ${opts.startedAt}`,
    `Computer: ${system}`,
    `Saved ${(opts.savedAt ?? new Date()).toISOString()}`,
    '',
  ];
  const body = opts.lines.replace(/\r\n?/g, '\n');
  return redactSecrets(`${header.join('\n')}\n${body}${body.endsWith('\n') ? '' : '\n'}`);
}
