import { createHash, createHmac, randomBytes } from 'node:crypto';

/** SHA-256 of an empty body, as every signed GET/DELETE uses it. */
export const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export interface SignInput {
  method: string;
  /** REST route starting with `/shipcove/v1`, no `/wp-json`, no query string. */
  path: string;
  timestamp: number;
  nonce: string;
  body?: Uint8Array | string | undefined;
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** The exact text that PROTOCOL.md §2 says is signed. */
export function stringToSign(input: SignInput): string {
  const bodyHash = input.body === undefined || input.body.length === 0 ? EMPTY_BODY_SHA256 : sha256Hex(input.body);
  return [input.method.toUpperCase(), input.path, String(input.timestamp), input.nonce, bodyHash].join('\n');
}

/**
 * Lowercase hex HMAC-SHA256. The key is the secret string's own ASCII bytes:
 * the protocol says not to base64-decode it.
 */
export function signRequest(secret: string, input: SignInput): string {
  return createHmac('sha256', Buffer.from(secret, 'utf8')).update(stringToSign(input), 'utf8').digest('hex');
}

/** 24 random bytes as base64url: 32 characters of [A-Za-z0-9_-]. */
export function makeNonce(): string {
  return randomBytes(24).toString('base64url');
}

export const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export interface AuthHeaders {
  'X-Shipcove-Key': string;
  'X-Shipcove-Timestamp': string;
  'X-Shipcove-Nonce': string;
  'X-Shipcove-Signature': string;
}

export function authHeaders(
  keyId: string,
  secret: string,
  method: string,
  path: string,
  body: Uint8Array | string | undefined,
  timestamp: number,
  nonce: string = makeNonce(),
): AuthHeaders {
  const signature = signRequest(secret, { method, path, timestamp, nonce, body });
  return {
    'X-Shipcove-Key': keyId,
    'X-Shipcove-Timestamp': String(timestamp),
    'X-Shipcove-Nonce': nonce,
    'X-Shipcove-Signature': signature,
  };
}
