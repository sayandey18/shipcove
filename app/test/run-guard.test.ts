import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../src/main/errors';
import { RunManager } from '../src/main/run-manager';
import { quitPrompt, RunGuard, STOP_WAIT_MS, type RunGuardDeps } from '../src/main/run-guard';
import type { RunMessage, RunStarted } from '../src/shared/types';

const run: RunStarted = { runId: 'r1', kind: 'deploy', targetId: 't1', startedAt: '2026-12-20T10:00:00Z' };

function guardWith(over: Partial<RunGuardDeps> = {}) {
  let current: RunStarted | null = run;
  const calls: string[] = [];
  let nextId = 1;
  const deps: RunGuardDeps = {
    current: () => current,
    cancel: (id) => {
      calls.push(`cancel ${id}`);
      current = null;
    },
    whenIdle: async (ms) => {
      calls.push(`wait ${ms ?? 'forever'}`);
    },
    confirmQuit: async () => true,
    quit: () => calls.push('quit'),
    powerSave: {
      start: () => {
        calls.push('keep awake');
        return nextId++;
      },
      stop: (id) => calls.push(`let sleep ${id}`),
    },
    ...over,
  };
  return { guard: new RunGuard(deps), calls, setCurrent: (r: RunStarted | null) => (current = r) };
}

describe('RunGuard: quitting during a run', () => {
  it('lets Shipcove quit at once when nothing is running', () => {
    const confirmQuit = vi.fn(async () => true);
    const { guard, setCurrent } = guardWith({ confirmQuit });
    setCurrent(null);
    expect(guard.requestQuit()).toBe(true);
    expect(confirmQuit).not.toHaveBeenCalled();
  });

  it('asks once, then stops the run the way Cancel does and quits', async () => {
    let answer!: (yes: boolean) => void;
    const confirmQuit = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const { guard, calls } = guardWith({ confirmQuit });
    expect(guard.requestQuit()).toBe(false);
    // Closing the window and then the quit that follows must not ask twice.
    expect(guard.requestQuit()).toBe(false);
    expect(confirmQuit).toHaveBeenCalledTimes(1);
    expect(confirmQuit).toHaveBeenCalledWith('deploy');
    answer(true);
    await vi.waitFor(() => expect(calls).toContain('quit'));
    expect(calls).toEqual(['cancel r1', `wait ${STOP_WAIT_MS}`, 'quit']);
    // The second quit, which `quit` starts, goes through.
    expect(guard.requestQuit()).toBe(true);
  });

  it('keeps running when the user says no, and asks again next time', async () => {
    const confirmQuit = vi.fn(async () => false);
    const { guard, calls } = guardWith({ confirmQuit });
    expect(guard.requestQuit()).toBe(false);
    await vi.waitFor(() => expect(confirmQuit).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([]);
    expect(guard.requestQuit()).toBe(false);
    await vi.waitFor(() => expect(confirmQuit).toHaveBeenCalledTimes(2));
  });

  it('quits without stopping anything when the run ended while the question was up', async () => {
    let answer!: (yes: boolean) => void;
    const { guard, calls, setCurrent } = guardWith({ confirmQuit: () => new Promise<boolean>((resolve) => (answer = resolve)) });
    expect(guard.requestQuit()).toBe(false);
    setCurrent(null);
    answer(true);
    await vi.waitFor(() => expect(calls).toEqual(['quit']));
  });

  it('does not quit if the question could not be shown', async () => {
    const log = vi.fn();
    const { guard, calls } = guardWith({
      confirmQuit: async () => {
        throw new Error('no display');
      },
      log,
    });
    expect(guard.requestQuit()).toBe(false);
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(calls).toEqual([]);
  });

  it('names what is running in its question', () => {
    expect(quitPrompt('deploy')).toMatchObject({ message: 'Quit while a publish is running?', buttons: ['Keep publishing', 'Stop the publish and quit'] });
    expect(quitPrompt('rollback')).toMatchObject({ message: 'Quit while a rollback is running?', buttons: ['Keep rolling back', 'Stop the rollback and quit'] });
    expect(quitPrompt('pull')).toMatchObject({ message: 'Quit while a pull is running?', buttons: ['Keep pulling', 'Stop the pull and quit'] });
    expect(quitPrompt('pull').detail).toContain('waits for the import to finish');
  });

  it('waits for a pull to end without the stop cap, then quits', async () => {
    const { guard, calls, setCurrent } = guardWith();
    setCurrent({ runId: 'p1', kind: 'pull', targetId: 't1', startedAt: '2026-12-20T10:00:00Z' });
    expect(guard.requestQuit()).toBe(false);
    await vi.waitFor(() => expect(calls).toContain('quit'));
    expect(calls).toEqual(['cancel p1', 'wait forever', 'quit']);
  });

  it('does not quit a stopping pull until it ends, and ignores a second quit request', async () => {
    let release!: () => void;
    const confirmQuit = vi.fn(async () => true);
    const { guard, calls, setCurrent } = guardWith({
      confirmQuit,
      whenIdle: (ms) => {
        calls.push(`wait ${ms ?? 'forever'}`);
        return new Promise<void>((resolve) => (release = resolve));
      },
    });
    setCurrent({ runId: 'p1', kind: 'pull', targetId: 't1', startedAt: '2026-12-20T10:00:00Z' });
    expect(guard.requestQuit()).toBe(false);
    await vi.waitFor(() => expect(calls).toContain('wait forever'));
    // Still stopping: a second quit must not prompt again or quit.
    expect(guard.requestQuit()).toBe(false);
    expect(confirmQuit).toHaveBeenCalledTimes(1);
    expect(calls).not.toContain('quit');
    // The pull ends; only then does Shipcove quit.
    release();
    await vi.waitFor(() => expect(calls).toContain('quit'));
    expect(calls).toEqual(['cancel p1', 'wait forever', 'quit']);
  });
});

describe('RunGuard: keeping the computer awake', () => {
  it('holds off sleep from the start of a run to its end, once', () => {
    const { guard, calls } = guardWith();
    guard.runStarted();
    guard.runStarted();
    expect(guard.keepingAwake()).toBe(true);
    guard.runEnded();
    guard.runEnded();
    expect(guard.keepingAwake()).toBe(false);
    expect(calls).toEqual(['keep awake', 'let sleep 1']);
  });

  it('lets the run go on if sleep cannot be held off', () => {
    const log = vi.fn();
    const { guard } = guardWith({
      powerSave: {
        start: () => {
          throw new Error('not supported');
        },
        stop: () => undefined,
      },
      log,
    });
    expect(() => guard.runStarted()).not.toThrow();
    expect(guard.keepingAwake()).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('awake'));
  });
});

