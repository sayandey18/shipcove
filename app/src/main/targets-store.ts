import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { AppError } from './errors';
import { hasErrors, normaliseProductionUrl, validateTargetInput } from '../shared/validation';
import type { ConnectionResult, StorageStatus, TargetInput, TargetPublic } from '../shared/types';
import type { TargetCredentials } from './engine/adapter';

/** The subset of Electron's safeStorage we use, so tests can supply their own. */
export interface SecretCipher {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plain: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
  /** Linux only in Electron. */
  getSelectedStorageBackend?(): string;
}

interface StoredTarget {
  id: string;
  name: string;
  productionUrl: string;
  keyId: string;
  /** base64 of safeStorage.encryptString(secret). Never the plain secret. */
  secretEnc: string;
  createdAt: string;
  updatedAt: string;
  lastConnection?: ConnectionResult;
}

interface StoreFile {
  version: 1;
  targets: StoredTarget[];
}

/**
 * Saved target hosts. Secrets are encrypted with the OS keystore through
 * Electron safeStorage (DPAPI on Windows) and are only decrypted in the main
 * process when the engine needs them. The renderer only ever gets TargetPublic.
 */
export class TargetsStore {
  private cache: StoreFile | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher,
  ) {}

  async storageStatus(): Promise<StorageStatus> {
    const available = await this.cipher.isAsyncEncryptionAvailable();
    // Read the backend after the encryptor initialised; before that Linux reports "unknown".
    const backend = this.cipher.getSelectedStorageBackend?.();
    return {
      // basic_text is a hard-coded key, not real protection, so we refuse it.
      available: available && backend !== 'basic_text',
      ...(backend ? { backend } : {}),
    };
  }

  async list(): Promise<TargetPublic[]> {
    const data = await this.load();
    return data.targets.map(toPublic);
  }

  async create(input: TargetInput): Promise<TargetPublic> {
    const clean = this.check(input, true);
    const now = new Date().toISOString();
    const target: StoredTarget = {
      id: randomUUID(),
      name: clean.name,
      productionUrl: clean.productionUrl,
      keyId: clean.keyId,
      secretEnc: await this.encrypt(clean.secret!),
      createdAt: now,
      updatedAt: now,
    };
    await this.mutate((data) => {
      if (data.targets.some((t) => t.productionUrl === target.productionUrl && t.keyId === target.keyId))
        throw new AppError('TARGET_DUPLICATE', 'A target with this URL and key ID is already saved.');
      data.targets.push(target);
    });
    return toPublic(target);
  }

  async update(id: string, input: TargetInput): Promise<TargetPublic> {
    const clean = this.check(input, false);
    const secretEnc = clean.secret ? await this.encrypt(clean.secret) : undefined;
    let updated: StoredTarget | undefined;
    await this.mutate((data) => {
      const t = data.targets.find((x) => x.id === id);
      if (!t) throw new AppError('TARGET_NOT_FOUND', 'That target no longer exists.');
      const connectionChanged = t.productionUrl !== clean.productionUrl || t.keyId !== clean.keyId || !!clean.secret;
      t.name = clean.name;
      t.productionUrl = clean.productionUrl;
      t.keyId = clean.keyId;
      if (secretEnc) t.secretEnc = secretEnc;
      if (connectionChanged) delete t.lastConnection;
      t.updatedAt = new Date().toISOString();
      updated = t;
    });
    return toPublic(updated!);
  }

  async remove(id: string): Promise<void> {
    await this.mutate((data) => {
      const before = data.targets.length;
      data.targets = data.targets.filter((t) => t.id !== id);
      if (data.targets.length === before) throw new AppError('TARGET_NOT_FOUND', 'That target no longer exists.');
    });
  }

  async recordConnection(id: string, result: ConnectionResult): Promise<void> {
    await this.mutate((data) => {
      const t = data.targets.find((x) => x.id === id);
      if (t) t.lastConnection = result;
    });
  }

  async get(id: string): Promise<TargetPublic> {
    const data = await this.load();
    const t = data.targets.find((x) => x.id === id);
    if (!t) throw new AppError('TARGET_NOT_FOUND', 'That target no longer exists.');
    return toPublic(t);
  }

  /** Main process only. Decrypts the secret for one engine call. */
  async credentials(id: string): Promise<TargetCredentials> {
    const data = await this.load();
    const t = data.targets.find((x) => x.id === id);
    if (!t) throw new AppError('TARGET_NOT_FOUND', 'That target no longer exists.');
    if (!(await this.cipher.isAsyncEncryptionAvailable()))
      throw new AppError('SECURE_STORAGE_UNAVAILABLE', "The operating system's secure storage isn't available, so the saved secret can't be read.");
    let secret: string;
    try {
      const decrypted = await this.cipher.decryptStringAsync(Buffer.from(t.secretEnc, 'base64'));
      secret = decrypted.result;
      if (decrypted.shouldReEncrypt) {
        // The OS rotated its key; store the secret under the new one. Failure here isn't fatal.
        const fresh = await this.encrypt(secret).catch(() => null);
        if (fresh)
          await this.mutate((data) => {
            const x = data.targets.find((y) => y.id === id);
            if (x) x.secretEnc = fresh;
          }).catch(() => undefined);
      }
    } catch {
      throw new AppError(
        'SECRET_UNREADABLE',
        "The saved secret for this target can't be decrypted.",
        'This happens after moving the app to another user account or computer, or after the desktop keyring was reset. Edit the target and paste the secret again.',
      );
    }
    return { productionUrl: t.productionUrl, keyId: t.keyId, secret };
  }

  private check(input: TargetInput, requireSecret: boolean) {
    const errors = validateTargetInput(input, requireSecret);
    if (hasErrors(errors)) {
      const first = Object.values(errors)[0]!;
      throw new AppError('INVALID_INPUT', first);
    }
    return {
      name: input.name.trim(),
      productionUrl: normaliseProductionUrl(input.productionUrl)!,
      keyId: input.keyId.trim(),
      secret: input.secret || undefined,
    };
  }

  private async encrypt(secret: string): Promise<string> {
    if (!(await this.storageStatus()).available)
      throw new AppError(
        'SECURE_STORAGE_UNAVAILABLE',
        "Secrets can't be saved because the operating system's secure storage isn't available.",
        'On Windows this uses your account\'s data protection (DPAPI). On Linux, a keyring such as GNOME Keyring or KWallet is required.',
      );
    return (await this.cipher.encryptStringAsync(secret)).toString('base64');
  }

  private async load(): Promise<StoreFile> {
    if (this.cache) return this.cache;
    let raw: string;
    try {
      raw = await fs.readFile(this.file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      this.cache = { version: 1, targets: [] };
      return this.cache;
    }
    try {
      const parsed = JSON.parse(raw) as StoreFile;
      if (parsed?.version !== 1 || !Array.isArray(parsed.targets)) throw new Error('unexpected format');
      this.cache = parsed;
    } catch {
      // Keep the unreadable file for inspection rather than overwriting it silently.
      await fs.rename(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => undefined);
      this.cache = { version: 1, targets: [] };
    }
    return this.cache;
  }

  /** Serialises writes and writes atomically (temp file then rename). */
  private async mutate(change: (data: StoreFile) => void): Promise<void> {
    const run = async () => {
      const data = await this.load();
      const draft: StoreFile = JSON.parse(JSON.stringify(data));
      change(draft);
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(draft, null, 2), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, this.file);
      this.cache = draft;
    };
    const next = this.writing.then(run, run);
    this.writing = next.catch(() => undefined);
    return next;
  }
}

function toPublic(t: StoredTarget): TargetPublic {
  return {
    id: t.id,
    name: t.name,
    productionUrl: t.productionUrl,
    keyId: t.keyId,
    hasSecret: !!t.secretEnc,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    ...(t.lastConnection ? { lastConnection: t.lastConnection } : {}),
  };
}
