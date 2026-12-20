import Link from "next/link";
import type { FooterGroup, Settings } from "@/content/types";
import { Logo } from "../icons";
import { SmartLink } from "../ui";

export function Footer({ groups, settings }: { groups: FooterGroup[]; settings: Settings }) {
  return (
    <footer className="dark foot" style={{ position: "relative", overflow: "hidden", borderTop: "1px solid rgba(255,255,255,.08)" }}>
      <div className="wrap" style={{ paddingTop: "72px", paddingBottom: "40px", display: "flex", flexDirection: "column", gap: "56px" }}>
        <div className="foot-cols">
          <div className="foot-brand" style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "340px" }}>
            <Link href="/" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", color: "#fff" }}>
              <Logo size={30} />
              <span style={{ fontSize: "18px", fontWeight: 600, letterSpacing: "-.02em" }}>{settings.site_name}</span>
            </Link>
            <p className="body">{settings.description}</p>
          </div>
          {groups.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <p className="eyebrow" style={{ marginBottom: "12px" }}>
                {group.title}
              </p>
              {group.items.map((item) => (
                <SmartLink key={item.label + item.url} href={item.url}>
                  {item.label}
                </SmartLink>
              ))}
            </nav>
          ))}
        </div>
        <div
          style={{
            borderTop: "1px solid rgba(255,255,255,.08)",
            paddingTop: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            fontSize: "12.5px",
            lineHeight: "1.6",
            // #7d8494 instead of the design's #6b7385, for WCAG AA contrast on the dark background.
            color: "#7d8494",
          }}
        >
          <p style={{ margin: 0 }}>
            © {new Date().getFullYear()} {settings.copyright_holder}. Free software under GPL-2.0-or-later.
          </p>
          <p style={{ margin: 0 }}>{settings.footer_note}</p>
        </div>
      </div>
      <div className="wm" aria-hidden="true">
        {settings.site_name}
      </div>
    </footer>
  );
}
