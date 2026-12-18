import type { ShipcoveApi } from '../shared/ipc';
import type { AppErrorPayload, IpcResult } from '../shared/types';

declare global {
  interface Window {
    shipcove?: ShipcoveApi;
  }
}

/** An IPC failure, with the main process's code and hint intact. */
export class UiError extends Error {
  constructor(public readonly payload: AppErrorPayload) {
    super(payload.message);
    this.name = 'UiError';
  }
  get code() {
    return this.payload.code;
  }
}

export function getApi(): ShipcoveApi {
  if (!window.shipcove) throw new UiError({ code: 'NO_BRIDGE', message: 'This page must run inside the Shipcove app.' });
  return window.shipcove;
}

/** Unwraps an IpcResult or throws a UiError. */
export async function call<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise;
  if (result.ok) return result.value;
  throw new UiError(result.error);
}

export function errorPayload(error: unknown): AppErrorPayload {
  if (error instanceof UiError) return error.payload;
  if (error instanceof Error) return { code: 'UNEXPECTED', message: error.message };
  return { code: 'UNEXPECTED', message: String(error) };
}
