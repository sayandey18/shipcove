"use client";

import { usePathname } from "next/navigation";
import type { LinkItem } from "@/content/types";
import { SmartLink } from "../ui";

/** The header's page links, with the current page marked for the eye and for screen readers. */
export function NavLinks({ items }: { items: LinkItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="nav-links">
      {items.map((item) => (
        <SmartLink key={item.label + item.url} href={item.url} aria-current={item.url === pathname ? "page" : undefined}>
          {item.label}
        </SmartLink>
      ))}
    </nav>
  );
}
