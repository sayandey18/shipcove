import type { HandlerDeps } from '../../src/main/handlers';
import type { UpdateState } from '../../src/shared/updates';
import type { SecretCipher } from '../../src/main/targets-store';

/** Reversible stand-in for safeStorage. Marks output so tests can tell it isn't plain text. */
export function fakeCipher(opts: { available?: boolean; backend?: string; rotate?: boolean } = {}): SecretCipher & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isAsyncEncryptionAvailable: async () => opts.available ?? true,
    encryptStringAsync: async (plain) => {
      calls.push('encrypt');
      return Buffer.from(`ENC:${Buffer.from(plain).toString('hex')}`);
    },
    decryptStringAsync: async (buf) => {
      calls.push('decrypt');
      const text = buf.toString();
      if (!text.startsWith('ENC:')) throw new Error('bad data');
      return { result: Buffer.from(text.slice(4), 'hex').toString(), shouldReEncrypt: !!opts.rotate };
    },
    ...(opts.backend ? { getSelectedStorageBackend: () => opts.backend! } : {}),
  };
}

export const SECRET = 'Zt0abcdefghijklmnopqrstuvwxyz0123456789ABCD'; // 43 chars like the plugin's

/** The update, sign-in and tray parts of HandlerDeps, doing nothing, for tests that don't need them. */
export function quietExtras(): Pick<HandlerDeps, 'updates' | 'loginItem' | 'tray'> {
  const state: UpdateState = { currentVersion: '0.1.0', installKind: 'none', canInstall: false, status: { kind: 'idle' }, installBlocked: false };
  return {
    updates: {
      state: () => state,
      check: async () => state,
      download: async () => state,
      cancelDownload: () => state,
      install: () => undefined,
      configure: () => undefined,
    },
    loginItem: { supported: false, set: async () => undefined },
    tray: { supported: false, apply: () => undefined },
  };
}
