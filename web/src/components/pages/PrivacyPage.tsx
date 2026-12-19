import type { PrivacyContent } from "@/content/types";
import { formatDate } from "@/lib/format";
import { splitSections } from "@/lib/html";
import { Icon } from "../icons";
import { SubHero } from "../ui";

const CARDS_MARKER = /<p>\s*\[shipcove_storage_cards\]\s*<\/p>/i;

/**
 * The Privacy page. The body is the WordPress page content: each heading
 * (h2) starts a numbered section and becomes a table of contents entry.
 * A paragraph that holds only [shipcove_storage_cards] shows the three
 * "where your data is" cards in its place.
 */
export function PrivacyPage({ c }: { c: PrivacyContent }) {
  const sections = splitSections(c.body_html);
  const updated = c.modified ? formatDate(c.modified) : "";
  const cards = (
    <div className="g3 keep3" style={{ gap: "14px" }}>
      {c.storage.map((s) => (
        <div className="gc" key={s.title} style={{ padding: "22px", display: "flex", flexDirection: "column", gap: "8px" }}>
          <b style={{ fontSize: "15px" }}>{s.title}</b>
          <span style={{ fontSize: "14px", lineHeight: "1.6", color: "#8f96a5" }}>{s.body}</span>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <SubHero
        hero={c.hero}
        lead={
          <p className="lead" style={{ maxWidth: "640px" }}>
            Last updated: {updated ? <time dateTime={c.modified}>{updated}</time> : "[EFFECTIVE DATE]"}
          </p>
        }
      />
      <section className="pz psec" style={{ paddingTop: "24px" }}>
        <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "48px 72px", alignItems: "flex-start" }}>
          <nav
            aria-label="On this page"
            className="hide-t toc"
            style={{ flex: "0 0 240px", position: "sticky", top: "24px", display: "flex", flexDirection: "column", gap: "6px" }}
          >
            <p className="kick" style={{ marginBottom: "10px" }}>
              On this page
            </p>
            {sections.map((s, i) => (
              <a href={`#${s.id}`} key={s.id} className={i === 0 ? "on" : undefined}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {s.title}
              </a>
            ))}
          </nav>
          <div style={{ flex: "1 1 560px", minWidth: "0", display: "flex", flexDirection: "column", gap: "40px" }}>
            <div className="gc hot" style={{ padding: "32px", display: "flex", flexDirection: "column", gap: "16px" }}>
              <h2 style={{ margin: "0", fontSize: "26px", letterSpacing: "-.025em", fontWeight: 600, color: "#f4f5f8" }}>{c.in_short_title}</h2>
              {c.in_short.map((line) => (
                <p key={line} style={{ margin: "0", display: "flex", gap: "12px", fontSize: "16px", lineHeight: "1.6", color: "#d9dce3" }}>
                  <span style={{ flex: "none", marginTop: "3px" }}>
                    <Icon name="check" color="#a5b4fc" strokeWidth={2.4} />
                  </span>
                  {line}
                </p>
              ))}
            </div>
            {sections.map((s, i) => {
              const [before, after] = s.html.split(CARDS_MARKER);
              return (
                <section className="psect prose" aria-labelledby={s.id} key={s.id}>
                  <h2 id={s.id}>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    {s.title}
                  </h2>
                  {/* Cleaned with sanitize-html in lib/html.ts before it gets here. */}
                  <div style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: before ?? "" }} />
                  {after !== undefined ? (
                    <>
                      {cards}
                      <div style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: after }} />
                    </>
                  ) : null}
                </section>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}
