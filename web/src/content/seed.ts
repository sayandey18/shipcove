/**
 * The approved copy (defaults.ts) in the shape the Shipcove Site plugin's
 * `wp shipcove-site seed` command loads into WordPress. Saved as the plugin's
 * seed/content.json by `npm run seed:export`; a unit test fails while that
 * file is out of date. Not part of the website bundle.
 */
import { defaultAbout, defaultContact, defaultDownload, defaultHome, defaultMenus, defaultPrivacy, defaultSettings } from "./defaults";
import type { Card } from "./types";

/** Plain text lists become SCF repeater rows: [{ text }]. */
const rows = (list: string[]) => list.map((text) => ({ text }));

/** Privacy HTML as block-editor markup, so editors get normal heading and paragraph blocks. */
function toBlocks(html: string): string {
  const out: string[] = [];
  for (const m of html.matchAll(/<(h2|p)([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const [, tag, attrs, inner] = m;
    if (tag === "h2") {
      const id = /id="([^"]+)"/.exec(attrs ?? "")?.[1];
      out.push(
        `<!-- wp:heading${id ? ` {"anchor":"${id}"}` : ""} -->\n<h2 class="wp-block-heading"${id ? ` id="${id}"` : ""}>${inner}</h2>\n<!-- /wp:heading -->`,
      );
    } else {
      out.push(`<!-- wp:paragraph -->\n<p>${inner}</p>\n<!-- /wp:paragraph -->`);
    }
  }
  return out.join("\n\n");
}

const card = (c: Card) => ({ ...c });

export function buildSeed() {
  const { features, steps, security_items, faqs, ...home } = defaultHome;
  const { builds, ...download } = defaultDownload;
  const { promises, people, ...about } = defaultAbout;
  const { ways, ...contact } = defaultContact;
  const { storage, body_html, modified: _modified, ...privacy } = defaultPrivacy;
  void _modified;
  return {
    settings: defaultSettings,
    menus: defaultMenus,
    pages: {
      home: {
        title: "Home",
        fields: {
          ...home,
          floats: rows(home.floats),
          compare: { ...home.compare, manual_steps: rows(home.compare.manual_steps) },
        },
      },
      download: { title: "Download", fields: { ...download, plugin: { ...download.plugin, tags: rows(download.plugin.tags) } } },
      about: { title: "About", fields: { ...about, story: { ...about.story, paragraphs: rows(about.story.paragraphs) } } },
      contact: { title: "Contact", fields: { ...contact, form: { ...contact.form, topics: rows(contact.form.topics) } } },
      privacy: { title: "Privacy", content: toBlocks(body_html), fields: { ...privacy, in_short: rows(privacy.in_short) } },
    },
    cards: {
      "home-features": features.map(card),
      "home-steps": steps.map(card),
      "home-security": security_items.map(card),
      "download-builds": builds.map(card),
      "about-promises": promises.map(card),
      "contact-ways": ways.map(card),
      "privacy-storage": storage.map(card),
    },
    faqs,
    people,
    contact_form: { title: "Shipcove contact", topics: defaultContact.form.topics },
  };
}
