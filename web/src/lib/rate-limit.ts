/**
 * A small fixed-window rate limiter kept in memory. On Vercel each server
 * instance keeps its own count, so this slows down a burst from one address
 * rather than giving an exact global limit; Contact Form 7's own spam checks
 * stand behind it.
 */
export function createRateLimiter({ limit, windowMs, maxKeys = 10_000 }: { limit: number; windowMs: number; maxKeys?: number }) {
  const hits = new Map<string, { count: number; reset: number }>();
  return function check(key: string, now = Date.now()): boolean {
    const entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      if (hits.size >= maxKeys) {
        for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
        if (hits.size >= maxKeys) hits.delete(hits.keys().next().value as string);
      }
      hits.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= limit;
  };
}
