import type { RunOutcome, RunStarted } from '../shared/types';

/** The words of the desktop notification shown when a publish or rollback ends. */
export interface RunNotice {
  title: string;
  body: string;
}

/**
 * What to tell someone who isn't looking at Shipcove when a run ends, or null
 * when there's nothing to tell. A cancelled run was stopped by the person, so it
 * gets no notification.
 */
export function runNotice(info: RunStarted, outcome: RunOutcome, targetName?: string): RunNotice | null {
  const where = targetName?.trim() ? targetName.trim() : 'your live site';
  if (outcome.status === 'cancelled') return null;
  if (outcome.status === 'succeeded') {
    return info.kind === 'deploy'
      ? { title: 'Publish finished', body: `Your Studio site is now live on ${where}.` }
      : { title: 'Rollback finished', body: `${capitalize(where)} is back to how it was before that publish.` };
  }
  const what = info.kind === 'deploy' ? 'Publish' : 'Rollback';
  const reason = outcome.error.message.trim();
  return {
    title: `${what} failed`,
    body: `${what} to ${where} didn't finish${reason ? `: ${clip(reason)}` : '.'} Open Shipcove for the details.`,
  };
}

/**
 * Whether to show the notification: only when the person asked for them and
 * Shipcove isn't the window in front, since the screen already says how it ended.
 */
export function shouldNotify(opts: { enabled: boolean; supported: boolean; windowInFront: boolean }): boolean {
  return opts.enabled && opts.supported && !opts.windowInFront;
}

const MAX_REASON = 140;

function clip(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ');
  const cut = oneLine.length > MAX_REASON ? `${oneLine.slice(0, MAX_REASON - 1)}…` : oneLine;
  return /[.!?…]$/.test(cut) ? cut : `${cut}.`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
