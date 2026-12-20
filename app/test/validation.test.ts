import { describe, expect, it } from 'vitest';
import { hasErrors, isValidId, liveTargetErrors, normaliseProductionUrl, parseConnectionString, validateTargetInput } from '../src/shared/validation';
import { SECRET } from './helpers/fakes';

describe('normaliseProductionUrl', () => {
  it('accepts https and strips trailing slashes', () => {
    expect(normaliseProductionUrl('https://example.com/')).toBe('https://example.com');
    expect(normaliseProductionUrl(' https://example.com/blog// ')).toBe('https://example.com/blog');
    expect(normaliseProductionUrl('https://example.com:8443')).toBe('https://example.com:8443');
  });
  it('rejects http, credentials, queries and junk', () => {
    expect(normaliseProductionUrl('http://example.com')).toBeNull();
    expect(normaliseProductionUrl('https://user:pw@example.com')).toBeNull();
    expect(normaliseProductionUrl('https://example.com/?a=1')).toBeNull();
    expect(normaliseProductionUrl('https://example.com/#x')).toBeNull();
    expect(normaliseProductionUrl('example.com')).toBeNull();
    expect(normaliseProductionUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('validateTargetInput', () => {
  const good = { name: 'Prod', productionUrl: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET };
  it('passes a valid target', () => {
    expect(validateTargetInput(good, true)).toEqual({});
  });
  it('requires a secret only on create', () => {
    expect(validateTargetInput({ ...good, secret: '' }, true).secret).toBeDefined();
    expect(validateTargetInput({ ...good, secret: '' }, false)).toEqual({});
  });
  it('flags every bad field', () => {
    const e = validateTargetInput({ name: ' ', productionUrl: 'http://x', keyId: 'a b', secret: 'short' }, true);
    expect(Object.keys(e).sort()).toEqual(['keyId', 'name', 'productionUrl', 'secret']);
    expect(hasErrors(e)).toBe(true);
  });
  it('rejects secrets with whitespace', () => {
    expect(validateTargetInput({ ...good, secret: `${SECRET} ` }, true).secret).toBeDefined();
  });
});

describe('liveTargetErrors (the add/edit target form)', () => {
  const good = { name: 'Prod', productionUrl: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET };
  const empty = { name: '', productionUrl: 'https://', keyId: '', secret: '' };

  it('shows nothing while typing before the first save', () => {
    expect(liveTargetErrors(empty, true, false)).toEqual({});
  });

  it('clears each error as soon as its field is fixed after a failed save', () => {
    let form = { ...empty };
    expect(Object.keys(liveTargetErrors(form, true, true)).sort()).toEqual(['keyId', 'name', 'productionUrl', 'secret']);
    form = { ...form, name: good.name };
    expect(liveTargetErrors(form, true, true).name).toBeUndefined();
    form = { ...form, productionUrl: good.productionUrl };
    expect(liveTargetErrors(form, true, true).productionUrl).toBeUndefined();
    form = { ...form, keyId: good.keyId };
    expect(liveTargetErrors(form, true, true).keyId).toBeUndefined();
    form = { ...form, secret: good.secret };
    expect(liveTargetErrors(form, true, true)).toEqual({});
  });

  it('shows a new error straight away once a save was tried', () => {
    expect(liveTargetErrors({ ...good, productionUrl: 'http://example.com' }, true, true).productionUrl).toBeDefined();
  });

  it('keeps the edit rule that an empty secret is fine', () => {
    expect(liveTargetErrors({ ...good, secret: '' }, false, true)).toEqual({});
  });
});

describe('parseConnectionString', () => {
  const encode = (o: unknown) => 'shipcove1.' + Buffer.from(JSON.stringify(o)).toString('base64url');
  it('decodes the plugin connection string', () => {
    const s = encode({ v: 1, url: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET });
    expect(parseConnectionString(s)).toEqual({ productionUrl: 'https://example.com', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET });
  });
  it('rejects other versions and garbage', () => {
    expect(parseConnectionString(encode({ v: 2, url: 'https://a', keyId: 'k', secret: 's' }))).toBeNull();
    expect(parseConnectionString('shipcove1.!!!')).toBeNull();
    expect(parseConnectionString('hello')).toBeNull();
    expect(parseConnectionString(encode({ v: 1, url: 5 }))).toBeNull();
  });
});

describe('isValidId', () => {
  it('accepts uuids and server job ids', () => {
    expect(isValidId('3b1f6c1e-1d2a-4f5b-9c3d-0a1b2c3d4e5f')).toBe(true);
    expect(isValidId('01jf0000000000000000000000')).toBe(true);
  });
  it('rejects paths and non-strings', () => {
    expect(isValidId('../etc')).toBe(false);
    expect(isValidId('a/b')).toBe(false);
    expect(isValidId(42)).toBe(false);
    expect(isValidId('')).toBe(false);
  });
});