describe('RunManager tells the guard when runs start and end', () => {
  it('reports start and end, and waits for the run to wind down', async () => {
    const events: string[] = [];
    const messages: RunMessage[] = [];
    const runs = new RunManager((m) => messages.push(m), {
      started: (info) => events.push(`started ${info.kind}`),
      ended: (info) => events.push(`ended ${info.kind}`),
    });
    expect(await runs.whenIdle(10)).toBe(true);
    const started = runs.start('deploy', 't1', 's1', (_onEvent, signal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => setTimeout(() => reject(new AppError('CANCELLED', 'Cancelled.')), 20))),
    );
    expect(events).toEqual(['started deploy']);
    expect(await runs.whenIdle(5)).toBe(false);
    runs.cancel(started.runId);
    expect(await runs.whenIdle(1000)).toBe(true);
    expect(events).toEqual(['started deploy', 'ended deploy']);
    expect(runs.current()).toBeNull();
    expect(messages.at(-1)).toMatchObject({ kind: 'finished', outcome: { status: 'cancelled' } });
  });

  it('keeps the run going if a listener throws', async () => {
    const messages: RunMessage[] = [];
    const runs = new RunManager((m) => messages.push(m), {
      started: () => {
        throw new Error('listener broke');
      },
    });
    runs.start('rollback', 't1', undefined, async () => ({ deploymentId: 'rb1' }));
    expect(await runs.whenIdle(1000)).toBe(true);
    expect(messages.at(-1)).toMatchObject({ kind: 'finished', outcome: { status: 'succeeded' } });
  });
});
