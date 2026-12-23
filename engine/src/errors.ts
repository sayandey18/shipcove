/**
 * Every error the engine throws on purpose is a ShipcoveError with a stable
 * `code`, so the UI can show a helpful message and decide whether a retry
 * makes sense without parsing English text.
 */
export type ShipcoveErrorCode =
  | 'STUDIO_NOT_FOUND'
  | 'STUDIO_CONFIG_INVALID'
  | 'SITE_NOT_FOUND'
  | 'SITE_INVALID'
  | 'STUDIO_CLI_NOT_FOUND'
  | 'EXPORT_FAILED'
  | 'DB_UNSUPPORTED'
  | 'DB_CONVERSION_FAILED'
  | 'DUMP_INVALID'
  | 'PACKAGE_TOO_LARGE'
  | 'PACKAGE_INVALID'
  | 'CONFIG_INVALID'
  | 'INSECURE_URL'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'AUTH_FAILED'
  | 'SERVER_ERROR'
  | 'PROTOCOL_MISMATCH'
  | 'PLUGIN_NOT_FOUND'
  | 'BUSY'
  | 'BACKUP_GONE'
  | 'DISK_FULL'
  | 'DEPLOY_FAILED'
  | 'ROLLBACK_FAILED'
  | 'PULL_FAILED'
  | 'IMPORT_FAILED'
  | 'IMPORT_UNSUPPORTED'
  | 'CANCELLED';

export class ShipcoveError extends Error {
  readonly code: ShipcoveErrorCode;
  /** True when trying the same step again might succeed (network blips, 5xx, 429). */
  readonly retryable: boolean;
  /** HTTP status, when the error came from the receiver. */
  readonly status?: number;
  /** Extra structured detail that is safe to show and log (never secrets). */
  readonly details?: Record<string, unknown>;

  constructor(
    code: ShipcoveErrorCode,
    message: string,
    options: {
      cause?: unknown;
      retryable?: boolean;
      status?: number;
      details?: Record<string, unknown>;
    } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ShipcoveError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    if (options.status !== undefined) this.status = options.status;
    if (options.details !== undefined) this.details = options.details;
  }
}

export function isShipcoveError(error: unknown): error is ShipcoveError {
  return error instanceof ShipcoveError;
}

/** Turns anything thrown into a ShipcoveError, keeping the original as `cause`. */
export function toShipcoveError(error: unknown, fallback: ShipcoveErrorCode, message?: string): ShipcoveError {
  if (error instanceof ShipcoveError) return error;
  if (isAbortError(error)) {
    return new ShipcoveError('CANCELLED', 'The operation was cancelled.', { cause: error });
  }
  const text = error instanceof Error ? error.message : String(error);
  return new ShipcoveError(fallback, message ? `${message}: ${text}` : text, { cause: error });
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ((error as { name: unknown }).name === 'AbortError')
  );
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new ShipcoveError('CANCELLED', 'The operation was cancelled.', { cause: signal.reason });
  }
}
