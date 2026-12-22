import { describe, expect, it } from 'vitest';
import { canChooseSite, initialRunState, MAX_LOG_LINES, PLANNED_STEPS, plannedSteps, pullBlockedReason, runReducer, siteLockReason, type RunState } from '../src/renderer/state/run';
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

  it('plans only the server steps when finishing a job left unfinished', () => {
    const resumed = runReducer(initialRunState, {
      type: 'started',
      info: { runId: 'r2', kind: 'deploy', targetId: 't1', startedAt: info.startedAt, resumes: '01jf0000000000000000000000' },
      targetLabel: 'https://example.com',
    });
    expect(resumed.current?.steps.map((x) => x.id)).toEqual(['preflight', 'extract', 'db_import', 'db_prepare', 'db_replace', 'backup_db', 'swap', 'cleanup']);
    expect(plannedSteps({ kind: 'rollback', resumes: 'x' })).toEqual(PLANNED_STEPS.rollback);
  });

  it('plans no database step for a files-only publish or its rollback', () => {
    expect(plannedSteps({ kind: 'deploy', scope: 'files' })).toEqual(['export', 'package', 'upload', 'preflight', 'extract', 'swap', 'cleanup']);
    expect(plannedSteps({ kind: 'rollback', scope: 'files' })).toEqual(['preflight', 'swap', 'cleanup']);
    expect(plannedSteps({ kind: 'deploy', scope: 'files', resumes: 'x' })).toEqual(['preflight', 'extract', 'swap', 'cleanup']);
    // A database-only publish runs every step; extract unpacks database.sql.
    expect(plannedSteps({ kind: 'deploy', scope: 'database' })).toEqual(PLANNED_STEPS.deploy);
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
    const s = runReducer(started(), msg({ kind: 'event', event: { type: 'error', code: 'shipcove_busy', message: 'Busy', hint: 'Wait' } }));
    expect(s.current?.errors).toEqual([{ code: 'shipcove_busy', message: 'Busy', hint: 'Wait' }]);
    expect(s.current?.logs.at(-1)?.level).toBe('error');
  });
});

describe('choosing a site while a run is going', () => {
  it('lets any site be chosen when nothing is running', () => {
    expect(canChooseSite(null, 's1', 's2')).toBe(true);
    expect(canChooseSite(null, null, 's2')).toBe(true);
    expect(siteLockReason(null)).toBeNull();
  });

  it('keeps the site being published while the publish runs', () => {
    const run = started().current;
    expect(canChooseSite(run, 's1', 's2')).toBe(false);
    expect(canChooseSite(run, 's1', null)).toBe(false);
    expect(canChooseSite(run, 's1', 's1')).toBe(true);
    expect(siteLockReason(run)).toBe('You can switch sites when the publish finishes');
  });

  it('names a rollback when a rollback is running', () => {
    const run = runReducer(initialRunState, { type: 'started', info: { ...info, kind: 'rollback' }, targetLabel: 'https://example.com' }).current;
    expect(canChooseSite(run, 's1', 's2')).toBe(false);
    expect(siteLockReason(run)).toBe('You can switch sites when the rollback finishes');
  });

  it('frees the choice once the run has an outcome', () => {
    const s = runReducer(started(), msg({ kind: 'finished', outcome: { status: 'succeeded', finishedAt: 'now' } }));
    expect(s.current?.outcome?.status).toBe('succeeded');
    expect(canChooseSite(s.current, 's1', 's2')).toBe(true);
    expect(siteLockReason(s.current)).toBeNull();
  });
});

describe('pulling into a Studio site', () => {
  const started = (kind: 'deploy' | 'pull', siteId = 'a') => runReducer(initialRunState, { type: 'started', info: { runId: 'r', kind, siteId, targetId: 't', startedAt: 'now' }, targetLabel: 'https://example.com' }).current;
  it('plans the six pull steps', () => {
    expect(plannedSteps({ kind: 'pull' })).toEqual(['pull_check', 'pull_export', 'pull_download', 'pull_unpack', 'pull_backup', 'pull_import']);
  });
  it('needs a SQLite site and no other run, but reopens a running pull into the same site', () => {
    expect(pullBlockedReason({ id: 'a', database: 'mysql' }, null)).toMatch(/SQLite/);
    expect(pullBlockedReason({ id: 'a', database: 'sqlite' }, null)).toBeNull();
    expect(pullBlockedReason({ id: 'a', database: 'sqlite' }, started('deploy'))).toMatch(/Wait/);
    expect(pullBlockedReason({ id: 'a', database: 'sqlite' }, started('pull'))).toBeNull();
    expect(pullBlockedReason({ id: 'b', database: 'sqlite' }, started('pull'))).toMatch(/Wait/);
    expect(siteLockReason(started('pull'))).toBe('You can switch sites when the pull finishes');
  });
});
