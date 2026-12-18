import { ShipcoveError } from '../errors';

/** What the plugin's Settings → Shipcove page shows once per access key. */
export interface SiteConnection {
  /** The site's home URL, without a trailing slash. */
  url: string;
  keyId: string;
  secret: string;
}

export const CONNECTION_PREFIX = 'shipcove1.';
/** The prefix WPShip Receiver (the plugin's old name) gave connection strings. Still accepted. */
export const LEGACY_CONNECTION_PREFIX = 'wpship1.';
export const KEY_ID_PATTERN = /^wpk_[0-9a-f]{16}$/;
export const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface ConnectionCheckOptions {
  /**
   * Allows plain http. Only for local test servers: the plugin itself refuses
   * http unless the site sets SHIPCOVE_ALLOW_INSECURE, and the engine refuses it
   * for any host that is not this computer.
   */
  allowInsecure?: boolean;
}

/** Normalises a site URL and checks that it is safe to send signed requests to. */
export function normaliseSiteUrl(raw: string, options: ConnectionCheckOptions = {}): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ShipcoveError('CONFIG_INVALID', `The site address "${raw}" is not a valid URL.`);
  }
  if (url.username || url.password) {
    throw new ShipcoveError('CONFIG_INVALID', 'The site address must not contain a user name or password.');
  }
  if (url.search || url.hash) {
    throw new ShipcoveError('CONFIG_INVALID', 'The site address must not contain "?" or "#" parts.');
  }
  if (url.protocol === 'http:') {
    if (!options.allowInsecure || !LOCAL_HOSTS.has(url.hostname)) {
      throw new ShipcoveError(
        'INSECURE_URL',
        `The site address must start with https:// (got ${url.origin}). Shipcove never sends a deployment over plain http.`,
      );
    }
  } else if (url.protocol !== 'https:') {
    throw new ShipcoveError('CONFIG_INVALID', `The site address must start with https:// (got ${url.protocol}).`);
  }
  return url.toString().replace(/\/+$/, '');
}

export function checkConnection(connection: SiteConnection, options: ConnectionCheckOptions = {}): SiteConnection {
  const url = normaliseSiteUrl(connection.url, options);
  const keyId = connection.keyId.trim();
  const secret = connection.secret.trim();
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new ShipcoveError('CONFIG_INVALID', 'The key ID should look like wpk_ followed by 16 letters and digits.');
  }
  if (!SECRET_PATTERN.test(secret)) {
    throw new ShipcoveError('CONFIG_INVALID', 'The secret should be 43 characters long. Copy it again from Settings → Shipcove.');
  }
  return { url, keyId, secret };
}

/** Parses the `shipcove1.` connection string from the plugin's settings page (or a `wpship1.` one from WPShip Receiver). */
export function parseConnectionString(text: string, options: ConnectionCheckOptions = {}): SiteConnection {
  const trimmed = text.trim();
  const prefix = [CONNECTION_PREFIX, LEGACY_CONNECTION_PREFIX].find((p) => trimmed.startsWith(p));
  if (!prefix) {
    throw new ShipcoveError('CONFIG_INVALID', 'A connection string starts with "shipcove1.". Copy it again from Settings → Shipcove.');
  }
  const payload = trimmed.slice(prefix.length);
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) {
    throw new ShipcoveError('CONFIG_INVALID', 'The connection string has characters that do not belong in it. Copy it again.');
  }
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new ShipcoveError('CONFIG_INVALID', 'The connection string is damaged or incomplete. Copy it again.');
  }
  if (typeof data !== 'object' || data === null) {
    throw new ShipcoveError('CONFIG_INVALID', 'The connection string is damaged or incomplete. Copy it again.');
  }
  const record = data as Record<string, unknown>;
  if (record.v !== 1) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'This connection string is for a different Shipcove version. Update the app or the plugin.');
  }
  if (typeof record.url !== 'string' || typeof record.keyId !== 'string' || typeof record.secret !== 'string') {
    throw new ShipcoveError('CONFIG_INVALID', 'The connection string is missing the site address, key ID or secret.');
  }
  return checkConnection({ url: record.url, keyId: record.keyId, secret: record.secret }, options);
}

export function formatConnectionString(connection: SiteConnection): string {
  const json = JSON.stringify({ v: 1, url: connection.url, keyId: connection.keyId, secret: connection.secret });
  return CONNECTION_PREFIX + Buffer.from(json, 'utf8').toString('base64url');
}
