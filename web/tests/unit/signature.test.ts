import { describe, expect, it } from "vitest";
import { sign, verify } from "@/lib/signature";

const secret = "0123456789abcdef0123456789abcdef";

describe("signature", () => {
  it("matches the test vector the WordPress plugin is checked against", () => {
    // Same vector as web/wordpress/tests/run.php.
    expect(sign(secret, "1700000000", '{"type":"faq"}')).toBe("4a06a9c310d0345aa3ac9938998a105a09d2927a8e4bd01b6b110a5117d2d4a0");
  });

  it("accepts a fresh, correct signature", () => {
    const now = 1_700_000_000;
    expect(verify(secret, String(now), sign(secret, String(now), "body"), "body", now)).toEqual({ ok: true });
  });

  it("refuses a changed body, a wrong secret and a missing header", () => {
    const now = 1_700_000_000;
    const sig = sign(secret, String(now), "body");
    expect(verify(secret, String(now), sig, "body!", now)).toEqual({ ok: false, reason: "mismatch" });
    expect(verify("x".repeat(32), String(now), sig, "body", now)).toEqual({ ok: false, reason: "mismatch" });
    expect(verify(secret, null, sig, "body", now)).toEqual({ ok: false, reason: "missing" });
    expect(verify(secret, String(now), "zz", "body", now)).toEqual({ ok: false, reason: "missing" });
  });

  it("refuses an old or future message (replay)", () => {
    const now = 1_700_000_000;
    const old = String(now - 301);
    expect(verify(secret, old, sign(secret, old, "b"), "b", now)).toEqual({ ok: false, reason: "stale" });
    const future = String(now + 301);
    expect(verify(secret, future, sign(secret, future, "b"), "b", now)).toEqual({ ok: false, reason: "stale" });
  });
});
