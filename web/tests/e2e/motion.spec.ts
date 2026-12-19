import { expect, test, type Page } from "@playwright/test";
import { settle } from "./settle";

const PAGES = ["/", "/download", "/about", "/contact", "/privacy"];

/** Text-bearing elements in the main content that are not fully opaque. */
function faded(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main *"))
      .filter((el) => !el.closest('[aria-hidden="true"], .glow, .gridlines') && el.getBoundingClientRect().height > 0)
      .filter((el) => {
        let opacity = 1;
        for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
        // The design draws one card at 92% on purpose.
        return opacity < 0.9;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`),
  );
}

test.describe("with motion", () => {
  for (const path of PAGES) {
    test(`${path}: every block ends fully visible after scrolling through`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      expect(await faded(page)).toEqual([]);
    });
  }

  test("blocks below the fold wait for the visitor, blocks on screen never hide", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html.mo")).toHaveCount(1);
    const { below, onScreen } = await page.evaluate(() => {
      const fold = window.innerHeight;
      const tagged = Array.from(document.querySelectorAll<HTMLElement>(".rv"));
      return {
        below: tagged.length,
        onScreen: tagged.filter((el) => el.getBoundingClientRect().top < fold * 0.9).length,
      };
    });
    expect(below).toBeGreaterThan(10);
    expect(onScreen).toBe(0);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  for (const path of PAGES) {
    test(`${path}: nothing animates and nothing is hidden`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("html.mo")).toHaveCount(0);
      const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
      expect(running).toBe(0);
      expect(await faded(page)).toEqual([]);
    });
  }
});

test("without JavaScript every block is visible", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  // The hero's CSS entrance still plays; give it time to finish.
  await page.waitForTimeout(2500);
  expect(await faded(page)).toEqual([]);
  await context.close();
});

test("a page change starts the new page at the top", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(0);
});

test("blocks skipped by a jump to the end are shown when the visitor scrolls back", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);
  await expect(page.locator(".rv:not(.in)")).toHaveCount(0);
});
