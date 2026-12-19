"use server";

import { headers } from "next/headers";
import { env } from "@/lib/env";
import { looksAutomated, readValues, submitToCf7, validate } from "@/lib/contact";
import type { ContactState } from "@/lib/contact-shared";
import { createRateLimiter } from "@/lib/rate-limit";
import { getContactContent, getSettings } from "@/lib/wordpress/queries";

const allow = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

function visitorIp(h: Headers): string {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip") || "unknown";
}

/** Runs on the server when the contact form is sent, with or without JavaScript in the browser. */
export async function sendContact(_prev: ContactState, form: FormData): Promise<ContactState> {
  const values = readValues(form);
  const [content, settings] = await Promise.all([getContactContent(), getSettings()]);
  const checked = validate(values, content.form.topics);
  if (!checked.ok) return { status: "invalid", errors: checked.errors, values };

  // Bots get a normal-looking answer and their message is dropped.
  if (looksAutomated(form)) return { status: "sent", errors: {}, values: { name: "", email: "", topic: "", message: "" } };

  const h = await headers();
  const ip = visitorIp(h);
  if (!allow(ip)) return { status: "error", errors: {}, values };

  const { wordpressUrl, cf7FormId, contactForwardSecret } = env();
  const formId = cf7FormId ?? settings.contact_form_id;
  if (!wordpressUrl || !formId) {
    console.error("[contact] WORDPRESS_URL or the Contact Form 7 form ID is not set; the message was not sent");
    return { status: "error", errors: {}, values };
  }
  return submitToCf7(checked.data, {
    wordpressUrl,
    formId,
    userAgent: h.get("user-agent") ?? "",
    visitorIp: ip === "unknown" ? undefined : ip,
    forwardSecret: contactForwardSecret,
  });
}
