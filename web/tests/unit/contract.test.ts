/**
 * Contract checks between the website and WordPress: the SCF field groups
 * hold exactly the fields the content model expects, the seed file is up to
 * date, and the CF7 form uses the same field names and topics as the website.
 * A field renamed on one side fails here.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultAbout, defaultContact, defaultDownload, defaultHome, defaultPrivacy, defaultSettings } from "@/content/defaults";
import { CF7_FIELD } from "@/lib/contact-shared";
import { buildSeed } from "../../scripts/seed-data";

type ScfField = { name: string; type: string; sub_fields?: ScfField[] };
const dir = new URL("../../wordpress/shipcove-site/scf-json/", import.meta.url);
const groups = Object.fromEntries(
  readdirSync(dir).map((f) => {
    const g = JSON.parse(readFileSync(new URL(f, dir), "utf8")) as { key: string; fields: ScfField[] };
    return [g.key, g.fields];
  }),
);

/** The shape of a value, as SCF would store it: objects become groups, lists of text become repeaters of { text }. */
function shape(value: unknown): unknown {
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" ? [{ text: "text" }] : [shape(first)];
  }
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]));
  return typeof value;
}
function scfShape(fields: ScfField[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((f) => {
      if (f.type === "group") return [f.name, scfShape(f.sub_fields ?? [])];
      if (f.type === "repeater") return [f.name, [scfShape(f.sub_fields ?? [])]];
      return [f.name, f.type];
    }),
  );
}
const keysDeep = (o: unknown, p = ""): string[] =>
  o && typeof o === "object"
    ? Object.entries(Array.isArray(o) ? { "[]": o[0] } : o).flatMap(([k, v]) => [`${p}${k}`, ...keysDeep(v, `${p}${k}.`)])
    : [];

const pages = {
  group_sc_home: (({ features, steps, security_items, faqs, ...rest }) => (void [features, steps, security_items, faqs], rest))(defaultHome),
  group_sc_download: (({ builds, ...rest }) => (void builds, rest))(defaultDownload),
  group_sc_about: (({ promises, people, ...rest }) => (void [promises, people], rest))(defaultAbout),
  group_sc_contact: (({ ways, ...rest }) => (void ways, rest))(defaultContact),
  group_sc_privacy: (({ storage, body_html, modified, ...rest }) => (void [storage, body_html, modified], rest))(defaultPrivacy),
  group_sc_settings: defaultSettings,
};

describe("SCF field groups match the content model", () => {
  for (const [key, content] of Object.entries(pages)) {
    it(key, () => {
      const fields = groups[key];
      expect(fields, `${key}.json exists`).toBeDefined();
      const expected = keysDeep(shape(content)).sort();
      const actual = keysDeep(scfShape(fields!)).sort();
      expect(actual).toEqual(expected);
    });
  }

  it("cards, questions and people", () => {
    expect(groups.group_sc_card!.map((f) => f.name).sort()).toEqual(["badge", "body", "icon", "link_label", "link_url", "visual"]);
    expect(groups.group_sc_faq!.map((f) => f.name)).toEqual(["answer"]);
    expect(groups.group_sc_person!.map((f) => f.name).sort()).toEqual(["bio", "github_url", "photo", "role"]);
  });
});

describe("seed and contact form", () => {
  it("wordpress/seed/content.json is up to date (run npm run seed:export)", () => {
    const committed = JSON.parse(readFileSync(new URL("../../wordpress/seed/content.json", import.meta.url), "utf8"));
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildSeed())));
  });

  it("the CF7 form template uses the website's field names", () => {
    const php = readFileSync(new URL("../../wordpress/shipcove-site/includes/class-contact.php", import.meta.url), "utf8");
    for (const name of Object.values(CF7_FIELD)) expect(php).toContain(name);
    expect(php).toContain("maxlength:100");
    expect(php).toContain("minlength:10 maxlength:5000");
  });
});
