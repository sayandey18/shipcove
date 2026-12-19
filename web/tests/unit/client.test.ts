import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * When WordPress can't be reached: the build, development and draft preview
 * fall back to the approved copy; a live site rendering a page again throws,
 * so Next.js keeps serving the last good page.
 */
async function load() {
  vi.resetModules();
  return import("@/lib/wordpress/client");
}

describe("wpFetchGraceful when WordPress is down", () => {
  beforeEach(() => {
    vi.stubEnv("WORDPRESS_URL", "https://cms.example.com");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the approved copy during the build", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const { wpFetchGraceful } = await load();
    await expect(wpFetchGraceful("shipcove-site/v1/faqs", {}, { tags: ["wp:faqs"] })).resolves.toBeNull();
  });

  it("uses the approved copy in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { wpFetchGraceful } = await load();
    await expect(wpFetchGraceful("shipcove-site/v1/faqs", {}, { tags: ["wp:faqs"] })).resolves.toBeNull();
  });

  it("keeps the last good page on a live site", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "");
    const { wpFetchGraceful } = await load();
    await expect(wpFetchGraceful("shipcove-site/v1/faqs", {}, { tags: ["wp:faqs"] })).rejects.toThrow(/keeping the last good page/);
  });

  it("still shows a draft preview on a live site", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "");
    const { wpFetchGraceful } = await load();
    await expect(wpFetchGraceful("shipcove-site/v1/faqs", {}, { tags: ["wp:faqs"], draft: true })).resolves.toBeNull();
  });
});
