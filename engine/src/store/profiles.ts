import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { ShipcoveError } from '../errors';
import { checkConnection, type SiteConnection } from '../http/connection';
import { FileLock, readJsonFile, writeJsonFile } from './json-file';

/**
 * Encrypts the access-key secret before it touches disk. The Electron app
 * passes one backed by `safeStorage` (Windows DPAPI). The engine has no
 * plain-text fallback on purpose: without a cipher, secrets are not stored.
 */
export interface SecretCipher {
  /** Short name stored next to the data, e.g. "safeStorage". */
  readonly name: string;
  encrypt(plain: string): string | Promise<string>;
  decrypt(data: string): string | Promise<string>;
}

/** AES-256-GCM with a caller-held 32-byte key. Useful when the key itself lives in an OS keychain. */
export function createAesGcmCipher(key: Uint8Array, name = 'aes-256-gcm'): SecretCipher {
  if (key.length !== 32) throw new ShipcoveError('CONFIG_INVALID', 'The encryption key must be 32 bytes.');
  return {
    name,
    encrypt(plain) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    decrypt(data) {
      const raw = Buffer.from(data, 'base64');
      if (raw.length < 29) throw new ShipcoveError('CONFIG_INVALID', 'A stored secret is damaged.');
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(raw.subarray(12, 28));
      try {
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
      } catch {
        throw new ShipcoveError('CONFIG_INVALID', 'A stored secret could not be decrypted on this computer. Enter the connection string again.');
      }
    },
  };
}

/** A saved live site. Never contains the secret. */
export interface SiteProfile {
  id: string;
  name: string;
  siteUrl: string;
  keyId: string;
  /** The Studio site this profile publishes, if the user linked one. */
  studioSitePath?: string;
  preserveUsers: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredProfile extends SiteProfile {
  secret: { cipher: string; data: string };
}

interface ProfileFile {
  version: 1;
  profiles: StoredProfile[];
}

export interface SaveProfileInput {
  id?: string;
  name: string;
  /** The full connection; `secret` may be omitted when updating to keep the stored one. */
  connection: Omit<SiteConnection, 'secret'> & { secret?: string };
  studioSitePath?: string | undefined;
  preserveUsers?: boolean;
}

/** Saved WordPress target sites, with secrets encrypted by the given cipher. */
export class ProfileStore {
  private readonly lock = new FileLock();

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher,
    private readonly options: { allowInsecure?: boolean } = {},
  ) {}

  async list(): Promise<SiteProfile[]> {
    return (await this.load()).profiles.map(publicProfile);
  }

  async get(id: string): Promise<SiteProfile | undefined> {
    const found = (await this.load()).profiles.find((p) => p.id === id);
    return found ? publicProfile(found) : undefined;
  }

  /** The decrypted connection, for handing straight to deploy(). */
  async connection(id: string): Promise<SiteConnection> {
    const found = (await this.load()).profiles.find((p) => p.id === id);
    if (!found) throw new ShipcoveError('CONFIG_INVALID', 'That saved site no longer exists.');
    if (found.secret.cipher !== this.cipher.name) {
      throw new ShipcoveError('CONFIG_INVALID', `The secret for "${found.name}" was saved with a different encryption method. Enter the connection string again.`);
    }
    const secret = await this.cipher.decrypt(found.secret.data);
    return { url: found.siteUrl, keyId: found.keyId, secret };
  }

  async save(input: SaveProfileInput): Promise<SiteProfile> {
    return this.lock.run(async () => {
      const data = await this.load();
      const existing = input.id ? data.profiles.find((p) => p.id === input.id) : undefined;
      if (input.id && !existing) throw new ShipcoveError('CONFIG_INVALID', 'That saved site no longer exists.');
      const name = input.name.trim();
      if (!name) throw new ShipcoveError('CONFIG_INVALID', 'Give the site a name.');
      let secretField = existing?.secret;
      let secret = input.connection.secret;
      if (secret === undefined) {
        if (!existing) throw new ShipcoveError('CONFIG_INVALID', 'The secret is missing.');
        if (existing.keyId !== input.connection.keyId.trim()) {
          throw new ShipcoveError('CONFIG_INVALID', 'A new key ID needs its secret too.');
        }
        secret = 'x'.repeat(43); // placeholder for the format check only; the stored secret is kept
      }
      const checked = checkConnection(
        { url: input.connection.url, keyId: input.connection.keyId, secret },
        { allowInsecure: this.options.allowInsecure ?? false },
      );
      if (input.connection.secret !== undefined) {
        secretField = { cipher: this.cipher.name, data: await this.cipher.encrypt(checked.secret) };
      }
      const now = new Date().toISOString();
      const profile: StoredProfile = {
        id: existing?.id ?? randomUUID(),
        name,
        siteUrl: checked.url,
        keyId: checked.keyId,
        preserveUsers: input.preserveUsers ?? existing?.preserveUsers ?? false,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        secret: secretField as StoredProfile['secret'],
      };
      const linked = input.studioSitePath ?? existing?.studioSitePath;
      if (linked) profile.studioSitePath = linked;
      data.profiles = existing ? data.profiles.map((p) => (p.id === profile.id ? profile : p)) : [...data.profiles, profile];
      await writeJsonFile(this.file, data);
      return publicProfile(profile);
    });
  }

  async remove(id: string): Promise<boolean> {
    return this.lock.run(async () => {
      const data = await this.load();
      const before = data.profiles.length;
      data.profiles = data.profiles.filter((p) => p.id !== id);
      if (data.profiles.length === before) return false;
      await writeJsonFile(this.file, data);
      return true;
    });
  }

  private async load(): Promise<ProfileFile> {
    const data = await readJsonFile<ProfileFile>(this.file, { version: 1, profiles: [] });
    if (data.version !== 1 || !Array.isArray(data.profiles)) {
      throw new ShipcoveError('CONFIG_INVALID', `The saved sites file ${this.file} is from another version or damaged.`);
    }
    return data;
  }
}

function publicProfile(stored: StoredProfile): SiteProfile {
  const { secret: _secret, ...rest } = stored;
  return { ...rest };
}
