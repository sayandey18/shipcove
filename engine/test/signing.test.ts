import { describe, expect, it } from 'vitest';
import { EMPTY_BODY_SHA256, authHeaders, makeNonce, NONCE_PATTERN, signRequest, stringToSign } from '../src/http/signing';

// Expected values were computed independently of the engine (Python's hmac/hashlib, and
// Node's crypto module for the /shipcove/v1 paths).
const SECRET = 'Zt0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN';
const NONCE = 'nonce_abcdefghijklmnop';

describe('request signing (PROTOCOL.md §2)', () => {
  it('signs a JSON POST exactly as the protocol describes', () => {
    expect(
      signRequest(SECRET, { method: 'post', path: '/shipcove/v1/deployments', timestamp: 1765720000, nonce: NONCE, body: '{"a":1}' }),
    ).toBe('9219d06a9b462e8a7e6283a0e2537b8593f3eb71d1bbb9bd5dc466db35ec7cdf');
  });

  it('uses the SHA-256 of an empty body for GET', () => {
    expect(EMPTY_BODY_SHA256).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    const input = { method: 'GET', path: '/shipcove/v1/status', timestamp: 1765720000, nonce: NONCE };
    expect(stringToSign(input)).toBe(`GET\n/shipcove/v1/status\n1765720000\n${NONCE}\n${EMPTY_BODY_SHA256}`);
    expect(signRequest(SECRET, input)).toBe('7362221797bb80a0c59d308986fa0a31246c20b9ce07be557c8524ddc666dba6');
    expect(signRequest(SECRET, { ...input, body: new Uint8Array() })).toBe(signRequest(SECRET, input));
  });

  it('signs binary bodies by their bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 255]);
    const a = signRequest(SECRET, { method: 'PUT', path: '/shipcove/v1/deployments/x/chunks/0', timestamp: 1, nonce: NONCE, body: bytes });
    const b = signRequest(SECRET, { method: 'PUT', path: '/shipcove/v1/deployments/x/chunks/0', timestamp: 1, nonce: NONCE, body: new Uint8Array([0, 1, 2, 254]) });
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('makes nonces the server accepts, and never the same twice', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const nonce = makeNonce();
      expect(nonce).toMatch(NONCE_PATTERN);
      expect(nonce.length).toBeGreaterThanOrEqual(32);
      seen.add(nonce);
    }
    expect(seen.size).toBe(500);
  });

  it('builds the four headers', () => {
    const headers = authHeaders('wpk_0123456789abcdef', SECRET, 'GET', '/shipcove/v1/status', undefined, 1765720000, NONCE);
    expect(headers).toEqual({
      'X-Shipcove-Key': 'wpk_0123456789abcdef',
      'X-Shipcove-Timestamp': '1765720000',
      'X-Shipcove-Nonce': NONCE,
      'X-Shipcove-Signature': '7362221797bb80a0c59d308986fa0a31246c20b9ce07be557c8524ddc666dba6',
    });
  });
});
