import { expect, test } from "@playwright/test";

test("the contact form shows each field's problem", async ({ page }) => {
  await page.goto("/contact");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".ferr")).toHaveText(["Please enter your name.", "Please enter a valid email address.", "Please write at least 10 characters."]);
  await expect(page.getByLabel("Your name")).toHaveAttribute("aria-invalid", "true");
});

test.describe("with WordPress", () => {
  test.skip(!process.env.E2E_WORDPRESS, "needs the local Docker WordPress (E2E_WORDPRESS=1)");

  test("a message reaches the inbox through Contact Form 7", async ({ page, request }) => {
    const marker = `e2e-${Date.now()}`;
    await page.goto("/contact");
    await page.waitForTimeout(3200); // the form refuses instant submissions
    await page.getByLabel("Your name").fill("E2E Check");
    await page.getByLabel("Email").fill("e2e@example.com");
    await page.getByLabel("Topic").selectOption({ index: 2 });
    await page.getByLabel("Message").fill(`Hello from the end-to-end test ${marker}.`);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("status")).toContainText("on its way");
    await expect
      .poll(async () => JSON.stringify(await (await request.get(`http://localhost:8025/api/v1/search?query=${marker}`)).json()), { timeout: 15_000 })
      .toContain(marker);
  });
});
