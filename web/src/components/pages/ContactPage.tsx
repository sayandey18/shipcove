import type { ContactContent, Settings } from "@/content/types";
import { Icon } from "../icons";
import { Hair, Ico, Phead, SubHero, Warning } from "../ui";
import { ContactForm } from "./ContactForm";

export function ContactPage({ c, settings }: { c: ContactContent; settings: Settings }) {
  return (
    <>
      <SubHero hero={c.hero} />

      <section className="pz psec" style={{ paddingTop: "24px" }}>
        <div className="wrap">
          <Phead n={1} head={c.ways_head} />
          <div className="g4 keep2" style={{ gap: "20px" }}>
            {c.ways.map((w) => {
              // The "email" card always uses the contact address from Site settings.
              const isEmail = w.visual === "email";
              const href = isEmail ? `mailto:${settings.contact_email}` : w.link_url;
              const label = isEmail ? w.link_label || settings.contact_email : w.link_label;
              return (
                <a className="gc gt wayc" href={href} key={w.title}>
                  <Ico name={w.icon} />
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: "1" }}>
                    <h3 style={{ fontSize: "19px" }}>{w.title}</h3>
                    <p>{w.body}</p>
                  </div>
                  <span className="alink" style={{ fontSize: "14px" }}>
                    {label} <Icon name="arrow" size={14} />
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      </section>

      <Hair />
      <section className="pz psec" id="message">
        <div className="wrap split" style={{ alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
            <p className="kick">
              <i>02</i>
              {c.form_head.kicker}
            </p>
            <h2 className="dh2">{c.form_head.title}</h2>
            {c.form_head.lead ? <p className="lead">{c.form_head.lead}</p> : null}
            {c.form_head.warning ? <Warning>{c.form_head.warning}</Warning> : null}
          </div>
          <ContactForm form={c.form} privacyHref="/privacy" />
        </div>
      </section>
    </>
  );
}
