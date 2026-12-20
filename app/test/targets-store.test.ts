import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TargetsStore } from '../src/main/targets-store';
import { fakeCipher, SECRET } from './helpers/fakes';

let dir: string;
let file: string;
const input = { name: 'Prod', productionUrl: 'https://example.com/', keyId: 'wpk_3f9a1c2b7d4e5f60', secret: SECRET };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-test-'));
  file = path.join(dir, 'targets.json');
});
afterEach(async () => rm(dir, { recursive: true, force: true }));

describe('TargetsStore', () => {
  it('saves targets without the plain secret and never returns it', async () => {
    const store = new TargetsStore(file, fakeCipher());
    const saved = await store.create(input);
    expect(saved).not.toHaveProperty('secret');
    expect(saved).not.toHaveProperty('secretEnc');
    expect(saved.productionUrl).toBe('https://example.com');
    expect(saved.hasSecret).toBe(true);

    const raw = await readFile(file, 'utf8');
    expect(raw).not.toContain(SECRET);
    for (const t of await store.list()) expect(Object.keys(t)).not.toContain('secretEnc');
  });

  it('decrypts credentials for the main process only', async () => {
    const store = new TargetsStore(file, fakeCipher());
    const { id } = await store.create(input);
    // A fresh instance reads from disk.
    const again = new TargetsStore(file, fakeCipher());
    expect(await again.credentials(id)).toEqual({ productionUrl: 'https://example.com', keyId: input.keyId, secret: SECRET });
  });

  it('refuses to save when secure storage is missing or is basic_text', async () => {
    await expect(new TargetsStore(file, fakeCipher({ available: false })).create(input)).rejects.toMatchObject({ code: 'SECURE_STORAGE_UNAVAILABLE' });
    await expect(new TargetsStore(file, fakeCipher({ backend: 'basic_text' })).create(input)).rejects.toMatchObject({ code: 'SECURE_STORAGE_UNAVAILABLE' });
    expect(await new TargetsStore(file, fakeCipher()).list()).toEqual([]);
  });

  it('keeps the stored secret when an edit leaves it empty, and clears the last test when the connection changes', async () => {
    const cipher = fakeCipher();
    const store = new TargetsStore(file, cipher);
    const { id } = await store.create(input);
    await store.recordConnection(id, { ok: true, checkedAt: 'now', message: 'ok' });
    expect((await store.get(id)).lastConnection?.ok).toBe(true);

    await store.update(id, { name: 'Renamed', productionUrl: input.productionUrl, keyId: input.keyId });
    expect((await store.get(id)).lastConnection?.ok).toBe(true);
    expect((await store.credentials(id)).secret).toBe(SECRET);

    await store.update(id, { name: 'Renamed', productionUrl: 'https://other.example.com', keyId: input.keyId });
    expect((await store.get(id)).lastConnection).toBeUndefined();
  });

  it('rejects invalid input and duplicates', async () => {
    const store = new TargetsStore(file, fakeCipher());
    await expect(store.create({ ...input, productionUrl: 'http://example.com' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await store.create(input);
    await expect(store.create({ ...input, name: 'Again' })).rejects.toMatchObject({ code: 'TARGET_DUPLICATE' });
  });

  it('explains when a secret cannot be decrypted (moved to another user or PC)', async () => {
    const store = new TargetsStore(file, fakeCipher());
    const { id } = await store.create(input);
    const data = JSON.parse(await readFile(file, 'utf8'));
    data.targets[0].secretEnc = Buffer.from('garbage').toString('base64');
    await writeFile(file, JSON.stringify(data));
    await expect(new TargetsStore(file, fakeCipher()).credentials(id)).rejects.toMatchObject({ code: 'SECRET_UNREADABLE' });
  });

  it('re-encrypts when the OS asks for it', async () => {
    const store = new TargetsStore(file, fakeCipher());
    const { id } = await store.create(input);
    const rotating = fakeCipher({ rotate: true });
    expect((await new TargetsStore(file, rotating).credentials(id)).secret).toBe(SECRET);
    expect(rotating.calls).toEqual(['decrypt', 'encrypt']);
  });

  it('moves a corrupt file aside instead of overwriting it silently', async () => {
    await writeFile(file, '{not json');
    const store = new TargetsStore(file, fakeCipher());
    expect(await store.list()).toEqual([]);
    expect((await readdir(dir)).some((n) => n.startsWith('targets.json.corrupt-'))).toBe(true);
  });

  it('serialises concurrent writes', async () => {
    const store = new TargetsStore(file, fakeCipher());
    await Promise.all(
      Array.from({ length: 5 }, (_, i) => store.create({ ...input, keyId: `wpk_000000000000000${i}`, name: `T${i}` })),
    );
    expect(await new TargetsStore(file, fakeCipher()).list()).toHaveLength(5);
  });
});
