/**
 * Saves the current WordPress content as the site's fallback
 * (src/content/fallback.json), so a build or a page refresh while WordPress
 * is down still shows today's text, not the original design copy. Run before
 * a release, with WORDPRESS_URL set:
 *
 *   WORDPRESS_URL=https://cms.example npm run fallback:refresh
 *
 * The JSON goes to standard output; the npm script saves it to the file.
 * Only published content is read. Review the diff before committing.
 */
import { defaultAbout, defaultContact, defaultDownload, defaultHome, defaultMenus, defaultPrivacy, defaultSettings } from "../src/content/defaults.ts";
import { cleanHtml } from "../src/lib/html.ts";
import { mergeWithDefaults, type Issue } from "../src/lib/wordpress/merge.ts";

const base = process.env.WORDPRESS_URL?.replace(/\/+$/, "");
if (!base) {
  console.error("Set WORDPRESS_URL first.");
  process.exit(1);
}

async function get(path: string): Promise<unknown> {
  const res = await fetch(`${base}/wp-json/${path}`, { headers: { Accept: "application/json", "User-Agent": "Shipcove-Website/1.0 (fallback refresh)" } });
  if (!res.ok) throw new Error(`${path}: WordPress answered ${res.status}`);
  return res.json();
}
const page = async (slug: string) => {
  const list = (await get(`wp/v2/pages?slug=${slug}&_fields=acf,content,modified_gmt&acf_format=standard`)) as { acf?: object; content?: { rendered?: string }; modified_gmt?: string }[];
  return list[0] ?? {};
};
const cards = (placement: string) => get(`shipcove-site/v1/cards?placement=${placement}`);
const issues: Issue[] = [];
const merge = <T>(def: T, raw: unknown) => mergeWithDefaults(def, raw, "", issues);

const [settings, menus, home, download, about, contact, privacy] = await Promise.all([
  get("shipcove-site/v1/settings"),
  get("shipcove-site/v1/menus"),
  page("home"),
  page("download"),
  page("about"),
  page("contact"),
  page("privacy"),
]);
const [features, steps, security, builds, promises, ways, storage, faqs, people] = await Promise.all([
  cards("home-features"),
  cards("home-steps"),
  cards("home-security"),
  cards("download-builds"),
  cards("about-promises"),
  cards("contact-ways"),
  cards("privacy-storage"),
  get("shipcove-site/v1/faqs"),
  get("shipcove-site/v1/people"),
]);

const out = {
  settings: merge(defaultSettings, settings),
  menus: merge(defaultMenus, menus),
  home: merge(defaultHome, { ...home.acf, features, steps, security_items: security, faqs }),
  download: merge(defaultDownload, { ...download.acf, builds }),
  about: merge(defaultAbout, { ...about.acf, promises, people }),
  contact: merge(defaultContact, { ...contact.acf, ways }),
  privacy: {
    ...merge(defaultPrivacy, { ...privacy.acf, storage }),
    body_html: cleanHtml(privacy.content?.rendered ?? defaultPrivacy.body_html),
    modified: privacy.modified_gmt ? `${privacy.modified_gmt}Z` : "",
  },
};
for (const i of issues) console.warn(`ignored ${i.path}: ${i.problem}`);
process.stdout.write(JSON.stringify(out, null, 2) + "\n");
console.warn("Saved src/content/fallback.json. Review the diff before committing.");
