import { setTimeout as sleep } from 'node:timers/promises';
import { ShipcoveError, isAbortError, throwIfAborted, type ShipcoveErrorCode } from '../errors';
import { Redactor } from '../events';
import { GENERATOR } from '../version';
import { checkConnection, type SiteConnection } from './connection';
import { authHeaders } from './signing';
import type {
  ApplyResponse,
  ChunkResponse,
  CreateDeploymentResponse,
  ExportChunk,
  ExportJob,
  FinalizeResponse,
  Job,
  JobList,
  ServerStatus,
} from './types';
import type { PackageManifest } from '../package/manifest';

export const NAMESPACE = '/shipcove/v1';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /**
   * The fetch to use. Defaults to Node's global fetch. The Electron app can
   * pass `net.fetch` so requests follow the system proxy settings.
   */
  fetch?: FetchLike;
  /** Allows http:// for localhost test servers only. Never for real sites. */
  allowInsecure?: boolean;
  /** Per-request timeout for JSON calls. Default 60 s. */
  timeoutMs?: number;
  /** Per-request timeout for chunk uploads. Default 10 minutes. */
  uploadTimeoutMs?: number;
  /** How many times a failed request that is safe to repeat is tried again. Default 4. */
  retries?: number;
  /** First back-off delay; doubles each time, capped at 30 s. Default 1 s. */
  retryBaseMs?: number;
  /** Longest Retry-After the client will wait for before giving up. Default 120 s. */
  maxRetryAfterMs?: number;
  /** Receives one line per retry or fallback, already free of secrets. */
  log?: (level: 'debug' | 'info' | 'warn', message: string) => void;
  /** Shared redactor; the secret is registered with it. */
  redactor?: Redactor;
}

/**
 * `safe`: the request can be repeated without side effects (GET, chunk upload,
 * finalize, apply, cancel). `never`: repeating it after an unclear failure
 * could create a second job (init, rollback), so only clear server refusals
 * that prove nothing happened are retried.
 */
type RetryMode = 'safe' | 'never';

interface RequestOptions {
  json?: unknown;
  bytes?: Uint8Array;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal | undefined;
  timeoutMs?: number;
  retry?: RetryMode;
  /**
   * Send the request with this method instead, and name the real one in
   * X-HTTP-Method-Override (WordPress's REST server honours it). The signature
   * still covers the real method, which is what the plugin sees.
   */
  sendAs?: 'POST';
}

export interface ApiResult<T> {
  status: number;
  data: T;
}

/** The parts of an error body that are safe to keep in `details`. */
const DETAIL_KEYS = ['problems', 'missing', 'serverTime', 'activeJob'];

/**
 * Signed HTTPS client for the Shipcove Receiver plugin (docs/PROTOCOL.md v1).
 * Every request is signed with HMAC-SHA256; the secret itself never leaves
 * this object and is registered with the redactor so it cannot be logged.
 */
export class ShipcoveClient {
  readonly siteUrl: string;
  private readonly keyId: string;
  private readonly secret: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly uploadTimeoutMs: number;
  private readonly retries: number;
  private readonly retryBaseMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly logFn: NonNullable<ClientOptions['log']>;
  private readonly redactor: Redactor;
  /** Seconds to add to the local clock, learnt from a clock-skew answer. */
  private clockOffset = 0;
  /** Plain-permalink sites only answer on ?rest_route=. */
  private routeMode: 'pretty' | 'query' = 'pretty';
  private chunkMethod: 'PUT' | 'POST' = 'PUT';

  constructor(connection: SiteConnection, options: ClientOptions = {}) {
    const checked = checkConnection(connection, { allowInsecure: options.allowInsecure ?? false });
    this.siteUrl = checked.url;
    this.keyId = checked.keyId;
    this.secret = checked.secret;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.uploadTimeoutMs = options.uploadTimeoutMs ?? 10 * 60_000;
    this.retries = options.retries ?? 4;
    this.retryBaseMs = options.retryBaseMs ?? 1000;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? 120_000;
    this.redactor = options.redactor ?? new Redactor();
    this.redactor.add(this.secret);
    const log = options.log;
    this.logFn = log ? (level, message) => log(level, this.redactor.redact(message)) : () => undefined;
  }

  // ---- Endpoints -------------------------------------------------------

  async status(signal?: AbortSignal): Promise<ServerStatus> {
    return (await this.request<ServerStatus>('GET', '/status', { signal })).data;
  }

