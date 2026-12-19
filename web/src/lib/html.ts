import sanitizeHtml from "sanitize-html";

/**
 * Cleans HTML that comes from WordPress (the Privacy page body) before it is
 * shown. Only text formatting, lists, headings and links survive: no scripts,
 * styles, iframes, forms, event handlers or inline styles.
 */
export function cleanHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["h2", "h3", "p", "br", "b", "strong", "i", "em", "a", "ul", "ol", "li", "code"],
    allowedAttributes: { a: ["href", "rel"], h2: ["id"], h3: ["id"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    // Empty paragraphs from the block editor would add gaps.
    exclusiveFilter: (frame) => frame.tag === "p" && !frame.text.trim() && !frame.mediaChildren.length,
    transformTags: {
      a: (tagName, attribs) => {
        const external = /^https?:/i.test(attribs.href ?? "");
        return { tagName, attribs: external ? { ...attribs, rel: "noopener noreferrer" } : attribs };
      },
    },
  });
}

export type HtmlSection = { id: string; title: string; html: string };

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "section";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#8217": "’", rsquo: "’", nbsp: " " };

/** Plain text of a heading: tags removed by sanitize-html, then common entities decoded in one pass. */
const plainText = (s: string) =>
  sanitizeHtml(s, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(amp|lt|gt|quot|#39|#8217|rsquo|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .trim();

/**
 * Splits cleaned HTML into numbered sections, one per h2. Text before the
 * first h2 is dropped. Each section gets a stable anchor id (the h2's own id
 * if it has one) for the table of contents.
 */
export function splitSections(html: string): HtmlSection[] {
  const parts = html.split(/(?=<h2[\s>])/i).filter((p) => /^<h2[\s>]/i.test(p));
  const seen = new Set<string>();
  return parts.map((part) => {
    const m = /^<h2([^>]*)>([\s\S]*?)<\/h2>/i.exec(part);
    const attrs = m?.[1] ?? "";
    const title = plainText(m?.[2] ?? "");
    let id = /id="([^"]+)"/i.exec(attrs)?.[1] ?? slugify(title);
    while (seen.has(id)) id += "-2";
    seen.add(id);
    return { id, title, html: part.slice(m ? m[0].length : 0).trim() };
  });
}
