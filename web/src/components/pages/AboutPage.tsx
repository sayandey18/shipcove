import Image from "next/image";
import type { AboutContent, Person } from "@/content/types";
import { Icon, Logo } from "../icons";
import { Hair, Ico, Kicker, Phead, SubHero } from "../ui";

function PersonPhoto({ person }: { person: Person }) {
  if (person.photo) {
    return (
      <Image
        src={person.photo.url}
        alt={person.photo.alt || person.name}
        width={112}
        height={112}
        sizes="112px"
        style={{ flex: "none", width: "112px", height: "112px", borderRadius: "50%", objectFit: "cover" }}
      />
    );
  }
  return (
    <div
      role="img"
      aria-label={`${person.name} (no photo yet)`}
      style={{
        flex: "none",
        width: "112px",
        height: "112px",
        borderRadius: "50%",
        background: "rgba(99,102,241,.1)",
        border: "1px dashed rgba(165,180,252,.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "12px",
        color: "#a5b4fc",
      }}
    >
      Photo
    </div>
  );
}

export function AboutPage({ c }: { c: AboutContent }) {
  return (
    <>
      <SubHero hero={c.hero} breakAccent />

      <section className="pz psec" style={{ paddingTop: "24px" }}>
        <div className="wrap split" style={{ alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
            <Kicker n={1}>{c.story.kicker}</Kicker>
            <h2 className="dh2">{c.story.title}</h2>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {c.story.paragraphs.map((p) => (
              <p className="lead" key={p}>
                {p}
              </p>
            ))}
            {c.story.logo_note ? (
              <div className="gc" style={{ marginTop: "8px", padding: "24px", display: "flex", gap: "20px", alignItems: "center" }}>
                <div style={{ flex: "none", filter: "drop-shadow(0 12px 24px rgba(99,102,241,.5))" }}>
                  <Logo size={56} />
                </div>
                <p className="body" style={{ fontSize: "15px" }}>
                  {c.story.logo_note}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <Hair />
      <section className="pz psec">
        <div className="wrap">
          <Phead n={2} head={c.promises_head} />
          <div className="g4 keep2" style={{ gap: "20px" }}>
            {c.promises.map((p) => (
              <div className="gc gt" key={p.title}>
                <Ico name={p.icon} />
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <h3 style={{ fontSize: "19px" }}>{p.title}</h3>
                  <p>{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Hair />
      <section className="pz psec">
        <div className="wrap split" style={{ alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
            <Kicker n={3}>{c.timeline_head.kicker}</Kicker>
            <h2 className="dh2">{c.timeline_head.title}</h2>
            {c.timeline_head.lead ? <p className="lead">{c.timeline_head.lead}</p> : null}
          </div>
          <ol className="tl">
            {c.timeline.map((t, i) => {
              const last = i === c.timeline.length - 1;
              return (
                <li key={`${t.date}-${t.text}`}>
                  {last ? null : <span className="ln" />}
                  <span className={last ? "dot on" : "dot"} />
                  <p className="mono" style={{ margin: "0 0 8px", fontSize: "12px", letterSpacing: ".08em", color: "#7d8494", textTransform: "uppercase" }}>
                    {t.date}
                  </p>
                  <p
                    style={{
                      margin: "0",
                      fontSize: "20px",
                      lineHeight: "1.45",
                      fontWeight: 500,
                      letterSpacing: "-.01em",
                      color: last ? "#f4f5f8" : "#c3c7d0",
                    }}
                  >
                    {t.text}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <Hair />
      <section className="pz psec">
        <div className="wrap" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {c.people.map((person, i) => (
            <div
              key={person.name}
              className="gc hot"
              style={{ padding: "44px", display: "flex", flexWrap: "wrap", gap: "32px", alignItems: "center" }}
            >
              <PersonPhoto person={person} />
              <div style={{ flex: "1 1 360px", display: "flex", flexDirection: "column", gap: "12px" }}>
                {i === 0 ? <Kicker n={4}>{c.people_kicker}</Kicker> : null}
                <h3 style={{ margin: "0", fontSize: "30px", letterSpacing: "-.03em", fontWeight: 600, color: "#f4f5f8" }}>
                  {person.github_url ? (
                    <a href={person.github_url} style={{ textDecoration: "none" }}>
                      {person.name}
                    </a>
                  ) : (
                    person.name
                  )}
                </h3>
                {person.role ? (
                  <p className="mono" style={{ margin: 0, fontSize: "12px", letterSpacing: ".08em", textTransform: "uppercase", color: "#a5b4fc" }}>
                    {person.role}
                  </p>
                ) : null}
                <p className="body">{person.bio}</p>
              </div>
              {i === c.people.length - 1 && c.contribute_url ? (
                <a className="btn btn-white" href={c.contribute_url}>
                  <Icon name="github" size={16} /> {c.contribute_label}
                </a>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
