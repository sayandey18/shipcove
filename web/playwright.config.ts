import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end checks against a production build (`npm run build` first).
 * Without WordPress they check the approved copy; with E2E_WORDPRESS=1 and the
 * local Docker WordPress running (wordpress/docker/start.sh) they also send a
 * contact message and check that an edit in WordPress reaches the page.
 */
// With WordPress, use 3000: the local WordPress sends its change notifications there.
const port = Number(process.env.E2E_PORT ?? (process.env.E2E_WORDPRESS ? 3000 : 3005));
// A development server too, for checks of behaviour that only shows in `next dev`.
const devPort = Number(process.env.E2E_DEV_PORT ?? 3006);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /-dev\.spec/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testMatch: /pages|a11y|motion/, testIgnore: /-dev\.spec/ },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testMatch: /pages|a11y|motion/, testIgnore: /-dev\.spec/ },
    {
      name: "dev",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${devPort}` },
      testMatch: /-dev\.spec/,
    },
  ],
  webServer: [
    {
      command: `npx next start -p ${port}`,
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `npx next dev -p ${devPort}`,
      url: `http://localhost:${devPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
