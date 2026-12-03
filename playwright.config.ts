import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against the real Cloudflare build (`npm run build` first) served locally by Wrangler,
// with a throwaway local database (.wrangler/e2e). They never touch the live store or its database,
// and no HHC key is set, so no order is ever sent to HHC.
const PORT = Number(process.env.E2E_PORT ?? 8788);
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-password";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `node e2e/prepare-db.mjs && npx opennextjs-cloudflare preview --port ${PORT} --persist-to .wrangler/e2e --var ADMIN_PASSWORD:${ADMIN_PASSWORD}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
