import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settle } from "./helpers/settle";

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    // The product mock-ups are pictures of the app (aria-hidden); their colours are the app's own.
    .exclude('[aria-hidden="true"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`);
}

for (const path of ["/", "/download", "/about", "/contact", "/privacy"]) {
  test.describe(path, () => {
    test(`has no serious accessibility problems with reduced motion`, async ({ browser }) => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto(path);
      expect(await seriousProblems(page)).toEqual([]);
      await context.close();
    });

    test(`has no serious accessibility problems once its motion has settled`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      expect(await seriousProblems(page)).toEqual([]);
    });
  });
}
