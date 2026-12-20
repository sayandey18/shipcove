import { z } from "zod";

/**
 * The contact form: checks a message with the same rules as the Contact Form 7
 * form in WordPress, then hands it to Contact Form 7's REST feedback route.
 * CF7 validates again, runs its spam checks and emails the message. Nothing
 * is stored by the website. The visitor's browser never talks to WordPress.
 */

import { CF7_FIELD, emptyValues, FIELDS, LIMITS, type ContactState, type ContactValues, type Field } from "./contact-shared";

function contactSchema(topics: string[]) {
  return z.object({
    name: z.string().trim().min(1, "Please enter your name.").max(LIMITS.name, `Please keep your name under ${LIMITS.name} characters.`),
    email: z.string().trim().max(LIMITS.email, "That email address is too long.").pipe(z.email("Please enter a valid email address.")),
    topic: z
      .string()
      .trim()
      .refine((t) => topics.length === 0 || topics.includes(t), "Please pick a topic."),
    message: z
      .string()
      .trim()
      .min(LIMITS.messageMin, `Please write at least ${LIMITS.messageMin} characters.`)
      .max(LIMITS.messageMax, `Please keep your message under ${LIMITS.messageMax} characters.`),
  });
}

export function readValues(form: FormData): ContactValues {
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v.slice(0, 10_000) : "";
  };
  return { name: get("name"), email: get("email"), topic: get("topic"), message: get("message") };
}

export function validate(values: ContactValues, topics: string[]): { ok: true; data: ContactValues } | { ok: false; errors: Partial<Record<Field, string>> } {
  const parsed = contactSchema(topics).safeParse(values);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: Partial<Record<Field, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as Field;
    errors[field] ??= issue.message;
  }
  return { ok: false, errors };
}

/** Bots fill hidden fields and submit within a moment of loading the page. */
export function looksAutomated(form: FormData, now = Date.now(), minMs = 3000): boolean {
  const trap = form.get("website");
  if (typeof trap === "string" && trap.trim() !== "") return true;
  const started = Number(form.get("started"));
  if (!Number.isFinite(started) || started <= 0) return true;
  return now - started < minMs;
}

const feedbackSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  invalid_fields: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

type SubmitOptions = {
  wordpressUrl: string;
  formId: number;
  userAgent: string;
  visitorIp?: string;
  forwardSecret?: string;
  fetchImpl?: typeof fetch;
};

/** Sends a checked message to Contact Form 7 and turns its answer into a form state. */
export async function submitToCf7(values: ContactValues, opts: SubmitOptions): Promise<ContactState> {
  const unitTag = `wpcf7-f${opts.formId}-o1`;
  const body = new FormData();
  body.set("_wpcf7", String(opts.formId));
  body.set("_wpcf7_unit_tag", unitTag);
  body.set("_wpcf7_container_post", "0");
  for (const f of FIELDS) body.set(CF7_FIELD[f], values[f]);

  const headers: Record<string, string> = {
    Accept: "application/json",
    // CF7 counts a missing or tiny user agent as spam, so pass the visitor's on.
    "User-Agent": opts.userAgent.slice(0, 300) || "Shipcove-Website",
  };
  if (opts.forwardSecret && opts.visitorIp) {
    headers["X-Shipcove-Forward-Secret"] = opts.forwardSecret;
    headers["X-Shipcove-Visitor-IP"] = opts.visitorIp;
  }

  const doFetch = opts.fetchImpl ?? fetch;
  let raw: unknown;
  let httpStatus: number | undefined;
  try {
    const res = await doFetch(`${opts.wordpressUrl}/wp-json/contact-form-7/v1/contact-forms/${opts.formId}/feedback`, {
      method: "POST",
      body,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    httpStatus = res.status;
    raw = await res.json();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(
      httpStatus === undefined
        ? `[contact] Contact Form 7 could not be reached: ${reason}`
        : `[contact] Contact Form 7 answered ${httpStatus} with something that isn't JSON: ${reason}`,
    );
    return { status: "error", errors: {}, values };
  }
  const parsed = feedbackSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("[contact] Contact Form 7 sent an answer that isn't a feedback response");
    return { status: "error", errors: {}, values };
  }
  const { status, invalid_fields = [] } = parsed.data;
  if (status === "mail_sent") return { status: "sent", errors: {}, values: emptyValues };
  if (status === "validation_failed") {
    const errors: Partial<Record<Field, string>> = {};
    for (const f of invalid_fields) {
      const field = FIELDS.find((k) => CF7_FIELD[k].replace(/-/g, "_") === f.field.replace(/-/g, "_"));
      if (field) errors[field] = f.message;
    }
    return { status: "invalid", errors, values };
  }
  console.error(`[contact] Contact Form 7 answered "${status}"`);
  return { status: "error", errors: {}, values };
}
