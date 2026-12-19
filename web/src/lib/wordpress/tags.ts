/**
 * Cache tags. Every WordPress fetch carries "wp" plus one of these; the
 * revalidation webhook clears only the tags of what changed.
 */
export const tags = {
  settings: "wp:settings",
  menus: "wp:menus",
  page: (slug: string) => `wp:page:${slug}`,
  cards: (placement: string) => `wp:cards:${placement}`,
  faqs: "wp:faqs",
  people: "wp:people",
} as const;

export const PAGE_SLUGS = ["home", "download", "about", "contact", "privacy"] as const;

const SLUG = /^[a-z0-9-]{1,64}$/;

const MAX_BATCH = 100;

/**
 * Which cache tags a change from WordPress clears. Null when the event is not
 * understood. The plugin sends one of:
 *   { type: "settings" } | { type: "menus" } | { type: "page", slug }
 *   | { type: "card", placements: string[] } | { type: "faq" } | { type: "person" }
 *   | { type: "batch", events: [...] }   (up to 100 events, no nested batches)
 */
export function tagsForEvent(event: unknown): string[] | null {
  if (!event || typeof event !== "object") return null;
  const e = event as Record<string, unknown>;
  switch (e.type) {
    case "settings":
      return [tags.settings];
    case "menus":
      return [tags.menus];
    case "page":
      return typeof e.slug === "string" && SLUG.test(e.slug) ? [tags.page(e.slug)] : null;
    case "card": {
      const list = Array.isArray(e.placements) ? e.placements.filter((p): p is string => typeof p === "string" && SLUG.test(p)) : [];
      return list.length ? list.map(tags.cards) : null;
    }
    case "faq":
      return [tags.faqs];
    case "person":
      return [tags.people];
    case "batch": {
      // The plugin sends queued changes together. Every event in it must be understood.
      if (!Array.isArray(e.events) || e.events.length === 0 || e.events.length > MAX_BATCH) return null;
      const all = new Set<string>();
      for (const inner of e.events) {
        if (inner && typeof inner === "object" && (inner as { type?: unknown }).type === "batch") return null;
        const t = tagsForEvent(inner);
        if (!t) return null;
        t.forEach((x) => all.add(x));
      }
      return [...all];
    }
    default:
      return null;
  }
}
