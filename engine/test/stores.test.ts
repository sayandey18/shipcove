import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HistoryStore, type HistoryEntry } from '../src/store/history';
import { createAesGcmCipher, ProfileStore } from '../src/store/profiles';

const SECRET = 'Zt0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN';
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-store-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('saved sites', () => {
  it('never writes the secret in plain text, and gives it back decrypted', async () => {
    const file = path.join(dir, 'sites.json');
    const store = new ProfileStore(file, createAesGcmCipher(randomBytes(32)));
    const saved = await store.save({ name: ' Shop ', connection: { url: 'https://example.com/', keyId: 'wpk_0123456789abcdef', secret: SECRET } });
    expect(saved.name).toBe('Shop');
    expect(saved.siteUrl).toBe('https://example.com');
    expect(JSON.stringify(saved)).not.toContain(SECRET);
    const raw = await readFile(file, 'utf8');
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain(Buffer.from(SECRET).toString('base64'));
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await store.connection(saved.id)).toEqual({ url: 'https://example.com', keyId: 'wpk_0123456789abcdef', secret: SECRET });
  });

  it('keeps the stored secret when only other fields change, and refuses a new key without one', async () => {
    const store = new ProfileStore(path.join(dir, 's.json'), createAesGcmCipher(randomBytes(32)));
    const saved = await store.save({ name: 'A', connection: { url: 'https://a.test', keyId: 'wpk_0123456789abcdef', secret: SECRET } });
    await store.save({ id: saved.id, name: 'B', connection: { url: 'https://a.test', keyId: 'wpk_0123456789abcdef' }, preserveUsers: true });
    expect((await store.get(saved.id))?.name).toBe('B');
    expect((await store.connection(saved.id)).secret).toBe(SECRET);
    await expect(store.save({ id: saved.id, name: 'B', connection: { url: 'https://a.test', keyId: 'wpk_fedcba9876543210' } })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('refuses plain HTTP sites and secrets encrypted another way', async () => {
    const file = path.join(dir, 's.json');
    const store = new ProfileStore(file, createAesGcmCipher(randomBytes(32), 'one'));
    await expect(store.save({ name: 'A', connection: { url: 'http://a.test', keyId: 'wpk_0123456789abcdef', secret: SECRET } })).rejects.toBeTruthy();
    const saved = await store.save({ name: 'A', connection: { url: 'https://a.test', keyId: 'wpk_0123456789abcdef', secret: SECRET } });
    const other = new ProfileStore(file, createAesGcmCipher(randomBytes(32), 'two'));
    await expect(other.connection(saved.id)).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect(await store.remove(saved.id)).toBe(true);
    expect(await store.list()).toEqual([]);
  });

  it('survives concurrent saves without losing one', async () => {
    const store = new ProfileStore(path.join(dir, 's.json'), createAesGcmCipher(randomBytes(32)));
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => store.save({ name: `S${i}`, connection: { url: `https://s${i}.test`, keyId: 'wpk_0123456789abcdef', secret: SECRET } })),
    );
    expect((await store.list()).length).toBe(8);
  });
});

describe('local history', () => {
  const entry = (i: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
    localId: `l${i}`,
    kind: 'deploy',
    siteUrl: 'https://a.test',
    status: 'completed',
    startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    ...extra,
  });

  it('lists newest first, updates by local id and caps its size', async () => {
    const store = new HistoryStore(path.join(dir, 'h.json'), 5);
    for (let i = 0; i < 7; i++) await store.put(entry(i));
    await store.put(entry(6, { status: 'failed' }));
    const list = await store.list();
    expect(list.map((e) => e.localId)).toEqual(['l6', 'l5', 'l4', 'l3', 'l2']);
    expect(list[0]?.status).toBe('failed');
  });
});

describe('AES-GCM secret cipher', () => {
  it('round-trips and refuses a changed or shortened tag', () => {
    const cipher = createAesGcmCipher(randomBytes(32));
    const data = cipher.encrypt(SECRET) as string;
    expect(cipher.decrypt(data)).toBe(SECRET);
    const raw = Buffer.from(data, 'base64');
    const tampered = Buffer.from(raw);
    tampered[12] = (tampered[12] ?? 0) ^ 1;
    expect(() => cipher.decrypt(tampered.toString('base64'))).toThrow();
    expect(() => cipher.decrypt(raw.subarray(0, 28).toString('base64'))).toThrow();
  });
});
