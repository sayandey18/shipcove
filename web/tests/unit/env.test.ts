import { describe, expect, it } from "vitest";
import { readEnv } from "@/lib/env";

describe("readEnv", () => {
  it("works with nothing set (local and CI builds use the approved copy)", () => {
    const e = readEnv({});
    expect(e.wordpressUrl).toBeUndefined();
    expect(e.siteUrl).toBe("http://localhost:3000");
    expect(e.indexable).toBe(false);
  });

  it("stops a production build that is missing settings, naming them", () => {
    expect(() => readEnv({ VERCEL_ENV: "production" })).toThrow(/WORDPRESS_URL, REVALIDATE_SECRET, PREVIEW_SECRET, SITE_URL/);
  });

  it("refuses short secrets and odd addresses", () => {
    expect(() => readEnv({ REVALIDATE_SECRET: "short" })).toThrow(/REVALIDATE_SECRET/);
    expect(() => readEnv({ WORDPRESS_URL: "ftp://cms.example" })).toThrow(/WORDPRESS_URL/);
  });

  it("derives the image host and drops a trailing slash", () => {
    const e = readEnv({ WORDPRESS_URL: "https://cms.example.com/", SITE_URL: "https://shipcove.example" });
    expect(e.wordpressUrl).toBe("https://cms.example.com");
    expect(e.wordpressHostname).toBe("cms.example.com");
  });
});
