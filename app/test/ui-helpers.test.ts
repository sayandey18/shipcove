import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration, formatElapsed, formatRelative, hostOf } from '../src/renderer/format';
import { initialRunState, liveSiteChanged, overallProgress, phaseOf, runReducer, type RunState } from '../src/renderer/state/run';
import { secretProtection, secureStorageFix } from '../src/shared/platform-copy';
import { canCancelJob, canResumeJob, diskSpaceCheck, LOW_DISK_BYTES, OPEN_JOB_STATUSES, receiverCanKeepData, type JobStatus, type PublishPreview, type RunMessage } from '../src/shared/types';
import { allowedKeepData, publishChoiceOrDefault, rememberedChoice } from '../src/renderer/keep-data';
import { groupSkipped, previewSummary } from '../src/renderer/preview-text';

const info = { runId: 'r1', kind: 'deploy' as const, targetId: 't1', siteId: 's1', startedAt: '2026-12-14T10:00:00Z' };
type WithoutRunId<T> = T extends unknown ? Omit<T, 'runId'> : never;
const msg = (m: WithoutRunId<RunMessage>) => ({ type: 'message' as const, message: { ...m, runId: 'r1' } as RunMessage });
const step = (s: string, status: 'running' | 'done') => msg({ kind: 'event', event: { type: 'step', step: s, status } });

function started(rollbackOf?: { id: string; createdAt: string }): RunState {
  return runReducer(initialRunState, { type: 'started', info, sourceLabel: 'Bakery', targetLabel: 'https://bakery.com', rollbackOf });
}

describe('format helpers', () => {
  it('formats sizes without a needless .0', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(8 * 1024 * 1024)).toBe('8 MB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatBytes(24 * 1024 * 1024)).toBe('24 MB');
    expect(formatBytes(-1)).toBe('–');
  });

  it('formats elapsed time and durations', () => {
    expect(formatElapsed(41_000)).toBe('0:41');
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
    expect(formatDuration(72_000)).toBe('1 min 12 s');
    expect(formatDuration(45_000)).toBe('45 s');
    expect(formatDuration(7_380_000)).toBe('2 h 3 min');
  });

  it('formats a relative time', () => {
    const now = Date.parse('2026-12-16T08:10:00Z');
    expect(formatRelative('2026-12-16T08:09:30Z', now)).toBe('just now');
    expect(formatRelative('2026-12-16T08:08:00Z', now)).toBe('2 min ago');
    expect(formatRelative('2026-12-16T04:00:00Z', now)).toBe('4 h ago');
    expect(formatRelative(undefined, now)).toBe('–');
  });

  it('takes the host from a URL', () => {
    expect(hostOf('https://bakery.com/')).toBe('bakery.com');
    expect(hostOf('not a url')).toBe('not a url');
  });
});

describe('run view helpers', () => {
  it('groups steps by where they run', () => {
    expect(phaseOf('deploy', 'export')).toBe('local');
    expect(phaseOf('deploy', 'package')).toBe('local');
    expect(phaseOf('deploy', 'upload')).toBe('transfer');
    expect(phaseOf('deploy', 'swap')).toBe('server');
    expect(phaseOf('rollback', 'export')).toBe('server');
  });

  it('counts the running step’s share in the overall progress', () => {
    let s = started();
    s = runReducer(s, step('export', 'done'));
    s = runReducer(s, step('package', 'done'));
    s = runReducer(s, step('upload', 'running'));
    s = runReducer(s, msg({ kind: 'event', event: { type: 'progress', step: 'upload', current: 1, total: 2, unit: 'bytes' } }));
    const p = overallProgress(s.current!);
    expect(p.done).toBe(2);
    expect(p.percent).toBe(Math.floor((2.5 / p.total) * 100));
  });

  it('knows whether the live site was touched', () => {
    let s = started();
    s = runReducer(s, step('upload', 'running'));
    expect(liveSiteChanged(s.current!)).toBe(false);
    s = runReducer(s, step('swap', 'running'));
    expect(liveSiteChanged(s.current!)).toBe(true);
  });

  it('keeps the job a rollback undoes', () => {
    const s = started({ id: 'job1', createdAt: '2026-12-16T08:00:00Z' });
    expect(s.current?.rollbackOf).toEqual({ id: 'job1', createdAt: '2026-12-16T08:00:00Z' });
  });
});

describe('wording that depends on the operating system', () => {
  it('names what encrypts saved secrets on each platform', () => {
    expect(secretProtection('win32')).toBe('your Windows account');
    expect(secretProtection('linux')).toBe('your desktop keyring');
    expect(secretProtection('darwin')).toBe('your macOS keychain');
    expect(secretProtection(undefined)).toBe("this computer's secure storage");
  });

  it('tells Linux users how to get secure storage, and adds nothing elsewhere', () => {
    expect(secureStorageFix('linux')).toMatch(/GNOME Keyring or KWallet/);
    expect(secureStorageFix('win32')).toBe('');
  });
});

