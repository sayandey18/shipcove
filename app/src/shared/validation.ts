import type { TargetInput } from './types';

export const LIMITS = {
  nameMax: 80,
  keyIdMax: 64,
  secretMin: 32,
  secretMax: 512,
  pathMax: 1024,
} as const;

export type FieldErrors = Partial<Record<keyof TargetInput, string>>;

const KEY_ID_RE = /^[A-Za-z0-9._-]{3,64}$/;

/**
 * Normalises a production URL: https only, no credentials, query or fragment,
 * no trailing slash. Returns null when the URL is not acceptable.
 */
export function normaliseProductionUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  if (!url.hostname || url.hostname.includes('..')) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

/**
 * Validates a target form. `requireSecret` is true on create; on edit an empty
 * secret means "keep the stored one".
 */
export function validateTargetInput(input: TargetInput, requireSecret: boolean): FieldErrors {
  const errors: FieldErrors = {};
  const name = input.name?.trim() ?? '';
  if (!name) errors.name = 'Give this target a name.';
  else if (name.length > LIMITS.nameMax) errors.name = `Keep the name under ${LIMITS.nameMax} characters.`;

  if (!input.productionUrl?.trim()) errors.productionUrl = 'Enter the production site URL.';
  else if (!normaliseProductionUrl(input.productionUrl))
    errors.productionUrl = 'Use a plain https:// URL with no login, query or #fragment.';

  const keyId = input.keyId?.trim() ?? '';
  if (!keyId) errors.keyId = 'Enter the key ID shown in the receiver plugin settings.';
  else if (!KEY_ID_RE.test(keyId)) errors.keyId = 'Key IDs use 3 to 64 letters, digits, dots, dashes or underscores.';

  const secret = input.secret ?? '';
  if (requireSecret && !secret) errors.secret = 'Paste the shared secret from the receiver plugin.';
  else if (secret && (secret.length < LIMITS.secretMin || secret.length > LIMITS.secretMax))
    errors.secret = `The secret should be ${LIMITS.secretMin} to ${LIMITS.secretMax} characters.`;
  else if (secret && /\s/.test(secret)) errors.secret = 'The secret cannot contain spaces or line breaks.';

  return errors;
}

/**
 * The errors a target form should show after its fields change. Before the
 * first save attempt the form shows none. After it, every change validates the
 * form again, so an error goes away as soon as its field is fixed (and a field
 * that becomes wrong shows its error straight away).
 */
export function liveTargetErrors(input: TargetInput, requireSecret: boolean, attemptedSave: boolean): FieldErrors {
  return attemptedSave ? validateTargetInput(input, requireSecret) : {};
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** A JSON object (not null, not an array) whose keys can be read safely. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Ids we hand out are UUIDs; anything else coming over IPC is rejected. */
export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(id);
}

const CONNECTION_PREFIX = 'shipcove1.';

/**
 * Parses the connection string the receiver plugin shows when a key is created:
 * "shipcove1." + base64url(JSON {v:1,url,keyId,secret}). Returns null if it isn't one.
 */
export function parseConnectionString(raw: string): Required<Pick<TargetInput, 'productionUrl' | 'keyId' | 'secret'>> | null {
  const text = raw.trim();
  if (!text.startsWith(CONNECTION_PREFIX) || text.length > 4096) return null;
  const b64 = text.slice(CONNECTION_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+$/.test(b64)) return null;
  let json: unknown;
  try {
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  if (o.v !== 1 || typeof o.url !== 'string' || typeof o.keyId !== 'string' || typeof o.secret !== 'string') return null;
  return { productionUrl: o.url, keyId: o.keyId, secret: o.secret };
}
