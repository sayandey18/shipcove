import { revalidateTag } from "next/cache";
import { env } from "@/lib/env";
import { verify } from "@/lib/signature";
import { tagsForEvent } from "@/lib/wordpress/tags";

/**
 * The change webhook. The Shipcove Site plugin in WordPress calls it after an
 * editor saves settings, a menu, a page, a card, a question or a person. The
 * body is signed (see lib/signature.ts); only the cache tags of what changed
 * are cleared, and the pages that use them refresh on their next visit.
 */
export const dynamic = "force-dynamic";

const MAX_BODY = 16 * 1024;

export async function POST(request: Request) {
  const secret = env().revalidateSecret;
  if (!secret) return Response.json({ ok: false, error: "not_configured" }, { status: 503 });

  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) return Response.json({ ok: false, error: "too_large" }, { status: 413 });
  const body = await request.text();
  if (body.length > MAX_BODY) return Response.json({ ok: false, error: "too_large" }, { status: 413 });

  const check = verify(secret, request.headers.get("x-shipcove-timestamp"), request.headers.get("x-shipcove-signature"), body);
  if (!check.ok) return Response.json({ ok: false, error: `signature_${check.reason}` }, { status: 401 });

  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return Response.json({ ok: false, error: "bad_json" }, { status: 400 });
  }
  const tags = tagsForEvent(event);
  if (!tags) return Response.json({ ok: false, error: "unknown_event" }, { status: 400 });

  for (const tag of tags) revalidateTag(tag, "max");
  return Response.json({ ok: true, revalidated: tags });
}