  async createDeployment(
    body: { manifest: PackageManifest; totalSize: number; sha256: string; options: { preserveUsers: boolean; keepTables?: string[] } },
    signal?: AbortSignal,
  ): Promise<CreateDeploymentResponse> {
    return (await this.request<CreateDeploymentResponse>('POST', '/deployments', { json: body, signal, retry: 'never' }))
      .data;
  }

  /** Uploads one chunk. Tries PUT first and switches to POST for good if the host blocks PUT. */
  async uploadChunk(id: string, index: number, bytes: Uint8Array, signal?: AbortSignal): Promise<ChunkResponse> {
    const route = `/deployments/${encodeId(id)}/chunks/${index}`;
    const options: RequestOptions = { bytes, signal, timeoutMs: this.uploadTimeoutMs };
    if (this.chunkMethod === 'PUT') {
      try {
        return (await this.request<ChunkResponse>('PUT', route, options)).data;
      } catch (error) {
        if (!isMethodBlocked(error)) throw error;
        this.logFn('info', 'The server does not accept PUT uploads, switching to POST.');
        this.chunkMethod = 'POST';
      }
    }
    return (await this.request<ChunkResponse>('POST', route, options)).data;
  }

  async finalize(id: string, signal?: AbortSignal): Promise<FinalizeResponse> {
    return (await this.request<FinalizeResponse>('POST', `/deployments/${encodeId(id)}/finalize`, { json: {}, signal }))
      .data;
  }

  /** One time slice of work. Returns `busy: true` (HTTP 202) if another slice is running. */
  async apply(id: string, signal?: AbortSignal): Promise<ApplyResponse> {
    const result = await this.request<ApplyResponse>('POST', `/deployments/${encodeId(id)}/apply`, {
      json: {},
      signal,
      // A slice runs for about 20 s on the server; leave plenty of room.
      timeoutMs: Math.max(this.timeoutMs, 180_000),
    });
    return result.status === 202 ? { ...result.data, busy: true } : result.data;
  }

  async getDeployment(id: string, logsAfter = 0, logLimit = 200, signal?: AbortSignal): Promise<Job> {
    return (
      await this.request<Job>('GET', `/deployments/${encodeId(id)}`, {
        query: { logsAfter, logLimit },
        signal,
      })
    ).data;
  }

  async listDeployments(page = 1, perPage = 20, signal?: AbortSignal): Promise<JobList> {
    return (await this.request<JobList>('GET', '/deployments', { query: { page, perPage }, signal })).data;
  }

  async createRollback(id: string, signal?: AbortSignal): Promise<Job> {
    return (
      await this.request<Job>('POST', `/deployments/${encodeId(id)}/rollback`, { json: {}, signal, retry: 'never' })
    ).data;
  }

  /**
   * Cancels a job that has not started applying. Some servers refuse DELETE
   * (Apache does on a site with plain permalinks, where the request goes to
   * the site's front page); then the same request is sent as POST with
   * X-HTTP-Method-Override: DELETE.
   */
  async cancel(id: string, signal?: AbortSignal): Promise<Job> {
    const route = `/deployments/${encodeId(id)}`;
    try {
      return (await this.request<Job>('DELETE', route, { signal })).data;
    } catch (error) {
      if (!isMethodBlocked(error)) throw error;
      this.logFn('info', 'The server does not accept DELETE requests; sending the cancel as POST with X-HTTP-Method-Override.');
      return (await this.request<Job>('DELETE', route, { signal, sendAs: 'POST' })).data;
    }
  }

  // ---- Exports for a Studio site to pull (PROTOCOL.md §9) --------------

  async createExport(body: { targetUrl: string; tablePrefix: string; uploads: boolean }, signal?: AbortSignal): Promise<ExportJob> {
    return (await this.request<ExportJob>('POST', '/exports', { json: body, signal, retry: 'never' })).data;
  }

  /** One time slice of the export. Returns `busy: true` (HTTP 202) if another slice is running. */
  async runExport(id: string, signal?: AbortSignal): Promise<ExportJob> {
    const result = await this.request<ExportJob>('POST', `/exports/${encodeId(id)}/run`, {
      json: {},
      signal,
      timeoutMs: Math.max(this.timeoutMs, 180_000),
    });
    return result.status === 202 ? { ...result.data, busy: true } : result.data;
  }

