"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { sendContact } from "@/app/contact/actions";
import { initialContactState, LIMITS, type Field } from "@/lib/contact-shared";
import type { ContactContent } from "@/content/types";
import { Icon } from "../icons";

/**
 * The approved contact form. It posts to a server action, so it also works
 * with JavaScript turned off; with JavaScript the page doesn't reload.
 */
export function ContactForm({ form, privacyHref }: { form: ContactContent["form"]; privacyHref: string }) {
  const [state, action, pending] = useActionState(sendContact, initialContactState);
  // When the form was first shown; the server refuses instant submissions.
  const [started] = useState(() => Date.now());

  const err = (f: Field) =>
    state.errors[f] ? (
      <span className="ferr" id={`${f}-error`}>
        {state.errors[f]}
      </span>
    ) : null;
  const a11y = (f: Field) => (state.errors[f] ? { "aria-invalid": true as const, "aria-describedby": `${f}-error` } : {});
  const [note, rest] = splitPrivacyNote(form.privacy_note);

  return (
    <form
      action={action}
      className="gc"
      noValidate
      style={{ padding: "32px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: "20px" }}
    >
      {state.status === "sent" ? (
        <div className="fnote ok" role="status">
          <Icon name="check" color="#4ade80" strokeWidth={2.4} />
          <span>
            <b style={{ display: "block", color: "#f4f5f8" }}>{form.sent_title}</b>
            {form.sent_body}
          </span>
        </div>
      ) : null}
      {state.status === "error" ? (
        <div className="fnote bad" role="alert">
          <Icon name="alert" color="#fda4af" />
          <span>{form.error_body}</span>
        </div>
      ) : null}
      <label className="flabel">
        {form.name_label}
        <input className="dfield" type="text" name="name" autoComplete="name" required maxLength={LIMITS.name} defaultValue={state.values.name} key={`n${state.status}`} {...a11y("name")} />
        {err("name")}
      </label>
      <label className="flabel">
        {form.email_label}
        <input className="dfield" type="email" name="email" autoComplete="email" required maxLength={LIMITS.email} defaultValue={state.values.email} key={`e${state.status}`} {...a11y("email")} />
        {err("email")}
      </label>
      <label className="flabel" style={{ gridColumn: "1 / -1" }}>
        {form.topic_label}
        <select className="dfield" name="topic" required defaultValue={state.values.topic || form.topics[0]} key={`t${state.status}`} {...a11y("topic")}>
          {form.topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {err("topic")}
      </label>
      <label className="flabel" style={{ gridColumn: "1 / -1" }}>
        {form.message_label}
        <textarea className="dfield" name="message" rows={6} required minLength={LIMITS.messageMin} maxLength={LIMITS.messageMax} defaultValue={state.values.message} key={`m${state.status}`} {...a11y("message")} />
        {err("message")}
      </label>
      <label className="hp" aria-hidden="true">
        Leave this empty
        <input type="text" name="website" tabIndex={-1} autoComplete="off" />
      </label>
      <input type="hidden" name="started" value={started} />
      <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: "14px", alignItems: "center", justifyContent: "space-between" }}>
        <p className="body" style={{ fontSize: "13px" }}>
          {note}
          {rest !== null ? (
            <>
              <Link href={privacyHref} style={{ color: "#a5b4fc" }}>
                privacy policy
              </Link>
              {rest}
            </>
          ) : null}
        </p>
        <button className="btn btn-white btn-block" type="submit" disabled={pending}>
          {pending ? (
            <>
              <span className="spin" aria-hidden="true" />
              {form.sending_label}
            </>
          ) : (
            form.submit_label
          )}
        </button>
      </div>
    </form>
  );
}

/** Links the words "privacy policy" in the note, wherever an editor put them. */
function splitPrivacyNote(note: string): [string, string | null] {
  const i = note.toLowerCase().indexOf("privacy policy");
  if (i < 0) return [note, null];
  return [note.slice(0, i), note.slice(i + "privacy policy".length)];
}
