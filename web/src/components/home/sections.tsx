/** The sections of the Home page, in the order of the approved design. */
import type { ReactNode } from "react";
import type { Card, HomeContent, Row, Settings } from "@/content/types";
import { Icon, Logo } from "../icons";
import { AppWindow, ReadyCard } from "../mockups";
import { DownloadButtons, FaqList, Hair, Ico, Phead, SmartLink, Warning } from "../ui";
import { FEATURE_TILES, STEP_VISUALS, type TileLayout } from "./visuals";

export function HomeHero({ c, settings }: { c: HomeContent; settings: Settings }) {
  const [f1, f2, f3] = c.floats;
  return (
    <section className="dark hero" style={{ position: "relative", overflow: "hidden", marginTop: "-76px", paddingTop: "76px" }}>
      <div className="gridlines" />
      <div
        className="glow"
        style={{
          top: "-180px",
          width: "1100px",
          height: "640px",
          background: "radial-gradient(closest-side, rgba(99,102,241,.45), rgba(139,92,246,.18) 55%, rgba(7,8,13,0) 100%)",
        }}
      />
      <div className="wrap" style={{ position: "relative", paddingTop: "0" }}>
        <div className="hero-in" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "26px", padding: "64px 0 0" }}>
          {settings.announcement_text ? (
            <SmartLink className="pill" href={settings.announcement_url || "/about"}>
              {settings.announcement_badge ? <b>{settings.announcement_badge}</b> : null} {settings.announcement_text}{" "}
              <Icon name="arrow" size={14} />
            </SmartLink>
          ) : null}
          <h1 className="h1" style={{ maxWidth: "980px" }}>
            {c.hero.title}
            <br />
            <span className="grad">{c.hero.title_accent}</span>
          </h1>
          <p className="lead" style={{ maxWidth: "640px" }}>
            {c.hero.lead}
          </p>
          <DownloadButtons windows={c.hero.windows_label} linux={c.hero.linux_label} iconSize={16} />
          <p className="muted" style={{ margin: "0", fontSize: "13px" }}>
            {c.hero.note}
          </p>
        </div>
        <div style={{ position: "relative", margin: "72px auto 0", maxWidth: "1180px" }}>
          {f1 ? (
            <div className="float hide-t" style={{ right: "-48px", top: "44px" }}>
              <i style={{ background: "rgba(18,183,106,.18)" }}>
                <Icon name="shield" size={16} color="#4ade80" />
              </i>
              {f1}
            </div>
          ) : null}
          {f2 ? (
            <div className="float hide-t" style={{ right: "-48px", top: "596px" }}>
              <i style={{ background: "rgba(99,102,241,.25)" }}>
                <Icon name="undo" size={16} color="#a5b4fc" />
              </i>
              {f2}
            </div>
          ) : null}
          {f3 ? (
            <div className="float hide-t" style={{ left: "-48px", top: "420px" }}>
              <i style={{ background: "rgba(14,165,233,.2)" }}>
                <Icon name="lock" size={16} color="#7dd3fc" />
              </i>
              {f3}
            </div>
          ) : null}
          <div
            className="hero-app"
            style={{
              position: "relative",
              WebkitMaskImage: "linear-gradient(#000 78%, transparent)",
              maskImage: "linear-gradient(#000 78%, transparent)",
            }}
          >
            <AppWindow />
          </div>
        </div>
      </div>
    </section>
  );
}

