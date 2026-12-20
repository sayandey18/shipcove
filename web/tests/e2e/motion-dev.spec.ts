import { expect, test } from "@playwright/test";
import { settle } from "./helpers/settle";

/*
 * The same reveal check as motion.spec.ts, against `next dev`. In development
 * React runs effects twice, which once left every block below the fold blank
 * on a direct page load. Runs in the "dev" project only.
 */
test.setTimeout(120_000);

for (const path of ["/", "/download", "/about", "/contact", "/privacy"]) {
  test(`${path}: a direct load in development shows every block after scrolling`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("html.mo")).toHaveCount(1);
    await settle(page);
    await expect(page.locator(".rv:not(.in)")).toHaveCount(0);
  });
}
