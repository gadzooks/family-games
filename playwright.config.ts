import { defineConfig, devices } from "@playwright/test";

// Multi-device browser tests (apps/web/e2e/*.browser.ts).
// Locally they start `wrangler dev` + `vite` (or reuse ones already running).
// Set BASE_URL to run against a deployed environment instead (e.g. staging).
const baseURL = process.env.BASE_URL ?? "http://localhost:5173";

export default defineConfig({
  testDir: "apps/web/e2e",
  testMatch: "**/*.browser.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Multi-phone games with random deals and computer timing are occasionally slow against
  // a deployment, so CI retries (a pass on retry is reported as flaky). Locally a failure
  // shows at once instead of hiding behind silent re-runs.
  retries: process.env.CI ? 2 : 0,
  // Each test opens up to 4 browser contexts beside wrangler and vite; capping local
  // workers keeps a laptop from starving the dev servers (and timing tests out).
  workers: process.env.CI ? undefined : 4,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  use: {
    baseURL,
    ...devices["iPhone 13"],
    // Use Chromium with iPhone sizing/touch; we only install one browser.
    defaultBrowserType: "chromium",
    trace: "retain-on-failure",
  },
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: "pnpm --filter @fg/server dev",
          url: "http://localhost:8787/api/health",
          reuseExistingServer: !process.env.CI,
        },
        {
          command: "pnpm --filter @fg/web dev",
          url: "http://localhost:5173",
          reuseExistingServer: !process.env.CI,
        },
      ],
});
