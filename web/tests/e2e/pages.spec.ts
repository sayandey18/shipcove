import { expect, test } from "@playwright/test";

const PAGES = [
  { path: "/", h1: /Your Studio site, live/ },
  { path: "/download", h1: /Download/ },
  { path: "/about", h1: /Going live should be/ },
  { path: "/contact", h1: /Talk to/ },
  { path: "/privacy", h1: /Your sites stay/ },
];

for (const p of PAGES) {
  test(`${p.path} renders the approved page without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const res = await page.goto(p.path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.h1);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.locator("footer")).toContainText("GPL-2.0-or-later");
    expect(errors).toEqual([]);
  });
}

test("home anchors and the download buttons lead where they should", async ({ page }) => {
  await page.goto("/");
  for (const id of ["product", "how", "security"]) await expect(page.locator(`#${id}`)).toHaveCount(1);
  await page.getByRole("link", { name: "Download for Windows" }).first().click();
  await expect(page).toHaveURL(/\/download#windows$/);
  await expect(page.locator("#windows a.btn")).toHaveAttribute("href", /github\.com\/.+\/releases\/download\/.+\.exe$/);
});

test("security headers, robots and the plain-text pages", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).not.toMatch(/https?:\/\/(?!localhost)[^\s;]*\.(com|net|io)/);
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-robots-tag"]).toBe("noindex, nofollow");
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /");
  expect(await (await request.get("/sitemap.xml")).text()).toContain("/privacy</loc>");
  expect(await (await request.get("/llms.txt")).text()).toMatch(/^# Shipcove/);
});

test("unknown addresses get the 404 page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("sailed away");
});

test("the privacy table of contents jumps to its sections", async ({ page }) => {
  await page.goto("/privacy");
  const toc = page.getByRole("navigation", { name: "On this page" });
  await expect(toc.getByRole("link")).toHaveCount(6);
  await toc.getByRole("link", { name: /Your rights/ }).click();
  await expect(page).toHaveURL(/#p-rights$/);
});
