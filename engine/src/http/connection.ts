import { WPShipError } from '../errors';

/** What the plugin's Settings → WPShip page shows once per access key. */
export interface SiteConnection {
  /** The site's home URL, without a trailing slash. */
  url: string;
  keyId: string;
  secret: string;
}

export const CONNECTION_PREFIX = 'wpship1.';
export const KEY_ID_PATTERN = /^wpk_[0-9a-f]{16}$/;
export const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface ConnectionCheckOptions {
  /**
   * Allows plain http. Only for local test servers: the plugin itself refuses
   * http unless the site sets WPSHIP_ALLOW_INSECURE, and the engine refuses it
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
    throw new WPShipError('CONFIG_INVALID', `The site address "${raw}" is not a valid URL.`);
  }
  if (url.username || url.password) {
    throw new WPShipError('CONFIG_INVALID', 'The site address must not contain a user name or password.');
  }
  if (url.search || url.hash) {
    throw new WPShipError('CONFIG_INVALID', 'The site address must not contain "?" or "#" parts.');
  }
  if (url.protocol === 'http:') {
    if (!options.allowInsecure || !LOCAL_HOSTS.has(url.hostname)) {
      throw new WPShipError(
        'INSECURE_URL',
        `The site address must start with https:// (got ${url.origin}). WPShip never sends a deployment over plain http.`,
      );
    }
  } else if (url.protocol !== 'https:') {
    throw new WPShipError('CONFIG_INVALID', `The site address must start with https:// (got ${url.protocol}).`);
  }
  return url.toString().replace(/\/+$/, '');
}

export function checkConnection(connection: SiteConnection, options: ConnectionCheckOptions = {}): SiteConnection {
  const url = normaliseSiteUrl(connection.url, options);
  const keyId = connection.keyId.trim();
  const secret = connection.secret.trim();
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new WPShipError('CONFIG_INVALID', 'The key ID should look like wpk_ followed by 16 letters and digits.');
  }
  if (!SECRET_PATTERN.test(secret)) {
    throw new WPShipError('CONFIG_INVALID', 'The secret should be 43 characters long. Copy it again from Settings → WPShip.');
  }
  return { url, keyId, secret };
}

/** Parses the `wpship1.` connection string from the plugin's settings page. */
export function parseConnectionString(text: string, options: ConnectionCheckOptions = {}): SiteConnection {
  const trimmed = text.trim();
  if (!trimmed.startsWith(CONNECTION_PREFIX)) {
    throw new WPShipError('CONFIG_INVALID', 'A connection string starts with "wpship1.". Copy it again from Settings → WPShip.');
  }
  const payload = trimmed.slice(CONNECTION_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) {
    throw new WPShipError('CONFIG_INVALID', 'The connection string has characters that do not belong in it. Copy it again.');
  }
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new WPShipError('CONFIG_INVALID', 'The connection string is damaged or incomplete. Copy it again.');
  }
  if (typeof data !== 'object' || data === null) {
    throw new WPShipError('CONFIG_INVALID', 'The connection string is damaged or incomplete. Copy it again.');
  }
  const record = data as Record<string, unknown>;
  if (record.v !== 1) {
    throw new WPShipError('PROTOCOL_MISMATCH', 'This connection string is for a different WPShip version. Update the app or the plugin.');
  }
  if (typeof record.url !== 'string' || typeof record.keyId !== 'string' || typeof record.secret !== 'string') {
    throw new WPShipError('CONFIG_INVALID', 'The connection string is missing the site address, key ID or secret.');
  }
  return checkConnection({ url: record.url, keyId: record.keyId, secret: record.secret }, options);
}

export function formatConnectionString(connection: SiteConnection): string {
  const json = JSON.stringify({ v: 1, url: connection.url, keyId: connection.keyId, secret: connection.secret });
  return CONNECTION_PREFIX + Buffer.from(json, 'utf8').toString('base64url');
}
