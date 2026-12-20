import { randomUUID } from 'node:crypto';
import { AppError, redactSecrets, toErrorPayload } from './errors';
import type { EngineEvent, RunKind, RunMessage, RunOutcome, RunStarted } from '../shared/types';
import type { DeployOutcome, EventSink } from './engine/adapter';

export type RunTask = (onEvent: EventSink, signal: AbortSignal) => Promise<DeployOutcome>;

interface ActiveRun {
  info: RunStarted;
  controller: AbortController;
  /** Targets with a run in flight; a second run on the same server would race the restore. */
  targetId: string;
}

/**
 * Runs deployments and rollbacks one at a time, streams their events to the
 * renderer and reports how they ended. Success is only reported when the
 * engine's promise resolves; anything else is a failure or a cancellation.
 */
export class RunManager {
  private active: ActiveRun | null = null;

  constructor(private readonly send: (message: RunMessage) => void) {}

  current(): RunStarted | null {
    return this.active?.info ?? null;
  }

  start(kind: RunKind, targetId: string, siteId: string | undefined, task: RunTask, extra: { resumes?: string } = {}): RunStarted {
    if (this.active)
      throw new AppError(
        'RUN_IN_PROGRESS',
        'Another publish or rollback is still running.',
        'Wait for it to finish, or cancel it, before starting another.',
      );
    const info: RunStarted = {
      runId: randomUUID(),
      kind,
      targetId,
      startedAt: new Date().toISOString(),
      ...(siteId ? { siteId } : {}),
      ...(extra.resumes ? { resumes: extra.resumes } : {}),
    };
    const controller = new AbortController();
    this.active = { info, controller, targetId };

    const onEvent: EventSink = (event) => {
      this.send({ runId: info.runId, kind: 'event', event: sanitizeEvent(event) });
    };

    // Defer so the caller gets RunStarted back before the first event arrives.
    queueMicrotask(() => {
      void this.execute(info, task, onEvent, controller);
    });
    return info;
  }

  cancel(runId: string): void {
    if (!this.active || this.active.info.runId !== runId)
      throw new AppError('RUN_NOT_FOUND', 'That run has already finished.');
    this.active.controller.abort();
  }

  private async execute(info: RunStarted, task: RunTask, onEvent: EventSink, controller: AbortController) {
    let outcome: RunOutcome;
    try {
      const result = await task(onEvent, controller.signal);
      outcome = {
        status: 'succeeded',
        finishedAt: new Date().toISOString(),
        ...(result.deploymentId ? { deploymentId: result.deploymentId } : {}),
        ...(result.backupId ? { backupId: result.backupId } : {}),
      };
    } catch (error) {
      const payload = toErrorPayload(error);
      outcome =
        controller.signal.aborted && payload.code === 'CANCELLED'
          ? { status: 'cancelled', finishedAt: new Date().toISOString() }
          : { status: 'failed', error: payload, finishedAt: new Date().toISOString() };
    } finally {
      this.active = null;
    }
    this.send({ runId: info.runId, kind: 'finished', outcome });
  }
}

const MAX_TEXT = 4000;

function clip(text: string): string {
  const clean = redactSecrets(text);
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT)}…` : clean;
}

/** Engine events go to the renderer; scrub secrets and cap sizes on the way. */
export function sanitizeEvent(event: EngineEvent): EngineEvent {
  switch (event.type) {
    case 'log':
      return { ...event, message: clip(event.message) };
    case 'error':
      return { ...event, message: clip(event.message), ...(event.hint ? { hint: clip(event.hint) } : {}) };
    case 'step':
      return event.message ? { ...event, message: clip(event.message) } : event;
    default:
      return event;
  }
}
