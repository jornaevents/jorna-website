import { defineConfig, devices } from "@playwright/test";
import { MOCK_API_BASE } from "./e2e/support/api-base";

const PORT = 3100;
// *.suggest.spec.ts run against a second dev server built with Suggest
// vendors v2 on (NEXT_PUBLIC_SUGGESTIONS_ENABLED); the rest test it off.
const SUGGEST_PORT = 3101;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Playwright defaults to half the CPUs: 2 on the 4-core runners GitHub
  // gives public repos, where all 4 are free to use.
  workers: process.env.CI ? 4 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",

  use: {
    // Trailing slash matters: relative goto()s like "login/" are resolved
    // against this with plain URL semantics, and a bare "/" would replace
    // the whole /app path instead of extending it.
    baseURL: `http://localhost:${PORT}/client/`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },

  projects: [
    {
      name: "chromium",
      testIgnore: /\.suggest\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "suggestions-on",
      testMatch: /\.suggest\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${SUGGEST_PORT}/client/` },
    },
  ],

  webServer: [
    {
      command: `npm run dev -- -p ${PORT}`,
      // Next 16's dev server only trusts the origin it was started against
      // (see allowedDevOrigins) — 127.0.0.1 gets a 403 on every asset even
      // though it's the same machine, so this must be "localhost" too.
      url: `http://localhost:${PORT}/client/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_API_BASE_URL: MOCK_API_BASE,
        // The Call button and incoming-call checks; nothing shows them unless a
        // test's chat can be called from (lib/calls canCall).
        NEXT_PUBLIC_CALLS_ENABLED: "true",
      },
    },
    {
      command: `npm run dev -- -p ${SUGGEST_PORT}`,
      url: `http://localhost:${SUGGEST_PORT}/client/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_API_BASE_URL: MOCK_API_BASE,
        NEXT_PUBLIC_SUGGESTIONS_ENABLED: "true",
        NEXT_DIST_DIR: ".next-suggest",
      },
    },
  ],
});
