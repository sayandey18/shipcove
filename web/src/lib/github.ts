import "server-only";
import { z } from "zod";
import { fallbackRelease } from "@/content/release";
import { env } from "./env";

/**
 * The newest Shipcove release on GitHub: version, file names, sizes, links and
 * checksums for the Download page and structured data. Nothing about
 * downloads is typed into WordPress, so the site can't show a version that
 * doesn't exist. Cached for an hour under the tag gh:releases.
 */

export type ReleaseAsset = { name: string; url: string; size: number; sha256: string };

export type Release = {
  version: string;
  tag: string;
  url: string;
  publishedAt: string;
  pluginVersion: string;
  assets: {
    windows?: ReleaseAsset;
    deb?: ReleaseAsset;
    appimage?: ReleaseAsset;
    plugin?: ReleaseAsset;
    sums?: ReleaseAsset;
  };
};

const assetSchema = z.object({
  name: z.string(),
  size: z.number(),
  browser_download_url: z.url({ protocol: /^https$/ }),
});
const releaseSchema = z.object({
  tag_name: z.string(),
  html_url: z.url(),
  draft: z.boolean(),
  published_at: z.string().nullable(),
  assets: z.array(assetSchema),
});

const PATTERNS: Record<keyof Release["assets"], RegExp> = {
  windows: /^Shipcove-Setup-[\w.-]+\.exe$/,
  deb: /^Shipcove-[\w.-]+-amd64\.deb$/,
  appimage: /^Shipcove-[\w.-]+-x86_64\.AppImage$/,
  plugin: /^shipcove-receiver-([\w.-]+)\.zip$/,
  sums: /^SHA256SUMS$/,
};

/** Reads "<sha256>  <file name>" lines. */
export function parseSha256Sums(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m) out[m[2]!.trim()] = m[1]!.toLowerCase();
  }
  return out;
}

/** Picks the newest published release (pre-releases included: Shipcove ships test releases as pre-releases). */
export function toRelease(raw: unknown, sums: Record<string, string> = {}): Release | null {
  const list = z.array(z.unknown()).safeParse(raw);
  if (!list.success) return null;
  for (const item of list.data) {
    const r = releaseSchema.safeParse(item);
    if (!r.success || r.data.draft) continue;
    const assets: Release["assets"] = {};
    let pluginVersion = "";
    for (const a of r.data.assets) {
      for (const [key, re] of Object.entries(PATTERNS) as [keyof Release["assets"], RegExp][]) {
        const m = re.exec(a.name);
        if (!m) continue;
        assets[key] = { name: a.name, url: a.browser_download_url, size: a.size, sha256: sums[a.name] ?? "" };
        if (key === "plugin") pluginVersion = m[1] ?? "";
      }
    }
    if (!assets.windows && !assets.deb && !assets.appimage) continue;
    return {
      version: r.data.tag_name.replace(/^v/, ""),
      tag: r.data.tag_name,
      url: r.data.html_url,
      publishedAt: r.data.published_at ?? "",
      pluginVersion,
      assets,
    };
  }
  return null;
}

export async function getLatestRelease(): Promise<Release> {
  const { githubRepo, githubToken } = env();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "Shipcove-Website" };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
  const opts = { headers, next: { tags: ["gh:releases"], revalidate: 3600 }, signal: AbortSignal.timeout(8000) };
  try {
    const res = await fetch(`https://api.github.com/repos/${githubRepo}/releases?per_page=10`, opts);
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const raw: unknown = await res.json();
    let release = toRelease(raw);
    if (!release) throw new Error("no published release with app files");
    if (release.assets.sums) {
      try {
        const sumsRes = await fetch(release.assets.sums.url, { ...opts, headers: { "User-Agent": "Shipcove-Website" } });
        if (sumsRes.ok) release = toRelease(raw, parseSha256Sums(await sumsRes.text())) ?? release;
        else console.warn(`[github] checksums not shown: GitHub answered ${sumsRes.status}`);
      } catch (err) {
        // Checksums are a nice extra; the links work without them.
        console.warn(`[github] checksums not shown: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return release;
  } catch (err) {
    // Unlike WordPress, this never blocks a page: a GitHub outage or rate limit
    // shouldn't hold back an edit made in WordPress. Next.js normally answers
    // from its cache here, so the saved release shows only when nothing is cached.
    console.warn(`[github] ${err instanceof Error ? err.message : String(err)}; using the saved release`);
    return fallbackRelease;
  }
}
