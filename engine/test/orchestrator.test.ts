import { describe, expect, it } from 'vitest';
import { checkServerStatus, DEPLOY_STEPS, runJob, stepsBetween } from '../src/deploy/orchestrator';
import { EventBus, type EngineEvent } from '../src/events';
import type { ShipcoveClient } from '../src/http/client';
import type { ApplyResponse, ServerStatus } from '../src/http/types';

/** A scripted stand-in for the client's apply/getDeployment calls (the real server is covered by the integration tests). */
function scripted(answers: Partial<ApplyResponse>[]) {
  let calls = 0;
  const client = {
    async apply() {
      const a = answers[Math.min(calls, answers.length - 1)]!;
      calls++;
      return { id: 'j', kind: 'deploy', status: 'applying', progress: 0, done: false, ...a } as ApplyResponse;
    },
    async getDeployment() {
      throw new Error('offline');
    },
  } as unknown as ShipcoveClient;
  return { client, calls: () => calls };
}

function collect() {
  const bus = new EventBus();
  const events: EngineEvent[] = [];
  bus.on((e) => events.push(e));
  const steps = () =>
    events.filter((e) => e.type === 'step').map((e) => `${(e as { step: string }).step}:${(e as { status: string }).status}`);
  return { bus, steps };
}

describe('step order', () => {
  it('lists the steps passed between two reports', () => {
    expect(stepsBetween(DEPLOY_STEPS, null, 'extract')).toEqual(['preflight']);
    expect(stepsBetween(DEPLOY_STEPS, 'extract', 'backup_db')).toEqual(['extract', 'db_import', 'db_prepare', 'db_replace']);
    expect(stepsBetween(DEPLOY_STEPS, 'cleanup', 'cleanup')).toEqual([]);
    expect(stepsBetween(DEPLOY_STEPS, 'weird', 'swap')).toEqual(['weird']);
  });
});

describe('running a job', () => {
  it('reports every step as done even when one call runs several', async () => {
    const { client } = scripted([
      { step: 'extract', progress: 0.2 },
      { step: 'cleanup', progress: 0.95 },
      { step: 'cleanup', status: 'completed', progress: 1, done: true },
    ]);
    const { bus, steps } = collect();
    const result = await runJob({ client, bus, jobId: 'j', phase: 'apply' });
    expect(result.final.status).toBe('completed');
    const done = steps().filter((s) => s.endsWith(':done')).map((s) => s.split(':')[0]);
    expect(done).toEqual([...DEPLOY_STEPS]);
    // Every done step was announced as running first.
    for (const step of DEPLOY_STEPS) expect(steps().indexOf(`${step}:running`)).toBeLessThan(steps().indexOf(`${step}:done`));
  });

  it('marks only the step that failed as failed', async () => {
    const { client } = scripted([
      { step: 'db_import' },
      { step: 'db_import', status: 'failed', done: true, error: 'bad SQL', untouched: true } as Partial<ApplyResponse>,
    ]);
    const { bus, steps } = collect();
    const result = await runJob({ client, bus, jobId: 'j', phase: 'apply' });
    expect(result.final.status).toBe('failed');
    expect(steps()).toContain('db_import:failed');
    expect(steps()).not.toContain('swap:done');
  });

  it('stops on cancel before the swap, but not once the live site is being switched', async () => {
    const before = new AbortController();
    before.abort();
    const a = scripted([{ step: 'extract' }]);
    await expect(runJob({ client: a.client, bus: new EventBus(), jobId: 'j', phase: 'apply', signal: before.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(a.calls()).toBe(0);

    const during = new AbortController();
    let n = 0;
    const answers: Partial<ApplyResponse>[] = [{ step: 'swap' }, { step: 'cleanup' }, { step: 'cleanup', status: 'completed', done: true }];
    const client = {
      async apply() {
        const a2 = answers[n++]!;
        if (n === 1) during.abort();
        return { id: 'j', kind: 'deploy', status: 'applying', progress: 0, done: false, ...a2 } as ApplyResponse;
      },
      async getDeployment() {
        throw new Error('offline');
      },
    } as unknown as ShipcoveClient;
    const result = await runJob({ client, bus: new EventBus(), jobId: 'j', phase: 'apply', signal: during.signal });
    expect(result.final.status).toBe('completed');
  });
});

describe('server checks', () => {
  const status = (over: Partial<ServerStatus>): ServerStatus =>
    ({ plugin: 'shipcove-receiver', protocol: 1, capabilities: ['chunked-upload', 'rollback'], limits: {}, ...over }) as ServerStatus;
  it('refuses a different plugin or protocol version', () => {
    expect(() => checkServerStatus(status({ plugin: 'other' } as Partial<ServerStatus>))).toThrow();
    expect(() => checkServerStatus(status({ protocol: 2 } as Partial<ServerStatus>))).toThrow();
  });
});
