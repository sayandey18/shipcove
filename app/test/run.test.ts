import { describe, expect, it } from 'vitest';
import { initialRunState, MAX_LOG_LINES, PLANNED_STEPS, runReducer, type RunState } from '../src/renderer/state/run';
import type { RunMessage } from '../src/shared/types';

const info = { runId: 'r1', kind: 'deploy' as const, targetId: 't1', siteId: 's1', startedAt: '2026-12-14T10:00:00Z' };
const started = (): RunState => runReducer(initialRunState, { type: 'started', info, sourceLabel: 'Site', targetLabel: 'https://example.com' });
type WithoutRunId<T> = T extends unknown ? Omit<T, 'runId'> : never;
const msg = (m: WithoutRunId<RunMessage>, runId = 'r1') => ({ type: 'message' as const, message: { ...m, runId } as RunMessage });

describe('runReducer', () => {
  it('starts with the planned steps pending', () => {
    const s = started();
    expect(s.current?.steps.map((x) => x.id)).toEqual(PLANNED_STEPS.deploy);
    expect(s.current?.steps.every((x) => x.status === 'pending')).toBe(true);
  });

  it('applies step, progress and log events', () => {
    let s = started();
    s = runReducer(s, msg({ kind: 'event', event: { type: 'step', step: 'upload', status: 'running' } }));
    s = runReducer(s, msg({ kind: 'event', event: { type: 'progress', step: 'upload', current: 5, total: 10, unit: 'bytes' } }));
    s = runReducer(s, msg({ kind: 'event', event: { type: 'log', level: 'warning', message: 'slow', at: 'now' } }));
    expect(s.current?.steps.find((x) => x.id === 'upload')?.status).toBe('running');
    expect(s.current?.progress).toEqual({ step: 'upload', current: 5, total: 10, unit: 'bytes' });
    expect(s.current?.logs[0]).toMatchObject({ level: 'warn', message: 'slow' });
    s = runReducer(s, msg({ kind: 'event', event: { type: 'step', step: 'upload', status: 'done' } }));
    expect(s.current?.progress).toBeUndefined();
  });

  it('adds steps the engine reports that were not planned', () => {
    const s = runReducer(started(), msg({ kind: 'event', event: { type: 'step', step: 'verify_site', status: 'running' } }));
    expect(s.current?.steps.at(-1)).toMatchObject({ id: 'verify_site', label: 'Verify site', status: 'running' });
  });

  it('ignores messages for other runs', () => {
    const s = started();
    expect(runReducer(s, msg({ kind: 'event', event: { type: 'step', step: 'upload', status: 'running' } }, 'other'))).toBe(s);
  });

  it('marks a failed run honestly: running step failed, the rest skipped', () => {
    let s = runReducer(started(), msg({ kind: 'event', event: { type: 'step', step: 'export', status: 'done' } }));
    s = runReducer(s, msg({ kind: 'event', event: { type: 'step', step: 'package', status: 'running' } }));
    s = runReducer(s, msg({ kind: 'finished', outcome: { status: 'failed', error: { code: 'X', message: 'boom' }, finishedAt: 'now' } }));
    const byId = Object.fromEntries(s.current!.steps.map((x) => [x.id, x.status]));
    expect(byId.export).toBe('done');
    expect(byId.package).toBe('failed');
    expect(byId.upload).toBe('skipped');
    expect(s.current?.outcome?.status).toBe('failed');
  });

  it('leaves unreported steps pending on success rather than inventing them', () => {
    const s = runReducer(started(), msg({ kind: 'finished', outcome: { status: 'succeeded', finishedAt: 'now' } }));
    expect(s.current?.steps.every((x) => x.status === 'pending')).toBe(true);
  });

  it('ignores events after the run finished and only dismisses finished runs', () => {
    let s = started();
    expect(runReducer(s, { type: 'dismissed' })).toBe(s);
    s = runReducer(s, msg({ kind: 'finished', outcome: { status: 'cancelled', finishedAt: 'now' } }));
    expect(runReducer(s, msg({ kind: 'event', event: { type: 'log', level: 'info', message: 'late', at: 'now' } }))).toBe(s);
    expect(runReducer(s, { type: 'dismissed' }).current).toBeNull();
  });

  it('caps the log', () => {
    let s = started();
    for (let i = 0; i < MAX_LOG_LINES + 10; i++) s = runReducer(s, msg({ kind: 'event', event: { type: 'log', level: 'info', message: `${i}`, at: 'now' } }));
    expect(s.current?.logs).toHaveLength(MAX_LOG_LINES);
    expect(s.current?.logs[0]?.message).toBe('10');
  });

  it('records engine errors in the log and the error list', () => {
    const s = runReducer(started(), msg({ kind: 'event', event: { type: 'error', code: 'wpship_busy', message: 'Busy', hint: 'Wait' } }));
    expect(s.current?.errors).toEqual([{ code: 'wpship_busy', message: 'Busy', hint: 'Wait' }]);
    expect(s.current?.logs.at(-1)?.level).toBe('error');
  });
});
