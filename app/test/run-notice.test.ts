import { describe, expect, it } from 'vitest';
import { RunManager } from '../src/main/run-manager';
import { runNotice, shouldNotify } from '../src/main/run-notice';
import { AppError } from '../src/main/errors';
import { DEFAULT_PREFERENCES, parsePreferenceChange, sanitizePreferences } from '../src/shared/preferences';
import type { RunMessage, RunOutcome, RunStarted } from '../src/shared/types';

const deploy: RunStarted = { runId: 'r1', kind: 'deploy', targetId: 't1', siteId: 's1', startedAt: '2026-12-21T10:00:00Z' };
const rollback: RunStarted = { runId: 'r2', kind: 'rollback', targetId: 't1', startedAt: '2026-12-21T10:00:00Z' };
const at = '2026-12-21T10:05:00Z';
const ok: RunOutcome = { status: 'succeeded', finishedAt: at };

describe('desktop notification when a run ends', () => {
  it('says a publish or rollback finished, naming the target host', () => {
    expect(runNotice(deploy, ok, 'Shop')).toEqual({ title: 'Publish finished', body: 'Your Studio site is now live on Shop.' });
    expect(runNotice(rollback, ok, 'Shop')).toEqual({ title: 'Rollback finished', body: 'Shop is back to how it was before that publish.' });
  });

  it('falls back to "your live site" when the target has no name', () => {
    expect(runNotice(deploy, ok)?.body).toBe('Your Studio site is now live on your live site.');
    expect(runNotice(rollback, ok, '  ')?.body).toBe('Your live site is back to how it was before that publish.');
  });

  it('says a run failed, with a short one-line reason', () => {
    const failed: RunOutcome = { status: 'failed', finishedAt: at, error: { code: 'BUSY', message: 'Another deployment is in progress.\nLet it finish' } };
    expect(runNotice(deploy, failed, 'Shop')).toEqual({
      title: 'Publish failed',
      body: "Publish to Shop didn't finish: Another deployment is in progress. Let it finish. Open Shipcove for the details.",
    });
    const long: RunOutcome = { status: 'failed', finishedAt: at, error: { code: 'X', message: 'x'.repeat(500) } };
    expect(runNotice(rollback, long)!.body.length).toBeLessThan(250);
    expect(runNotice(rollback, long)!.title).toBe('Rollback failed');
  });

  it('stays quiet for a run the person cancelled', () => {
    expect(runNotice(deploy, { status: 'cancelled', finishedAt: at }, 'Shop')).toBeNull();
  });

  it('shows only when turned on, supported, and Shipcove is not in front', () => {
    expect(shouldNotify({ enabled: true, supported: true, windowInFront: false })).toBe(true);
    expect(shouldNotify({ enabled: true, supported: true, windowInFront: true })).toBe(false);
    expect(shouldNotify({ enabled: false, supported: true, windowInFront: false })).toBe(false);
    expect(shouldNotify({ enabled: true, supported: false, windowInFront: false })).toBe(false);
  });

  it('is on by default and can be switched off in Settings', () => {
    expect(DEFAULT_PREFERENCES.notifyWhenDone).toBe(true);
    expect(sanitizePreferences({ notifyWhenDone: false }).notifyWhenDone).toBe(false);
    expect(sanitizePreferences({ notifyWhenDone: 'no' }).notifyWhenDone).toBe(true);
    expect(parsePreferenceChange({ notifyWhenDone: false })).toEqual({ notifyWhenDone: false });
    expect(parsePreferenceChange({ notifyWhenDone: 'off' })).toBeNull();
  });
});

describe('RunManager reports how a run ended', () => {
  it('calls finished after the renderer was told, with the outcome', async () => {
    const order: string[] = [];
    const seen: Array<[RunStarted, RunOutcome]> = [];
    const runs = new RunManager((m: RunMessage) => order.push(`send ${m.kind}`), {
      finished: (info, outcome) => {
        order.push('finished');
        seen.push([info, outcome]);
      },
    });
    const started = runs.start('deploy', 't1', 's1', async () => ({ deploymentId: 'd1' }));
    expect(await runs.whenIdle(1000)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(order.at(-1)).toBe('finished');
    expect(order.at(-2)).toBe('send finished');
    expect(seen[0]![0].runId).toBe(started.runId);
    expect(seen[0]![1]).toMatchObject({ status: 'succeeded', deploymentId: 'd1' });
  });

  it('reports a failure, and a throwing listener changes nothing', async () => {
    const messages: RunMessage[] = [];
    const runs = new RunManager((m) => messages.push(m), {
      finished: () => {
        throw new Error('listener broke');
      },
    });
    runs.start('rollback', 't1', undefined, async () => {
      throw new AppError('BUSY', 'Busy.');
    });
    expect(await runs.whenIdle(1000)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(messages.at(-1)).toMatchObject({ kind: 'finished', outcome: { status: 'failed', error: { code: 'BUSY' } } });
    expect(runs.current()).toBeNull();
  });
});