  async getExport(id: string, logsAfter = 0, logLimit = 200, signal?: AbortSignal): Promise<ExportJob> {
    return (await this.request<ExportJob>('GET', `/exports/${encodeId(id)}`, { query: { logsAfter, logLimit }, signal })).data;
  }

  async downloadExport(id: string, offset: number, length: number, signal?: AbortSignal): Promise<ExportChunk> {
    return (
      await this.request<ExportChunk>('GET', `/exports/${encodeId(id)}/download`, {
        query: { offset, length },
        signal,
        timeoutMs: Math.max(this.timeoutMs, 300_000),
      })
    ).data;
  }

  /** Deletes the export's files on the server (and stops it if it is still running). */
  async deleteExport(id: string, signal?: AbortSignal): Promise<ExportJob> {
    const route = `/exports/${encodeId(id)}`;
    try {
      return (await this.request<ExportJob>('DELETE', route, { signal })).data;
    } catch (error) {
      if (!isMethodBlocked(error)) throw error;
      return (await this.request<ExportJob>('DELETE', route, { signal, sendAs: 'POST' })).data;
    }
  }

  // ---- Transport -------------------------------------------------------

  /** Sends one signed request, with retries, back-off and the ?rest_route= fallback. */
  async request<T>(method: string, route: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const retryMode = options.retry ?? 'safe';
    const body = options.bytes ?? (options.json !== undefined ? Buffer.from(JSON.stringify(options.json), 'utf8') : undefined);
    const contentType = options.bytes ? 'application/octet-stream' : options.json !== undefined ? 'application/json' : undefined;
    let attempt = 0;
    let skewFixed = false;
    let replayRetried = false;
    let fallbackTried = false;

    for (;;) {
      throwIfAborted(options.signal);
      let response: Response;
      let text: string;
      try {
        ({ response, text } = await this.send(method, route, body, contentType, options));
      } catch (error) {
        const wrapped = this.transportError(error, options.signal);
        if (wrapped.code === 'CANCELLED') throw wrapped;
        if (retryMode === 'safe' && attempt < this.retries) {
          attempt += 1;
          const delay = this.backoff(attempt);
          this.logFn('warn', `${method} ${route} failed (${wrapped.message}); trying again in ${seconds(delay)} (${attempt}/${this.retries}).`);
          await sleep(delay, undefined, { signal: options.signal }).catch(() => undefined);
          continue;
        }
        if (retryMode === 'never') {
          throw new ShipcoveError(
            wrapped.code,
            `${wrapped.message} The server may or may not have received the request; check the deployment history before trying again.`,
            { cause: error, retryable: false, details: { uncertain: true } },
          );
        }
        throw wrapped;
      }

      const parsed = parseJson(text);
      if (response.status >= 200 && response.status < 300) {
        if (parsed === undefined) {
          throw new ShipcoveError('PROTOCOL_MISMATCH', `The server answered ${method} ${route} with something that is not JSON: ${snippet(text)}`, {
            status: response.status,
          });
        }
        return { status: response.status, data: parsed as T };
      }

      if (response.status >= 300 && response.status < 400 && this.routeMode === 'pretty' && !fallbackTried) {
        // Plain-permalink sites can answer /wp-json/... with a redirect. A
        // signed request is never followed; use the ?rest_route= form instead.
        fallbackTried = true;
        this.routeMode = 'query';
        this.logFn('debug', `/wp-json/ answered with a redirect (${response.status}); using the ?rest_route= form.`);
        continue;
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location') ?? 'another address';
        throw new ShipcoveError(
          'CONFIG_INVALID',
          `The site redirected the request to ${location}. Use the site's final address (for example with or without "www") as the Site URL.`,
          { status: response.status },
        );
      }

      const apiCode = errorCode(parsed);
      if (response.status === 404 && (apiCode === undefined || apiCode === 'rest_no_route')) {
        if (!fallbackTried) {
          fallbackTried = true;
          this.routeMode = this.routeMode === 'pretty' ? 'query' : 'pretty';
          this.logFn('debug', `REST route not found; trying the ${this.routeMode === 'query' ? '?rest_route=' : '/wp-json/'} form.`);
          continue;
        }
        this.routeMode = 'pretty';
        throw new ShipcoveError(
          'PLUGIN_NOT_FOUND',
          'The Shipcove Receiver plugin did not answer on this site. Check that it is installed and active, and that the Site URL is right. If the site still runs WPShip Receiver (the plugin’s old name), install Shipcove Receiver 1.1.0 or newer: it takes over the access keys and backups.',
          { status: 404, details: { apiCode: apiCode ?? null } },
        );
      }

      if (apiCode === 'shipcove_clock_skew' && !skewFixed) {
        const serverTime = Number((parsed as { data?: { serverTime?: unknown } }).data?.serverTime);
        if (Number.isFinite(serverTime) && serverTime > 0) {
          skewFixed = true;
          this.clockOffset = Math.round(serverTime - Date.now() / 1000);
          this.logFn('warn', `This computer's clock is ${Math.abs(this.clockOffset)} s off the server's; correcting for it.`);
          continue;
        }
      }
      if (apiCode === 'shipcove_replay' && !replayRetried) {
        replayRetried = true;
        continue;
      }

      const retryAfter = retryAfterMs(response.headers.get('retry-after'));
      const transient = response.status === 429 || response.status === 503 ||
        (retryMode === 'safe' && (response.status === 408 || response.status === 500 || response.status === 502 || response.status === 504));
      if (transient && attempt < this.retries && (retryAfter === undefined || retryAfter <= this.maxRetryAfterMs)) {
        attempt += 1;
        const delay = retryAfter ?? this.backoff(attempt);
        this.logFn('warn', `${method} ${route}: server answered ${response.status}; trying again in ${seconds(delay)} (${attempt}/${this.retries}).`);
        await sleep(delay, undefined, { signal: options.signal }).catch(() => undefined);
        continue;
      }

      throw this.apiError(method, route, response.status, parsed, text, retryAfter);
    }
  }

