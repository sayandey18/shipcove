import type { AppErrorPayload } from '../shared/types';

/** An error with a stable code the UI can explain. */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly hint?: string,
    public readonly step?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Turns anything thrown into a payload that is safe to send to the renderer. */
export function toErrorPayload(error: unknown): AppErrorPayload {
  if (error && typeof error === 'object') {
    const e = error as { code?: unknown; message?: unknown; hint?: unknown; step?: unknown; name?: unknown };
    if (e.name === 'AbortError') return { code: 'CANCELLED', message: 'Cancelled.' };
    const code = typeof e.code === 'string' && e.code ? e.code : 'UNEXPECTED';
    const message = typeof e.message === 'string' && e.message ? e.message : 'Something went wrong.';
    const payload: AppErrorPayload = { code, message: redactSecrets(message) };
    if (typeof e.hint === 'string') payload.hint = redactSecrets(e.hint);
    if (typeof e.step === 'string') payload.step = e.step;
    return payload;
  }
  return { code: 'UNEXPECTED', message: typeof error === 'string' ? redactSecrets(error) : 'Something went wrong.' };
}

const secretsToRedact = new Set<string>();

/** Registers a secret so it is scrubbed from any message or log line sent to the renderer. */
export function registerSecret(secret: string): () => void {
  if (secret.length >= 8) secretsToRedact.add(secret);
  return () => secretsToRedact.delete(secret);
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const s of secretsToRedact) out = out.split(s).join('[redacted]');
  return out;
}