export function Platforms({ c }: { c: HomeContent }) {
  const groups = c.platforms.groups;
  return (
    <section className="pz" style={{ padding: "24px 0 112px" }}>
      <div className="wrap">
        <p style={{ margin: "0 0 28px", textAlign: "center", fontSize: "14px", color: "#7d8494" }}>{c.platforms.intro}</p>
        <div className="gc plat">
          {groups.map((g, i) => (
            <div key={g.label}>
              <span className="lbl">{g.label}</span>
              <div className="marks">
                {g.marks.map((m) => (
                  <span className="mk" key={m.name}>
                    {m.name}
                    {m.note ? <small>{m.note}</small> : null}
                  </span>
                ))}
              </div>
              {i === groups.length - 1 && c.platforms.footnote ? (
                <span style={{ fontSize: "12.5px", color: "#6f7686" }}>{c.platforms.footnote}</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Facts({ c }: { c: HomeContent }) {
  return (
    <section className="pz" style={{ padding: "0 0 128px" }}>
      <div className="wrap">
        <div className="stats">
          {c.facts.map((f) => (
            <div key={f.label}>
              <span className="num">
                {f.value}
                <small>{f.unit}</small>
              </span>
              <p>{f.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const crossDot = (
  <span
    style={{
      flex: "none",
      width: "22px",
      height: "22px",
      borderRadius: "50%",
      background: "rgba(244,63,94,.1)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    <Icon name="x" size={12} color="#f87171" strokeWidth={2.2} />
  </span>
);

export function Compare({ c }: { c: HomeContent }) {
  const k = c.compare;
  return (
    <section className="pz psec">
      <div className="wrap">
        <Phead n={1} head={k} center />
        <div className="g2" style={{ gap: "20px", alignItems: "stretch" }}>
          <div className="gc gt" style={{ opacity: ".92" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <h3>{k.manual_title}</h3>
              <span className="chip" style={{ background: "rgba(244,63,94,.1)", color: "#fda4af", boxShadow: "inset 0 0 0 1px rgba(244,63,94,.25)" }}>
                {k.manual_badge}
              </span>
            </div>
            <ul className="strike" style={{ margin: "0", padding: "0", listStyle: "none" }}>
              {k.manual_steps.map((s) => (
                <li key={s}>
                  {crossDot}
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="gc hot gt">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <h3>{k.shipcove_title}</h3>
              <span className="chip" style={{ background: "#4f46e5", color: "#fff" }}>
                {k.shipcove_badge}
              </span>
            </div>
            <div style={{ flex: "1", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div className="scr" aria-hidden="true" style={{ width: "100%", maxWidth: "380px" }}>
                <div style={{ color: "#0b1220", borderRadius: "11px", overflow: "hidden" }}>
                  <ReadyCard />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function TileText({ card, style }: { card: Card; style?: TileLayout["textStyle"] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", ...style }}>
      <h3>{card.title}</h3>
      <p>{card.body}</p>
    </div>
  );
}

const PLAIN_TILE: TileLayout = { className: "gc gt s2", Visual: () => null };

function Tile({ card, layout }: { card: Card; layout: TileLayout }) {
  const { Visual } = layout;
  return (
    <div className={layout.className} style={layout.style}>
      <TileText card={card} style={layout.textStyle} />
      <Visual />
    </div>
  );
}

/**
 * The 9-tile bento. Each card's visual key picks its coded picture and grid
 * size. Two "stack" tiles in a row share one column, as in the design. A card
 * with an unknown key shows as a plain text tile.
 */
export function Product({ c }: { c: HomeContent }) {
  const out: ReactNode[] = [];
  const cards = c.features;
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]!;
    const layout = FEATURE_TILES[card.visual] ?? PLAIN_TILE;
    const next = cards[i + 1];
    const nextLayout = next ? FEATURE_TILES[next.visual] : undefined;
    if (layout.stack && next && nextLayout?.stack) {
      out.push(
        <div key={card.title} className="s2" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <Tile card={card} layout={layout} />
          <Tile card={next} layout={nextLayout} />
        </div>,
      );
      i++;
      continue;
    }
    out.push(<Tile key={card.title} card={card} layout={layout.stack ? { ...layout, className: "gc gt s2", style: undefined } : layout} />);
  }
  return (
    <section id="product" className="pz psec">
      <div
        className="glow"
        style={{ top: "120px", width: "1200px", height: "520px", background: "radial-gradient(closest-side, rgba(79,70,229,.16), rgba(7,8,13,0))" }}
      />
      <div className="wrap" style={{ position: "relative" }}>
        <Phead n={2} head={c.product} />
        <div className="bento" style={{ gap: "20px" }}>
          {out}
        </div>
      </div>
    </section>
  );
}

export function How({ c }: { c: HomeContent }) {
  return (
    <section id="how" className="pz psec">
      <div className="wrap">
        <Phead n={3} head={c.how} center />
        <div className="steps3">
          {c.steps.map((step, i) => {
            const Visual = STEP_VISUALS[step.visual];
            return (
              <div key={step.title}>
                {i > 0 ? <span className="seg" aria-hidden="true" /> : null}
                <div className="node" aria-hidden="true">
                  {i + 1}
                </div>
                <div className="gc gt pst" style={{ height: "calc(100% - 66px)" }}>
                  <TileText card={step} />
                  {Visual ? <Visual /> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function SecuritySection({ c, settings }: { c: HomeContent; settings: Settings }) {
  const badge = (
    <div aria-hidden="true" style={{ position: "relative", width: "112px", height: "112px", margin: "0 auto 8px" }}>
      <div
        style={{
          position: "absolute",
          inset: "-40px",
          borderRadius: "50%",
          background: "radial-gradient(closest-side, rgba(99,102,241,.45), rgba(7,8,13,0))",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: "0",
          borderRadius: "30px",
          background: "linear-gradient(180deg, #1b1e3d, #0d0e1a)",
          boxShadow: "inset 0 0 0 1px rgba(165,180,252,.35), 0 30px 60px -20px rgba(79,70,229,.8)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="shield" size={48} color="#c7d2fe" strokeWidth={1.5} />
      </div>
    </div>
  );
  return (
    <section id="security" className="pz psec" style={{ overflow: "hidden" }}>
      <div className="wrap" style={{ position: "relative" }}>
        <Phead n={4} head={c.security} center before={badge} />
        <div className="gc secgrid">
          {c.security_items.map((item) => (
            <div key={item.title}>
              <Ico name={item.icon} />
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: "40px" }}>
          <a className="btn btn-ghost" href={`${settings.github_url}/blob/main/docs/SECURITY.md`}>
            Read the security model <Icon name="arrow" size={16} />
          </a>
        </div>
      </div>
    </section>
  );
}

function SpecCard({ icon, title, rows }: { icon: string; title: string; rows: Row[] }) {
  return (
    <div className="gc gt">
      <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
        <Ico name={icon} />
        <h3>{title}</h3>
      </div>
      <ul className="spec" style={{ margin: "0", padding: "0", listStyle: "none" }}>
        {rows.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <span>{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Requirements({ c }: { c: HomeContent }) {
  const r = c.requirements;
  return (
    <section className="pz psec">
      <div className="wrap">
        <Phead n={5} head={{ kicker: r.kicker, title: r.title, lead: "" }} />
        <div className="g2" style={{ gap: "20px" }}>
          <SpecCard icon="windows" title={r.computer_title} rows={r.computer_rows} />
          <SpecCard icon="globe" title={r.live_title} rows={r.live_rows} />
        </div>
        {r.warning ? (
          <Warning style={{ marginTop: "20px" }}>
            {r.warning}{" "}
            {r.warning_link_url ? (
              <a href={r.warning_link_url} style={{ color: "#fcd34d", fontWeight: 600 }}>
                {r.warning_link_label}
              </a>
            ) : null}
          </Warning>
        ) : null}
      </div>
    </section>
  );
}

export function HomeFaq({ c }: { c: HomeContent }) {
  const f = c.faq;
  return (
    <section className="pz psec">
      <div className="wrap">
        <div className="split" style={{ alignItems: "start" }}>
          <div className="phead" style={{ margin: "0" }}>
            <p className="kick">
              <i>06</i>
              {f.kicker}
            </p>
            <h2 className="dh2">{f.title}</h2>
            <p className="lead">
              {f.lead}{" "}
              {f.link_url ? (
                <SmartLink href={f.link_url} style={{ color: "#a5b4fc", fontWeight: 600, textDecoration: "none" }}>
                  {f.link_label}
                </SmartLink>
              ) : null}
              .
            </p>
          </div>
          <FaqList faqs={c.faqs} />
        </div>
      </div>
    </section>
  );
}

export function Cta({ c }: { c: HomeContent }) {
  return (
    <section className="pz" style={{ position: "relative", overflow: "hidden", padding: "150px 0" }}>
      <div
        className="gridlines"
        style={{
          WebkitMaskImage: "radial-gradient(ellipse 60% 70% at 50% 50%, #000 20%, transparent 70%)",
          maskImage: "radial-gradient(ellipse 60% 70% at 50% 50%, #000 20%, transparent 70%)",
        }}
      />
      <div
        className="glow"
        style={{
          top: "50%",
          marginTop: "-320px",
          width: "900px",
          height: "640px",
          background: "radial-gradient(closest-side, rgba(99,102,241,.5), rgba(139,92,246,.15) 60%, rgba(7,8,13,0))",
        }}
      />
      <div
        className="wrap"
        style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "28px" }}
      >
        <div style={{ filter: "drop-shadow(0 20px 40px rgba(99,102,241,.6))" }}>
          <Logo size={84} />
        </div>
        <h2 className="dh2" style={{ maxWidth: "760px" }}>
          {c.cta.title}
        </h2>
        <p className="lead" style={{ maxWidth: "520px" }}>
          {c.cta.lead}
        </p>
        <DownloadButtons windows={c.hero.windows_label} linux={c.hero.linux_label} />
      </div>
    </section>
  );
}

export function HomeBody({ c, settings }: { c: HomeContent; settings: Settings }) {
  return (
    <>
      <HomeHero c={c} settings={settings} />
      <Platforms c={c} />
      <Facts c={c} />
      <Hair />
      <Compare c={c} />
      <Hair />
      <Product c={c} />
      <Hair />
      <How c={c} />
      <Hair />
      <SecuritySection c={c} settings={settings} />
      <Hair />
      <Requirements c={c} />
      <Hair />
      <HomeFaq c={c} />
      <Hair />
      <Cta c={c} />
    </>
  );
}
