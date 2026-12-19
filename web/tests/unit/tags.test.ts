import { describe, expect, it } from "vitest";
import { tagsForEvent } from "@/lib/wordpress/tags";

describe("tagsForEvent", () => {
  it("maps each change to only its own cache tags", () => {
    expect(tagsForEvent({ type: "settings" })).toEqual(["wp:settings"]);
    expect(tagsForEvent({ type: "menus" })).toEqual(["wp:menus"]);
    expect(tagsForEvent({ type: "page", slug: "about" })).toEqual(["wp:page:about"]);
    expect(tagsForEvent({ type: "card", placements: ["home-features", "contact-ways"] })).toEqual(["wp:cards:home-features", "wp:cards:contact-ways"]);
    expect(tagsForEvent({ type: "faq" })).toEqual(["wp:faqs"]);
    expect(tagsForEvent({ type: "person" })).toEqual(["wp:people"]);
  });

  it("merges a batch and drops duplicates", () => {
    expect(tagsForEvent({ type: "batch", events: [{ type: "faq" }, { type: "faq" }, { type: "page", slug: "home" }] })).toEqual([
      "wp:faqs",
      "wp:page:home",
    ]);
  });

  it("refuses anything it doesn't understand", () => {
    for (const bad of [null, "x", {}, { type: "post" }, { type: "page" }, { type: "page", slug: "../x" }, { type: "card", placements: [] }]) {
      expect(tagsForEvent(bad)).toBeNull();
    }
    expect(tagsForEvent({ type: "batch", events: [{ type: "faq" }, { type: "nope" }] })).toBeNull();
    expect(tagsForEvent({ type: "batch", events: [{ type: "batch", events: [{ type: "faq" }] }] })).toBeNull();
    expect(tagsForEvent({ type: "batch", events: Array.from({ length: 101 }, () => ({ type: "faq" })) })).toBeNull();
  });
});
