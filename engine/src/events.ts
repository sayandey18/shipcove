/**
 * Typed events the engine emits while it works. The Electron app subscribes
 * to them to draw the progress bar, the log pane and error messages.
 *
 * All text that goes into an event passes through the Redactor first, so a
 * secret that was registered with it can never reach the UI or a log file.
 */

export type Phase =
  | 'detect'
  | 'export-db'
  | 'collect-files'
  | 'build-package'
  | 'verify-package'
  | 'connect'
  | 'init'
  | 'upload'
  | 'finalize'
  | 'backup'
  | 'apply'
  | 'rollback'
  | 'pull-export'
  | 'pull-download'
  | 'pull-extract'
  | 'pull-backup'
  | 'pull-import'
  | 'done';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type EngineEvent =
  | { type: 'phase'; phase: Phase; status: 'start' | 'done' | 'skipped'; message: string; time: string }
  | {
      type: 'progress';
      phase: Phase;
      current: number;
      total: number;
      unit: 'bytes' | 'files' | 'chunks' | 'percent';
      message?: string;
      time: string;
    }
  | { type: 'log'; level: LogLevel; message: string; phase?: Phase; time: string }
  /**
   * A step of the server-side job (PROTOCOL.md §3.5: preflight, extract,
   * db_import, db_prepare, db_replace, backup_db, swap, cleanup). Sent when a
   * step starts and when it ends, so the UI can tick a list of steps.
   */
  | {
      type: 'step';
      phase: Phase;
      step: string;
      status: 'running' | 'done' | 'failed';
      message: string;
      time: string;
    }
  | {
      type: 'error';
      phase?: Phase;
      code: string;
      message: string;
      retryable: boolean;
      time: string;
    };

export type EventListener = (event: EngineEvent) => void;

const SIGNATURE_HEADER = /(x-shipcove-(?:signature|key)\s*[:=]\s*)([^\s,;]+)/gi;
const KEY_VALUE_SECRET = /((?:secret|password|passwd|token|signature)["']?\s*[:=]\s*["']?)([^\s"',;&]+)/gi;
const BEARER = /(authorization\s*[:=]\s*(?:bearer|basic)\s+)([^\s,;]+)/gi;

/**
 * Removes secrets from text. Known secrets (the HMAC secret, admin passwords
 * read from Studio's config) are registered explicitly; common patterns such
 * as `password=...` are masked as a second line of defence.
 */
export class Redactor {
  private readonly secrets = new Set<string>();

  add(secret: string | undefined | null): void {
    // Very short strings would mask ordinary words, and a secret that short is not worth hiding.
    if (secret && secret.length >= 6) this.secrets.add(secret);
  }

  redact(text: string): string {
    let out = text;
    for (const secret of this.secrets) {
      out = out.split(secret).join('[REDACTED]');
    }
    return out
      .replace(SIGNATURE_HEADER, '$1[REDACTED]')
      .replace(BEARER, '$1[REDACTED]')
      .replace(KEY_VALUE_SECRET, '$1[REDACTED]');
  }
}

/**
 * A small fan-out emitter with a built-in redactor. Listener errors are
 * swallowed: a broken UI listener must never stop a deployment half-way.
 */
export class EventBus {
  readonly redactor: Redactor;
  private readonly listeners = new Set<EventListener>();

  constructor(redactor: Redactor = new Redactor()) {
    this.redactor = redactor;
  }

  on(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: EngineEvent): void {
    const safe = this.sanitize(event);
    for (const listener of this.listeners) {
      try {
        listener(safe);
      } catch {
        // ignore listener failures
      }
    }
  }

  phase(phase: Phase, status: 'start' | 'done' | 'skipped', message: string): void {
    this.emit({ type: 'phase', phase, status, message, time: now() });
  }

  progress(
    phase: Phase,
    current: number,
    total: number,
    unit: 'bytes' | 'files' | 'chunks' | 'percent',
    message?: string,
  ): void {
    const event: EngineEvent = { type: 'progress', phase, current, total, unit, time: now() };
    if (message !== undefined) event.message = message;
    this.emit(event);
  }

  log(level: LogLevel, message: string, phase?: Phase): void {
    const event: EngineEvent = { type: 'log', level, message, time: now() };
    if (phase !== undefined) event.phase = phase;
    this.emit(event);
  }

  step(phase: Phase, step: string, status: 'running' | 'done' | 'failed', message: string): void {
    this.emit({ type: 'step', phase, step, status, message, time: now() });
  }

  error(code: string, message: string, retryable: boolean, phase?: Phase): void {
    const event: EngineEvent = { type: 'error', code, message, retryable, time: now() };
    if (phase !== undefined) event.phase = phase;
    this.emit(event);
  }

  private sanitize(event: EngineEvent): EngineEvent {
    switch (event.type) {
      case 'log':
      case 'phase':
      case 'error':
      case 'step':
        return { ...event, message: this.redactor.redact(event.message) };
      case 'progress':
        return event.message === undefined
          ? event
          : { ...event, message: this.redactor.redact(event.message) };
    }
  }
}

/**
 * Runs `task` on `options.bus` (or a new bus) with `options.onEvent`
 * subscribed for the task's duration.
 */
export async function withEvents<T>(
  options: { bus?: EventBus; onEvent?: EventListener },
  task: (bus: EventBus) => Promise<T>,
): Promise<T> {
  const bus = options.bus ?? new EventBus();
  const unsubscribe = options.onEvent ? bus.on(options.onEvent) : undefined;
  try {
    return await task(bus);
  } finally {
    unsubscribe?.();
  }
}

function now(): string {
  return new Date().toISOString();
}
