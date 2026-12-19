"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { LinkItem } from "@/content/types";
import { Icon, Logo } from "../icons";

/** The menu behind the burger button on tablets and phones. Closes on Escape, on a link, or with the close button. */
export function MobileMenu({
  items,
  githubUrl,
  downloadLabel,
  siteName,
}: {
  items: LinkItem[];
  githubUrl: string;
  downloadLabel: string;
  siteName: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const burger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        burger.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      // Keep focus inside the open menu.
      const focusable = panel.current.querySelectorAll<HTMLElement>("a, button");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <>
      <button
        ref={burger}
        className="burger"
        type="button"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" size={20} />
      </button>
      {open ? (
        <div id="mobile-menu" ref={panel} className="mnav" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="mnav-top">
            <Link href="/" onClick={close} style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", color: "#fff" }}>
              <Logo size={30} />
              <span style={{ fontSize: "18px", fontWeight: 600, letterSpacing: "-.02em" }}>{siteName}</span>
            </Link>
            <button
              ref={closeBtn}
              className="burger"
              style={{ display: "inline-flex" }}
              type="button"
              aria-label="Close menu"
              onClick={() => {
                close();
                burger.current?.focus();
              }}
            >
              <Icon name="close" size={20} />
            </button>
          </div>
          <nav aria-label="Main" className="mnav-links">
            {items.map((item) =>
              item.url.startsWith("/") ? (
                <Link key={item.label + item.url} href={item.url} onClick={close} aria-current={item.url === pathname ? "page" : undefined}>
                  {item.label}
                </Link>
              ) : (
                <a key={item.label + item.url} href={item.url}>
                  {item.label}
                </a>
              ),
            )}
          </nav>
          <div className="mnav-cta">
            <Link className="btn btn-white" href="/download" onClick={close}>
              {downloadLabel}
            </Link>
            <a className="btn btn-ghost" href={githubUrl} style={{ gap: "8px" }}>
              <Icon name="github" size={16} /> GitHub
            </a>
          </div>
        </div>
      ) : null}
    </>
  );
}
