import { describe, expect, it } from 'vitest';
import { formatConnectionString, normaliseSiteUrl, parseConnectionString } from '../src/http/connection';

const SECRET = 'Zt0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN';
const KEY = 'wpk_3f9a1c2b7d4e5f60';

describe('connection strings', () => {
  it('round-trips the plugin format', () => {
    const text = formatConnectionString({ url: 'https://example.com', keyId: KEY, secret: SECRET });
    expect(text.startsWith('shipcove1.')).toBe(true);
    expect(text).not.toContain('=');
    expect(parseConnectionString(`  ${text}\n`)).toEqual({ url: 'https://example.com', keyId: KEY, secret: SECRET });
  });

  it('accepts a string built the way the plugin builds it', () => {
    const json = JSON.stringify({ v: 1, url: 'https://shop.example.org/', keyId: KEY, secret: SECRET });
    const text = 'shipcove1.' + Buffer.from(json).toString('base64url');
    expect(parseConnectionString(text).url).toBe('https://shop.example.org');
  });

  it('rejects damaged or foreign strings with a helpful code', () => {
    expect(() => parseConnectionString('hello')).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(() => parseConnectionString('shipcove1.%%%')).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    const v2 = 'shipcove1.' + Buffer.from(JSON.stringify({ v: 2, url: 'https://a.b', keyId: KEY, secret: SECRET })).toString('base64url');
    expect(() => parseConnectionString(v2)).toThrow(expect.objectContaining({ code: 'PROTOCOL_MISMATCH' }));
    const badKey = 'shipcove1.' + Buffer.from(JSON.stringify({ v: 1, url: 'https://a.b', keyId: 'wpk_XYZ', secret: SECRET })).toString('base64url');
    expect(() => parseConnectionString(badKey)).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
  });

  it('refuses plain http except for localhost test servers', () => {
    expect(() => normaliseSiteUrl('http://example.com')).toThrow(expect.objectContaining({ code: 'INSECURE_URL' }));
    expect(() => normaliseSiteUrl('http://example.com', { allowInsecure: true })).toThrow(expect.objectContaining({ code: 'INSECURE_URL' }));
    expect(normaliseSiteUrl('http://127.0.0.1:8080/', { allowInsecure: true })).toBe('http://127.0.0.1:8080');
    expect(() => normaliseSiteUrl('ftp://example.com')).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(() => normaliseSiteUrl('https://user:pw@example.com')).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(() => normaliseSiteUrl('https://example.com/?x=1')).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
    expect(normaliseSiteUrl('https://Example.com/blog/')).toBe('https://example.com/blog');
  });
});