  private async send(
    method: string,
    route: string,
    body: Uint8Array | undefined,
    contentType: string | undefined,
    options: RequestOptions,
  ): Promise<{ response: Response; text: string }> {
    const signedPath = NAMESPACE + route;
    const timestamp = Math.floor(Date.now() / 1000) + this.clockOffset;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': GENERATOR,
      ...authHeaders(this.keyId, this.secret, method, signedPath, body, timestamp),
    };
    if (contentType) headers['Content-Type'] = contentType;
    if (options.sendAs) headers['X-HTTP-Method-Override'] = method;

    const timeout = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const init: RequestInit = { method: options.sendAs ?? method, headers, redirect: 'manual', signal };
    if (body !== undefined) init.body = body;
    const response = await this.fetchImpl(this.buildUrl(signedPath, options.query), init);
    const text = await response.text();
    return { response, text };
  }

  buildUrl(signedPath: string, query?: Record<string, string | number | undefined>): string {
    const params = new URLSearchParams();
    let base: string;
    if (this.routeMode === 'query') {
      base = `${this.siteUrl}/`;
      params.set('rest_route', signedPath);
    } else {
      base = `${this.siteUrl}/wp-json${signedPath}`;
    }
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.set(key, String(value));
    }
    const search = params.toString();
    return search ? `${base}?${search}` : base;
  }

  private backoff(attempt: number): number {
    const base = Math.min(30_000, this.retryBaseMs * 2 ** (attempt - 1));
    return Math.round(base * (0.8 + Math.random() * 0.4));
  }

  private transportError(error: unknown, signal: AbortSignal | undefined): ShipcoveError {
    if (signal?.aborted) return new ShipcoveError('CANCELLED', 'The operation was cancelled.', { cause: error });
    if (isAbortError(error) || (error instanceof Error && error.name === 'TimeoutError')) {
      return new ShipcoveError('TIMEOUT', 'The server took too long to answer.', { cause: error, retryable: true });
    }
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
    const detail = cause ? `${(cause as NodeJS.ErrnoException).code ?? cause.name}: ${cause.message}` : String(error);
    return new ShipcoveError('NETWORK', `Could not reach ${this.siteUrl} (${this.redactor.redact(detail)}).`, {
      cause: error,
      retryable: true,
    });
  }

  private apiError(
    method: string,
    route: string,
    status: number,
    parsed: unknown,
    text: string,
    retryAfter: number | undefined,
  ): ShipcoveError {
    const apiCode = errorCode(parsed);
    const serverMessage = this.redactor.redact(
      typeof (parsed as { message?: unknown } | undefined)?.message === 'string'
        ? (parsed as { message: string }).message
        : snippet(text),
    );
    const details: Record<string, unknown> = { apiCode: apiCode ?? null, request: `${method} ${route}` };
    const data = (parsed as { data?: Record<string, unknown> } | undefined)?.data;
    if (data && typeof data === 'object') {
      for (const key of DETAIL_KEYS) if (key in data) details[key] = data[key];
    }
    const make = (code: ShipcoveErrorCode, message: string, retryable = false) =>
      new ShipcoveError(code, message, { status, retryable, details });

    if ((status === 401 || status === 403) && !(apiCode ?? '').startsWith('shipcove_')) {
      return make(
        'AUTH_FAILED',
        `Something in front of the Shipcove plugin (a security plugin, firewall or password protection) blocked the request with HTTP ${status}. Allow requests to /wp-json/shipcove/v1/ for this site. Server said: ${serverMessage}`,
      );
    }
    switch (apiCode) {
      case 'shipcove_bad_key':
        return make('AUTH_FAILED', 'The site does not recognise this access key. It may have been revoked; create a new key in Settings → Shipcove.');
      case 'shipcove_bad_signature':
        return make('AUTH_FAILED', 'The secret does not match this access key. Copy the connection string again from Settings → Shipcove.');
      case 'shipcove_clock_skew':
        return make('AUTH_FAILED', "This computer's clock is too far from the server's. Set the clock to update automatically and try again.");
      case 'shipcove_replay':
        return make('AUTH_FAILED', 'The server rejected a repeated request signature.', true);
      case 'shipcove_rate_limited':
        return make(
          'AUTH_FAILED',
          `The site is temporarily blocking requests after too many failed sign-ins${retryAfter ? `; try again in ${seconds(retryAfter)}` : ''}.`,
          true,
        );
      case 'shipcove_https_required':
        return make('INSECURE_URL', 'The plugin only accepts HTTPS requests. Use the https:// address of the site.');
      case 'shipcove_busy':
        return make('BUSY', `Another deployment is already in progress on this site. ${serverMessage}`);
      case 'shipcove_backup_gone':
        return make('BACKUP_GONE', 'The backup for this deployment is no longer on the server, so it cannot be rolled back.');
      case 'shipcove_disk_full':
        return make('DISK_FULL', `The server does not have enough free disk space. ${serverMessage}`);
      case 'shipcove_too_large':
        return make('PACKAGE_TOO_LARGE', `The package is larger than the site allows. ${serverMessage}`);
      case 'shipcove_bad_manifest':
      case 'shipcove_invalid_package':
      case 'shipcove_checksum_mismatch':
      case 'shipcove_missing_chunks':
      case 'shipcove_bad_chunk':
        return make('PACKAGE_INVALID', `The server rejected the package: ${serverMessage}`);
      default:
        break;
    }
    if (status === 429 || status >= 500) {
      return make('SERVER_ERROR', `The server answered ${method} ${route} with HTTP ${status}: ${serverMessage}`, true);
    }
    return make('SERVER_ERROR', `The server refused ${method} ${route} (HTTP ${status}${apiCode ? `, ${apiCode}` : ''}): ${serverMessage}`);
  }
}

