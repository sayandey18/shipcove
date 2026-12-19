import "server-only";
import { env } from "../env";
import { rerenderingLivePage } from "../live-page";

/**
 * The WordPress REST client, after next-wp's lib/wordpress.ts:
 * wpFetch throws, wpFetchGraceful returns null so pages still render from the
 * approved copy when WordPress is down or not set up (at build time, in
 * development and in draft preview; a live page keeps its last good version). Every call is cached by Next.js with
 * cache tags that the revalidation webhook clears.
 */

export class WordPressAPIError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = "WordPressAPIError";
  }
}

export class WordPressNotConfiguredError extends Error {
  constructor() {
    super("WORDPRESS_URL is not set");
    this.name = "WordPressNotConfiguredError";
  }
}

export type FetchOptions = {
  tags: string[];
  /** Seconds before a cached answer is refreshed even without a webhook. */
  revalidate?: number;
  /** Draft preview: authenticated, never cached. */
  draft?: boolean;
  timeoutMs?: number;
};

export const DEFAULT_REVALIDATE = 3600;
const USER_AGENT = "Shipcove-Website/1.0 (+https://github.com/sayandey18/shipcove)";

export function wpUrl(path: string, query: Record<string, string | number | undefined> = {}): string {
  const base = env().wordpressUrl;
  if (!base) throw new WordPressNotConfiguredError();
  const url = new URL(`${base}/wp-json/${path.replace(/^\/+/, "")}`);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  return url.toString();
}

export async function wpFetch<T = unknown>(
  path: string,
  query: Record<string, string | number | undefined>,
  opts: FetchOptions,
): Promise<{ data: T; headers: Headers }> {
  // The site's own routes include drafts only when asked and signed in.
  const url = wpUrl(path, opts.draft && path.startsWith("shipcove-site/") ? { ...query, preview: 1 } : query);
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": USER_AGENT };
  const preview = env().previewAuth;
  if (opts.draft && preview) {
    headers.Authorization = `Basic ${Buffer.from(`${preview.user}:${preview.password}`).toString("base64")}`;
  }
  const init: RequestInit & { next?: { tags: string[]; revalidate: number } } = {
    headers,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
  };
  if (opts.draft) init.cache = "no-store";
  else init.next = { tags: ["wp", ...opts.tags], revalidate: opts.revalidate ?? DEFAULT_REVALIDATE };

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    const reason = err instanceof Error && err.name === "TimeoutError" ? "timed out" : "could not be reached";
    throw new WordPressAPIError(`WordPress ${reason}`, 0, path);
  }
  if (!res.ok) {
    throw new WordPressAPIError(`WordPress answered ${res.status} ${res.statusText}`, res.status, path);
  }
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) {
    // A firewall or challenge page, not WordPress.
    throw new WordPressAPIError(`WordPress answered with ${type || "no content type"}, not JSON`, res.status, path);
  }
  return { data: (await res.json()) as T, headers: res.headers };
}

/** Like wpFetch, but logs the problem and returns null instead of throwing (see above for when it still throws). */
export async function wpFetchGraceful<T = unknown>(
  path: string,
  query: Record<string, string | number | undefined>,
  opts: FetchOptions,
): Promise<T | null> {
  if (!env().wordpressUrl) return null;
  try {
    return (await wpFetch<T>(path, query, opts)).data;
  } catch (err) {
    const reason = `[wordpress] ${path}: ${err instanceof Error ? err.message : String(err)}`;
    // On a live site, keep the page built from the last good answer.
    if (!opts.draft && rerenderingLivePage()) throw new Error(`${reason}; keeping the last good page`);
    console.warn(`${reason}; using the approved copy`);
    return null;
  }
}
