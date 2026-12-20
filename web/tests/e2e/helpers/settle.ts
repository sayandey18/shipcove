/**
 * Shared helpers for the end-to-end tests: wait for the page to settle and
 * check that nothing is left faded. Kept in helpers/ and not named *.spec.ts,
 * so Playwright never runs it as a test file.
 */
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
  await motionDone(page);
}

/**
 * Waits until every scroll reveal has run and all motion that ends has ended.
 */
async function motionDone(page: Page, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const done = await page.evaluate(
      () =>
        document.querySelectorAll(".rv").length === 0 &&
        document.getAnimations().every((a) => {
          const scrollLinked = !!a.timeline && !(a.timeline instanceof DocumentTimeline);
          const endless = a.effect?.getComputedTiming().iterations === Infinity;
          return scrollLinked || endless || a.playState === "finished";
        }),
    );
    if (done) return;
    if (Date.now() > deadline) throw new Error("motion still running after " + timeout + " ms");
    await page.waitForTimeout(100);
  }
}

/** Text-bearing elements in the main content that are not fully opaque. */
export function faded(page: Page) {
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
