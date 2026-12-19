import { z } from "zod";
import type { Media } from "@/content/types";

/**
 * Lays data from WordPress over the approved default content, field by field.
 * The defaults give the shape: a field WordPress leaves out (null, false or
 * missing) keeps its default; a field with the wrong type keeps its default
 * and is reported, so a malformed answer never breaks a page. An empty string
 * is kept: it means an editor cleared the field on purpose. An empty list
 * keeps the default list.
 */

export type Issue = { path: string; problem: string };

const MEDIA_KEYS = new Set(["image", "photo", "default_share_image"]);

export const mediaSchema = z
  .object({
    url: z.url({ protocol: /^https?$/ }),
    width: z.coerce.number().int().positive(),
    height: z.coerce.number().int().positive(),
    alt: z.string().default(""),
  })
  .transform((m): Media => ({ url: m.url, width: m.width, height: m.height, alt: m.alt }));

/** Links editors may enter: web pages, email addresses and pages of this site. */
export function isSafeUrl(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  if (url.startsWith("#")) return true;
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(url);
}

const TEMPLATE = Symbol("item template");
type TemplatedList = unknown[] & { [TEMPLATE]?: unknown };

const missing = (v: unknown) => v === null || v === undefined || v === false;

export function mergeWithDefaults<T>(def: T, raw: unknown, path = "", issues: Issue[] = []): T {
  const key = path.split(".").pop() ?? "";

  if (MEDIA_KEYS.has(key)) {
    if (missing(raw) || raw === "") return def;
    const media = mediaSchema.safeParse(raw);
    if (media.success) return media.data as T;
    issues.push({ path, problem: "not an image (expected url, width and height)" });
    return def;
  }
  if (missing(raw)) return def;

  if (typeof def === "string") {
    if (typeof raw === "string") {
      if ((key === "url" || key.endsWith("_url")) && raw !== "" && !isSafeUrl(raw)) {
        issues.push({ path, problem: "link must start with https://, http://, mailto: or /" });
        return def;
      }
      return raw as T;
    }
    if (typeof raw === "number") return String(raw) as T;
    issues.push({ path, problem: `expected text, got ${typeof raw}` });
    return def;
  }
  if (typeof def === "number") {
    const n = typeof raw === "string" ? Number(raw) : raw;
    if (typeof n === "number" && Number.isFinite(n)) return n as T;
    issues.push({ path, problem: "expected a number" });
    return def;
  }
  if (typeof def === "boolean") {
    if (typeof raw === "boolean") return raw as T;
    if (raw === 1 || raw === "1") return true as T;
    if (raw === 0 || raw === "0" || raw === "") return false as T;
    issues.push({ path, problem: "expected true or false" });
    return def;
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(raw)) {
      if (raw === "") return def;
      issues.push({ path, problem: "expected a list" });
      return def;
    }
    const template = def[0] ?? (def as TemplatedList)[TEMPLATE];
    if (template === undefined) return def;
    const out: unknown[] = [];
    raw.forEach((item, i) => {
      const itemPath = `${path}[${i}]`;
      if (typeof template === "string") {
        // SCF repeaters of plain text come as [{ text: "…" }].
        const text = typeof item === "string" ? item : item && typeof item === "object" ? (item as { text?: unknown }).text : undefined;
        if (typeof text === "string" && text.trim() !== "") out.push(text);
        else issues.push({ path: itemPath, problem: "expected text" });
        return;
      }
      if (!item || typeof item !== "object") {
        issues.push({ path: itemPath, problem: "expected an object" });
        return;
      }
      out.push(mergeWithDefaults(blank(template), item, itemPath, issues));
    });
    return (out.length ? out : def) as T;
  }
  if (def && typeof def === "object") {
    if (typeof raw !== "object" || Array.isArray(raw)) {
      issues.push({ path, problem: "expected an object" });
      return def;
    }
    const src = raw as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(def)) out[k] = mergeWithDefaults(v, src[k], path ? `${path}.${k}` : k, issues);
    return out as T;
  }
  // def is null (an optional image without a default): only images reach here.
  return def;
}

/** The same shape with every value emptied: list items take only what WordPress sends. */
export function blank<T>(value: T): T {
  if (typeof value === "string") return "" as T;
  if (typeof value === "number") return 0 as T;
  if (typeof value === "boolean") return false as T;
  if (Array.isArray(value)) {
    // An empty list that still knows the shape of its items.
    const list: unknown[] = [];
    const template = value[0] ?? (value as TemplatedList)[TEMPLATE];
    if (template !== undefined) Object.defineProperty(list, TEMPLATE, { value: blank(template), enumerable: false });
    return list as T;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, MEDIA_KEYS.has(k) ? null : blank(v)])) as T;
  }
  return value;
}

export function reportIssues(source: string, issues: Issue[]) {
  if (!issues.length) return;
  console.warn(`[wordpress] ${source}: ${issues.length} field(s) ignored, defaults used:\n${issues.map((i) => `  ${i.path}: ${i.problem}`).join("\n")}`);
}
