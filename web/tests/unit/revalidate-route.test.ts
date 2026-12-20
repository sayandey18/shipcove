import { beforeEach, describe, expect, it, vi } from "vitest";
import { sign } from "@/lib/signature";

const revalidateTag = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag }));

const secret = "s".repeat(40);
process.env.REVALIDATE_SECRET = secret;

const { POST } = await import("@/app/api/revalidate/route");

function request(body: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/revalidate", { method: "POST", body, headers });
}
function signed(body: string, ts = Math.floor(Date.now() / 1000)) {
  return request(body, { "x-shipcove-timestamp": String(ts), "x-shipcove-signature": sign(secret, String(ts), body) });
}

describe("POST /api/revalidate", () => {
  beforeEach(() => revalidateTag.mockClear());

  it("clears only the tags of what changed", async () => {
    const res = await POST(signed(JSON.stringify({ type: "card", placements: ["home-steps"] })));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith("wp:cards:home-steps", "max");
  });

  it("refuses a forged, replayed or unsigned request", async () => {
    const body = JSON.stringify({ type: "faq" });
    expect((await POST(request(body))).status).toBe(401);
    expect((await POST(request(body, { "x-shipcove-timestamp": String(Math.floor(Date.now() / 1000)), "x-shipcove-signature": "a".repeat(64) }))).status).toBe(401);
    expect((await POST(signed(body, Math.floor(Date.now() / 1000) - 3600))).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("refuses oversized bodies and unknown events", async () => {
    expect((await POST(signed("x".repeat(17 * 1024)))).status).toBe(413);
    expect((await POST(signed(JSON.stringify({ type: "post" })))).status).toBe(400);
    expect((await POST(signed("{not json"))).status).toBe(400);
  });
});
