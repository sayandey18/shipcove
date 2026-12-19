import { describe, expect, it } from "vitest";
import { defaultHome, defaultSettings } from "@/content/defaults";
import { blank, isSafeUrl, mergeWithDefaults, type Issue } from "@/lib/wordpress/merge";

describe("mergeWithDefaults", () => {
  it("keeps every default when WordPress sends nothing", () => {
    expect(mergeWithDefaults(defaultHome, null)).toEqual(defaultHome);
    expect(mergeWithDefaults(defaultHome, {})).toEqual(defaultHome);
  });

  it("uses WordPress text, including a field cleared on purpose", () => {
    const out = mergeWithDefaults(defaultSettings, { site_name: "Shipcove CMS", announcement_text: "" });
    expect(out.site_name).toBe("Shipcove CMS");
    expect(out.announcement_text).toBe("");
    expect(out.description).toBe(defaultSettings.description);
  });

  it("treats null and false (unset SCF fields) as missing", () => {
    const out = mergeWithDefaults(defaultSettings, { site_name: null, github_url: false });
    expect(out.site_name).toBe(defaultSettings.site_name);
    expect(out.github_url).toBe(defaultSettings.github_url);
  });

  it("reports a field with the wrong type and keeps its default", () => {
    const issues: Issue[] = [];
    const out = mergeWithDefaults(defaultHome, { hero: { title: { nested: true } }, facts: "nope" }, "", issues);
    expect(out.hero.title).toBe(defaultHome.hero.title);
    expect(out.facts).toEqual(defaultHome.facts);
    expect(issues.map((i) => i.path)).toEqual(["hero.title", "facts"]);
  });

  it("refuses unsafe links", () => {
    const issues: Issue[] = [];
    const out = mergeWithDefaults(defaultSettings, { github_url: "javascript:alert(1)", announcement_url: "/download" }, "", issues);
    expect(out.github_url).toBe(defaultSettings.github_url);
    expect(out.announcement_url).toBe("/download");
    expect(issues).toHaveLength(1);
  });

  it("reads SCF repeaters of text and builds list items from a blank template", () => {
    const out = mergeWithDefaults(defaultHome, {
      floats: [{ text: "One" }, { text: "" }, "Two"],
      facts: [{ value: "5", label: "things" }],
    });
    expect(out.floats).toEqual(["One", "Two"]);
    // Missing sub-fields of a list item are empty, not copied from the first default item.
    expect(out.facts).toEqual([{ value: "5", unit: "", label: "things" }]);
  });

  it("keeps the default list when WordPress sends an empty one", () => {
    expect(mergeWithDefaults(defaultHome, { faqs: [] }).faqs).toEqual(defaultHome.faqs);
  });

  it("reads nested repeaters (platform groups and their names)", () => {
    const out = mergeWithDefaults(defaultHome, { platforms: { groups: [{ label: "Hosts", marks: [{ name: "Plesk" }] }] } });
    expect(out.platforms.groups).toEqual([{ label: "Hosts", marks: [{ name: "Plesk", note: "" }] }]);
    expect(out.platforms.intro).toBe(defaultHome.platforms.intro);
  });

  it("accepts SCF images and rejects anything else", () => {
    const issues: Issue[] = [];
    const ok = mergeWithDefaults(defaultHome.seo, { image: { url: "https://cms.example/wp-content/uploads/a.png", width: "1200", height: 630, alt: "A" } });
    expect(ok.image).toEqual({ url: "https://cms.example/wp-content/uploads/a.png", width: 1200, height: 630, alt: "A" });
    const bad = mergeWithDefaults(defaultHome.seo, { image: { url: "javascript:x" } }, "seo", issues);
    expect(bad.image).toBeNull();
    expect(issues).toHaveLength(1);
  });
});

describe("blank", () => {
  it("empties values but keeps the shape", () => {
    expect(blank({ a: "x", b: 2, c: true, d: ["q"], image: { url: "u" } })).toEqual({ a: "", b: 0, c: false, d: [], image: null });
  });
});

describe("isSafeUrl", () => {
  it.each([
    ["https://example.com/a", true],
    ["http://localhost:3000", true],
    ["mailto:hi@example.com", true],
    ["/about", true],
    ["#product", true],
    ["//evil.example", false],
    ["javascript:alert(1)", false],
    ["data:text/html,x", false],
  ])("%s → %s", (url, ok) => expect(isSafeUrl(url)).toBe(ok));
});
