import { expect, test } from "@playwright/test";

/** An edit saved in WordPress shows on the website without a new build. */
test.skip(!process.env.E2E_WORDPRESS, "needs the local Docker WordPress (E2E_WORDPRESS=1)");

test("editing a question in WordPress updates the Home page", async ({ page, request }) => {
  const wp = process.env.WORDPRESS_URL ?? "http://localhost:8890";
  const auth = "Basic " + Buffer.from(`${process.env.WORDPRESS_PREVIEW_USER}:${process.env.WORDPRESS_PREVIEW_APP_PASSWORD}`).toString("base64");
  const list = await (await request.get(`${wp}/wp-json/wp/v2/sc_faq?search=Mac&_fields=id,title`, { headers: { Authorization: auth } })).json();
  const id = list[0].id as number;
  const original = "Does it work on a Mac?";
  const edited = `Does it work on a Mac? (${Date.now()})`;
  try {
    await request.post(`${wp}/wp-json/wp/v2/sc_faq/${id}`, { headers: { Authorization: auth }, data: { title: edited } });
    await expect
      .poll(
        async () => {
          await page.goto("/");
          return page.getByText(edited).count();
        },
        { timeout: 20_000, intervals: [1000, 2000, 3000] },
      )
      .toBe(1);
  } finally {
    await request.post(`${wp}/wp-json/wp/v2/sc_faq/${id}`, { headers: { Authorization: auth }, data: { title: original } });
  }
});

test("the Shipcove Site settings page sends a test notification and returns to itself", async ({ page }) => {
  const wp = process.env.WORDPRESS_URL ?? "http://localhost:8890";
  await page.goto(`${wp}/wp-login.php`);
  await page.getByLabel("Username or Email Address").fill("admin");
  await page.getByLabel("Password").fill("admin");
  await page.getByRole("button", { name: "Log In" }).click();
  await page.goto(`${wp}/wp-admin/options-general.php?page=shipcove-site`);
  await page.getByRole("button", { name: "Send a test notification" }).click();
  // A blank admin-post.php page (the old bug) would not return here.
  await expect(page).toHaveURL(/options-general\.php\?page=shipcove-site/);
  await expect(page.locator("tr", { hasText: "settings" }).last()).toContainText(/Delivered|Failed/);
});
