import { describe, expect, it, vi } from "vitest";
import { defaultContact } from "@/content/defaults";
import { looksAutomated, submitToCf7, validate } from "@/lib/contact";

const topics = defaultContact.form.topics;
const good = { name: "Ada", email: "ada@example.com", topic: topics[0]!, message: "Hello, this is long enough." };

describe("validate", () => {
  it("accepts a complete message and trims it", () => {
    expect(validate({ ...good, name: "  Ada " }, topics)).toEqual({ ok: true, data: good });
  });

  it("names every field that is wrong", () => {
    const r = validate({ name: "", email: "not-an-email", topic: "Spam", message: "short" }, topics);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["email", "message", "name", "topic"]);
  });

  it("limits lengths like the Contact Form 7 form", () => {
    expect(validate({ ...good, name: "a".repeat(101) }, topics).ok).toBe(false);
    expect(validate({ ...good, message: "a".repeat(5001) }, topics).ok).toBe(false);
  });
});

describe("looksAutomated", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  it("catches the hidden field and instant submissions", () => {
    const now = 1_700_000_100_000;
    expect(looksAutomated(form({ website: "http://spam", started: String(now - 60_000) }), now)).toBe(true);
    expect(looksAutomated(form({ started: String(now - 500) }), now)).toBe(true);
    expect(looksAutomated(form({}), now)).toBe(true);
    expect(looksAutomated(form({ website: "", started: String(now - 10_000) }), now)).toBe(false);
  });
});

describe("submitToCf7", () => {
  const opts = (answer: unknown) => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(answer), { headers: { "content-type": "application/json" } }));
    return { fetchImpl, wordpressUrl: "https://cms.example", formId: 69, userAgent: "Mozilla/5.0", visitorIp: "203.0.113.9", forwardSecret: "f".repeat(32) };
  };

  it("posts the CF7 fields, unit tag and the visitor's address with the shared secret", async () => {
    const o = opts({ status: "mail_sent", message: "ok" });
    const state = await submitToCf7(good, o as never);
    expect(state.status).toBe("sent");
    const [url, init] = o.fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://cms.example/wp-json/contact-form-7/v1/contact-forms/69/feedback");
    const body = init.body as FormData;
    expect(body.get("_wpcf7_unit_tag")).toBe("wpcf7-f69-o1");
    expect(body.get("your-email")).toBe(good.email);
    expect((init.headers as Record<string, string>)["X-Shipcove-Visitor-IP"]).toBe("203.0.113.9");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe("Mozilla/5.0");
  });

  it("shows Contact Form 7's field errors on the matching fields", async () => {
    const state = await submitToCf7(good, opts({ status: "validation_failed", invalid_fields: [{ field: "your-email", message: "Bad email" }] }) as never);
    expect(state).toMatchObject({ status: "invalid", errors: { email: "Bad email" } });
    expect(state.values).toEqual(good);
  });

  it("turns spam, mail failures and broken answers into the error state", async () => {
    for (const answer of [{ status: "spam" }, { status: "mail_failed" }, { nope: true }]) {
      expect((await submitToCf7(good, opts(answer) as never)).status).toBe("error");
    }
  });
});
