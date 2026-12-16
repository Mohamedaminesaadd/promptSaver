import { existsSync } from "node:fs";

import { chromium, defineConfig } from "@playwright/test";

import { VIEWPORTS } from "./tests/e2e/support/viewports";

/**
 * End-to-end tests against the production build (`vite build` + `vite preview`), one
 * project per viewport. See test-artifacts/README.md for the outputs.
 *
 * Browser: Playwright's Chromium when installed (`npx playwright install chromium`),
 * otherwise the system Google Chrome. Override with PLAYWRIGHT_CHANNEL (e.g. "chrome",
 * "msedge", or "chromium" for the bundled build).
 */
const PORT = 4173;
const bundledChromium = existsSync(chromium.executablePath());
const channel = process.env.PLAYWRIGHT_CHANNEL ?? (bundledChromium ? undefined : "chrome");

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results",
  globalSetup: "./tests/e2e/support/global-setup.ts",
  globalTeardown: "./tests/e2e/support/global-teardown.ts",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${String(PORT)}`,
    channel,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  projects: VIEWPORTS.map((viewport) => ({
    name: String(viewport.width),
    use: {
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      isMobile: viewport.touch,
      hasTouch: viewport.touch,
    },
  })),
  webServer: {
    command: `npm run build && npm run preview -- --port ${String(PORT)} --strictPort`,
    url: `http://127.0.0.1:${String(PORT)}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
