import "server-only";
import { cache } from "react";
import { defaultAbout, defaultContact, defaultDownload, defaultHome, defaultMenus, defaultPrivacy, defaultSettings } from "@/content/defaults";
import type {
  AboutContent,
  ContactContent,
  DownloadContent,
  HomeContent,
  Menus,
  PrivacyContent,
  Settings,
} from "@/content/types";
import { cleanHtml } from "../html";
import { wpFetchGraceful } from "./client";
import { mergeWithDefaults, reportIssues, type Issue } from "./merge";
import { tags } from "./tags";

/**
 * One function per thing a page needs. Each page fetches its pieces in
 * parallel and lays them over the approved copy (defaults.ts), so a missing or broken
 * answer from WordPress shows the approved copy instead of an empty page.
 */

type PageResponse = { id: number; slug: string; modified_gmt?: string; content?: { rendered?: string }; acf?: unknown };

function merge<T>(source: string, def: T, raw: unknown): T {
  const issues: Issue[] = [];
  const out = mergeWithDefaults(def, raw, "", issues);
  reportIssues(source, issues);
  return out;
}

export const getSettings = cache(async (draft = false): Promise<Settings> => {
  const raw = await wpFetchGraceful("shipcove-site/v1/settings", {}, { tags: [tags.settings], draft });
  return merge("settings", defaultSettings, raw);
});

export const getMenus = cache(async (draft = false): Promise<Menus> => {
  const raw = await wpFetchGraceful("shipcove-site/v1/menus", {}, { tags: [tags.menus], draft });
  return merge("menus", defaultMenus, raw);
});

async function getPage(slug: string, draft: boolean): Promise<PageResponse | null> {
  const list = await wpFetchGraceful<PageResponse[]>(
    "wp/v2/pages",
    {
      slug,
      _fields: "id,slug,modified_gmt,content,acf",
      acf_format: "standard",
      ...(draft ? { status: "publish,draft,pending,future,private", context: "view" } : {}),
    },
    { tags: [tags.page(slug)], draft },
  );
  return Array.isArray(list) ? (list[0] ?? null) : null;
}

/** A list from one of the site plugin's routes. Null if WordPress didn't answer or the list is empty. */
async function getList(
  path: string,
  query: Record<string, string>,
  tag: string,
  draft: boolean,
): Promise<unknown[] | null> {
  const raw = await wpFetchGraceful<unknown>(path, query, { tags: [tag], draft });
  return Array.isArray(raw) && raw.length ? raw : null;
}

const getFaqs = (draft: boolean) => getList("shipcove-site/v1/faqs", {}, tags.faqs, draft);
const getPeople = (draft: boolean) => getList("shipcove-site/v1/people", {}, tags.people, draft);

const acfOf = (page: PageResponse | null): Record<string, unknown> =>
  page?.acf && typeof page.acf === "object" && !Array.isArray(page.acf) ? (page.acf as Record<string, unknown>) : {};

const withLists = (acf: Record<string, unknown>, lists: Record<string, unknown[] | null>) => {
  const out: Record<string, unknown> = { ...acf };
  for (const [k, v] of Object.entries(lists)) if (v) out[k] = v;
  return out;
};

export const getHomeContent = cache(async (draft = false): Promise<HomeContent> => {
  const [page, faqs] = await Promise.all([getPage("home", draft), getFaqs(draft)]);
  return merge("page home", defaultHome, withLists(acfOf(page), { faqs }));
});

export const getDownloadContent = cache(async (draft = false): Promise<DownloadContent> => {
  const page = await getPage("download", draft);
  return merge("page download", defaultDownload, acfOf(page));
});

export const getAboutContent = cache(async (draft = false): Promise<AboutContent> => {
  const [page, people] = await Promise.all([getPage("about", draft), getPeople(draft)]);
  return merge("page about", defaultAbout, withLists(acfOf(page), { people }));
});

export const getContactContent = cache(async (draft = false): Promise<ContactContent> => {
  const page = await getPage("contact", draft);
  return merge("page contact", defaultContact, acfOf(page));
});

export const getPrivacyContent = cache(async (draft = false): Promise<PrivacyContent> => {
  const page = await getPage("privacy", draft);
  const body = page?.content?.rendered;
  const merged = merge("page privacy", defaultPrivacy, acfOf(page));
  return {
    ...merged,
    body_html: cleanHtml(typeof body === "string" && body.trim() ? body : merged.body_html),
    modified: page?.modified_gmt ? `${page.modified_gmt}Z` : merged.modified,
  };
});
