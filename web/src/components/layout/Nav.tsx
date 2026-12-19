import Link from "next/link";
import type { LinkItem, Settings } from "@/content/types";
import { Icon, Logo } from "../icons";
import { SmartLink } from "../ui";
import { MobileMenu } from "./MobileMenu";

export function Nav({ items, settings }: { items: LinkItem[]; settings: Settings }) {
  return (
    <header className="nav dark" style={{ background: "transparent" }}>
      <div className="nav-in">
        <Link
          href="/"
          aria-label={`${settings.site_name} home`}
          style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", color: "#fff" }}
        >
          <Logo size={30} />
          <span style={{ fontSize: "18px", fontWeight: 600, letterSpacing: "-.02em" }}>{settings.site_name}</span>
        </Link>
        <nav aria-label="Main" className="nav-links">
          {items.map((item) => (
            <SmartLink key={item.label + item.url} href={item.url}>
              {item.label}
            </SmartLink>
          ))}
        </nav>
        <div className="nav-right">
          <a className="btn btn-ghost btn-sm hide-t" href={settings.github_url} style={{ gap: "8px" }}>
            <Icon name="github" size={16} /> GitHub
          </a>
          <Link className="btn btn-white btn-sm nav-dl" href="/download">
            {settings.download_label}
          </Link>
          <MobileMenu items={items} githubUrl={settings.github_url} downloadLabel={settings.download_label} siteName={settings.site_name} />
        </div>
      </div>
    </header>
  );
}
