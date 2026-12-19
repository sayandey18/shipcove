import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed messages between WordPress and this site (the change webhook and the
 * preview link). The signature is HMAC-SHA256 over "<timestamp>.<payload>"
 * with a shared secret, compared in constant time. A message older or newer
 * than five minutes is refused, so a captured one can't be replayed later.
 */

export const MAX_SKEW_SECONDS = 300;

export function sign(secret: string, timestamp: string, payload: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

export type VerifyResult = { ok: true } | { ok: false; reason: "missing" | "stale" | "mismatch" };

export function verify(
  secret: string,
  timestamp: string | null,
  signature: string | null,
  payload: string,
  now = Math.floor(Date.now() / 1000),
  maxSkew = MAX_SKEW_SECONDS,
): VerifyResult {
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return { ok: false, reason: "missing" };
  }
  if (Math.abs(now - Number(timestamp)) > maxSkew) return { ok: false, reason: "stale" };
  const expected = Buffer.from(sign(secret, timestamp, payload), "hex");
  const given = Buffer.from(signature.toLowerCase(), "hex");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "mismatch" };
  return { ok: true };
}