describe('the publish preview text', () => {
  const preview = (over: Partial<PublishPreview> = {}): PublishPreview => ({
    files: { count: 1234, bytes: 45.6 * 1024 * 1024, byFolder: [], largest: [] },
    skipped: [],
    skippedTotal: 0,
    database: { tables: 12, sqliteBytes: 0 },
    keepGroups: [],
    ...over,
  });

  it('says how many files, how big and how many tables', () => {
    expect(previewSummary(preview())).toBe('1,234 files (46 MB before compression) and 12 database tables');
    expect(previewSummary(preview({ files: { count: 1, bytes: 10, byFolder: [], largest: [] }, database: { tables: 1, sqliteBytes: 0 } }))).toBe(
      '1 file (10 B before compression) and 1 database table',
    );
    expect(previewSummary(preview(), 'files')).toBe('1,234 files (46 MB before compression); the database is not sent');
    expect(previewSummary(preview(), 'database')).toBe('12 database tables; no files are sent');
  });

  it('groups what is left out by reason, with warnings first', () => {
    const groups = groupSkipped([
      { path: 'wp-content/cache/', reason: 'cache', warn: false },
      { path: 'wp-content/a/.git/', reason: 'development folder', warn: false },
      { path: 'wp-content/b/node_modules/', reason: 'development folder', warn: false },
      { path: 'wp-content/uploads/shared', reason: 'link outside the site', warn: true },
    ]);
    expect(groups.map((g) => [g.reason, g.paths.length, g.warn])).toEqual([
      ['link outside the site', 1, true],
      ['development folder', 2, false],
      ['cache', 1, false],
    ]);
  });
});

describe('keeping live data', () => {
  it('keeps a choice only when the site has it, and orders only while the users are kept', () => {
    expect(allowedKeepData(['comments', 'orders', 'forms'], ['comments', 'orders'], true)).toEqual(['comments', 'orders']);
    expect(allowedKeepData(['comments', 'orders'], ['comments', 'orders'], false)).toEqual(['comments']);
    expect(allowedKeepData([], ['comments'], true)).toEqual([]);
  });

  it('starts the publish dialog with the last switches for the target, or the safe defaults', () => {
    expect(publishChoiceOrDefault(null)).toEqual({ preserveUsers: true, keepData: [] });
    expect(publishChoiceOrDefault({ preserveUsers: false })).toEqual({ preserveUsers: false, keepData: [] });
    expect(publishChoiceOrDefault({ preserveUsers: true, keepData: ['comments'] })).toEqual({ preserveUsers: true, keepData: ['comments'] });
  });

  it('remembers the switches as set, without orders once the users are replaced', () => {
    expect(rememberedChoice(true, ['comments', 'orders', 'comments'])).toEqual({ preserveUsers: true, keepData: ['comments', 'orders'] });
    expect(rememberedChoice(false, ['orders', 'forms'])).toEqual({ preserveUsers: false, keepData: ['forms'] });
    expect(rememberedChoice(false, ['orders'])).toEqual({ preserveUsers: false });
  });

  it('knows which Receiver versions can keep it', () => {
    expect(receiverCanKeepData('1.1.1')).toBe(false);
    expect(receiverCanKeepData('1.2.0')).toBe(true);
    expect(receiverCanKeepData('1.10.0')).toBe(true);
    expect(receiverCanKeepData('2.0.0')).toBe(true);
    // Unknown: the engine checks the server's capabilities before anything is uploaded.
    expect(receiverCanKeepData(undefined)).toBe(true);
    expect(receiverCanKeepData('dev')).toBe(true);
  });
});

describe('jobs left unfinished on the server', () => {
  const statuses: JobStatus[] = ['uploading', 'uploaded', 'ready', 'applying', 'completed', 'failed', 'cancelled'];

  it('offers Resume only once the upload is complete, and Cancel only before the job starts applying', () => {
    expect(statuses.filter(canResumeJob)).toEqual(['uploaded', 'ready', 'applying']);
    expect(statuses.filter(canCancelJob)).toEqual(['uploading', 'uploaded', 'ready']);
  });

  it('treats every job that has not ended as blocking the site', () => {
    expect(statuses.filter((s) => OPEN_JOB_STATUSES.includes(s))).toEqual(['uploading', 'uploaded', 'ready', 'applying']);
    // An open job can always be either resumed or cancelled, so a stuck site is never a dead end.
    expect(OPEN_JOB_STATUSES.every((s) => canResumeJob(s) || canCancelJob(s))).toBe(true);
  });
});

describe("the server's free disk space", () => {
  const GB = 1024 ** 3;
  it('needs about three times the publish once its size is known', () => {
    expect(diskSpaceCheck(10 * GB, 2 * GB)).toEqual({ state: 'ok', needBytes: 6 * GB });
    expect(diskSpaceCheck(5 * GB, 2 * GB)).toEqual({ state: 'low', needBytes: 6 * GB });
    // A small site on a small disk is fine, even below the general threshold.
    expect(diskSpaceCheck(500 * 1024 ** 2, 50 * 1024 ** 2).state).toBe('ok');
  });

  it('without the size, only very little free space is worth a note', () => {
    expect(diskSpaceCheck(20 * GB).state).toBe('ok');
    expect(diskSpaceCheck(LOW_DISK_BYTES - 1).state).toBe('low');
    expect(diskSpaceCheck(0).state).toBe('low');
  });

  it("is unknown when the host hides it or an older test didn't record it", () => {
    expect(diskSpaceCheck(null, GB)).toEqual({ state: 'unknown' });
    expect(diskSpaceCheck(undefined)).toEqual({ state: 'unknown' });
    expect(diskSpaceCheck(Number.NaN)).toEqual({ state: 'unknown' });
    expect(diskSpaceCheck(-1)).toEqual({ state: 'unknown' });
  });
});
