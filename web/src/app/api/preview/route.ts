import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { verify } from "@/lib/signature";
import { PAGE_SLUGS } from "@/lib/wordpress/tags";

/**
 * Draft preview. WordPress's Preview button opens
 * /api/preview?slug=<page>&ts=<unix time>&sig=<HMAC of "ts.slug">, signed with
 * PREVIEW_SECRET, so the secret itself never appears in a URL. A link works
 * for an hour. Preview pages are never cached and are not indexed.
 */
export const dynamic = "force-dynamic";

const PATHS: Record<(typeof PAGE_SLUGS)[number], string> = {
  home: "/",
  download: "/download",
  about: "/about",
  contact: "/contact",
  privacy: "/privacy",
};

export async function GET(request: Request) {
  const secret = env().previewSecret;
  if (!secret || !env().previewAuth) return new Response("Preview is not set up on this site.", { status: 503 });
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug") ?? "";
  const check = verify(secret, url.searchParams.get("ts"), url.searchParams.get("sig"), slug, undefined, 3600);
  if (!check.ok) return new Response("This preview link is not valid or has expired. Open the preview again from WordPress.", { status: 401 });
  // Own keys only, so a slug such as "toString" can't pick up an inherited value.
  const path = Object.hasOwn(PATHS, slug) ? PATHS[slug as keyof typeof PATHS] : "/";
  (await draftMode()).enable();
  redirect(path);
}
