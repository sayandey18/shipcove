/** Shared building blocks from the approved design. */
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { Faq, Hero, SectionHead } from "@/content/types";
import { Icon, isIconName } from "./icons";

/** A link that uses client-side navigation for site pages and a plain anchor for everything else. */
export function SmartLink({
  href,
  className,
  style,
  children,
  ...rest
}: {
  href: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  "aria-label"?: string;
  "aria-current"?: "page";
  onClick?: () => void;
}) {
  if (href.startsWith("/") && !href.startsWith("//")) {
    return (
      <Link href={href} className={className} style={style} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className} style={style} {...rest}>
      {children}
    </a>
  );
}

export function Hair() {
  return <div className="hair" />;
}

/** Section label: an optional number badge, then the text. */
export function Kicker({ n, children, style }: { n?: number; children: ReactNode; style?: CSSProperties }) {
  return (
    <p className="kick" style={style}>
      {n !== undefined ? <i>{String(n).padStart(2, "0")}</i> : null}
      {children}
    </p>
  );
}

/** Kicker, big heading and lead text at the top of a section. */
export function Phead({
  n,
  head,
  center = false,
  style,
  before,
  after,
}: {
  n?: number;
  head: SectionHead;
  center?: boolean;
  style?: CSSProperties;
  before?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <div className={center ? "phead center" : "phead"} style={style}>
      {before}
      <Kicker n={n}>{head.kicker}</Kicker>
      <h2 className="dh2">{head.title}</h2>
      {head.lead ? <p className="lead">{head.lead}</p> : null}
      {after}
    </div>
  );
}

/** The hero at the top of Download, About, Contact and Privacy. */
export function SubHero({
  hero,
  breakAccent = false,
  innerStyle,
  lead,
  children,
  after,
}: {
  hero: Hero;
  breakAccent?: boolean;
  innerStyle?: CSSProperties;
  lead?: ReactNode;
  children?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <section className="pz shero">
      <div className="gridlines" />
      <div
        className="glow"
        style={{
          top: "-200px",
          width: "1100px",
          height: "640px",
          background: "radial-gradient(closest-side, rgba(99,102,241,.42), rgba(139,92,246,.16) 55%, rgba(7,8,13,0) 100%)",
        }}
      />
      <div className="wrap" style={{ position: "relative" }}>
        <div className="shero-in" style={innerStyle}>
          <p className="kick">{hero.kicker}</p>
          <h1 className="h1" style={{ maxWidth: "920px" }}>
            {hero.title}
            {breakAccent ? <br /> : " "}
            <span className="grad">{hero.title_accent}</span>
          </h1>
          {lead ?? (hero.lead ? (
            <p className="lead" style={{ maxWidth: "640px" }}>
              {hero.lead}
            </p>
          ) : null)}
          {children}
        </div>
        {after}
      </div>
    </section>
  );
}

/** The design's card icon tile. Unknown names render nothing. */
export function Ico({ name }: { name: string }) {
  if (!isIconName(name)) return null;
  return (
    <span className="ico">
      <Icon name={name} size={20} color="#c7d2fe" />
    </span>
  );
}

/**
 * FAQ list with native details elements, so it works without JavaScript. They
 * share a name, so opening one question closes the one that was open.
 */
export function FaqList({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="pfaq" style={{ borderBottom: "1px solid rgba(255,255,255,.08)" }}>
      {faqs.map((f, i) => (
        <details key={f.question} name="faq" open={i === 0}>
          <summary>
            {f.question}
            <span className="plus pplus">
              <Icon name="plus" size={14} color="#e5e7eb" strokeWidth={2} />
            </span>
          </summary>
          <p>{f.answer}</p>
        </details>
      ))}
    </div>
  );
}

/** The two download buttons under the Home hero and in the closing call to action. */
export function DownloadButtons({ windows, linux, iconSize = 17 }: { windows: string; linux: string; iconSize?: number }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "12px", width: "100%", maxWidth: "540px" }}>
      <Link className="btn btn-white btn-block" href="/download#windows">
        <Icon name="windows" size={iconSize} /> {windows}
      </Link>
      <Link className="btn btn-ghost btn-block" href="/download#linux">
        <Icon name="terminal" size={17} /> {linux}
      </Link>
    </div>
  );
}

/** The amber note box. */
export function Warning({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="warn" style={style}>
      <span style={{ flex: "none", marginTop: "1px" }}>
        <Icon name="alert" color="#fbbf24" />
      </span>
      <p>{children}</p>
    </div>
  );
}