function encodeId(id: string): string {
  if (!/^[0-9a-z]{1,64}$/.test(id)) {
    throw new ShipcoveError('CONFIG_INVALID', `"${id}" is not a valid deployment id.`);
  }
  return id;
}

/** The host refused the HTTP method itself (not the plugin): 405, 501, or a 403 that isn't Shipcove's. */
function isMethodBlocked(error: unknown): boolean {
  if (!(error instanceof ShipcoveError) || error.status === undefined) return false;
  const apiCode = (error.details?.apiCode as string | null | undefined) ?? '';
  return error.status === 405 || error.status === 501 || (error.status === 403 && !apiCode.startsWith('shipcove_'));
}

function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorCode(parsed: unknown): string | undefined {
  if (parsed && typeof parsed === 'object' && typeof (parsed as { code?: unknown }).code === 'string') {
    return normaliseErrorCode((parsed as { code: string }).code);
  }
  return undefined;
}

/** Error codes from WPShip Receiver (the plugin's old name) start with wpship_; read them as shipcove_. */
export function normaliseErrorCode(code: string): string {
  return code.startsWith('wpship_') ? `shipcove_${code.slice('wpship_'.length)}` : code;
}

function snippet(text: string): string {
  const plain = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > 200 ? `${plain.slice(0, 200)}…` : plain || '(empty answer)';
}

export function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const secondsValue = Number(header);
  if (Number.isFinite(secondsValue) && secondsValue >= 0) return secondsValue * 1000;
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

function seconds(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`;
}
