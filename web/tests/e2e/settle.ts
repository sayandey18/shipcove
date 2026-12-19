import type { Page } from "@playwright/test";

/**
 * Scrolls through the whole page so every scroll reveal plays, then waits until
 * all the motion that ends has ended. Looping effects and scroll-linked parallax
 * never end, so they are left out of the wait.
 */
export async function settle(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.round((page.viewportSize()?.height ?? 800) * 0.6);
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".rv").length === 0 &&
      document.getAnimations().every((a) => {
        const scrollLinked = !!a.timeline && !(a.timeline instanceof DocumentTimeline);
        const endless = a.effect?.getComputedTiming().iterations === Infinity;
        return scrollLinked || endless || a.playState === "finished";
      }),
    undefined,
    { timeout: 10_000 },
  );
}
