import { readFileSync } from "node:fs";
import path from "node:path";

import { test as base, expect, type Page, type TestInfo } from "@playwright/test";

import { VIEWPORTS, type Viewport } from "./viewports";

export { expect };

const webDir = path.resolve(import.meta.dirname, "../../..");
const repoRoot = path.resolve(webDir, "../..");

/** Where screenshots and the accessibility report go (documented in its README). */
export const ARTIFACTS_DIR = path.join(webDir, "test-artifacts");

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export interface AppRoute {
  /** File-name slug for screenshots. */
  name: string;
  path: string;
  heading: string;
}

export const ROUTES: readonly AppRoute[] = [
  { name: "dashboard", path: "/", heading: "Dashboard" },
  { name: "vault", path: "/vault", heading: "Vault" },
  { name: "prompts", path: "/prompts", heading: "Prompts" },
  { name: "graph", path: "/graph", heading: "Knowledge Graph" },
  { name: "analytics", path: "/analytics", heading: "Analytics" },
  { name: "assistant", path: "/assistant", heading: "AI Assistant" },
  { name: "automation", path: "/automation", heading: "Automation Studio" },
  { name: "settings", path: "/settings", heading: "Settings" },
  { name: "system", path: "/system", heading: "System status" },
  { name: "not-found", path: "/no-such-page", heading: "Page not found" },
];

/**
 * The production Content-Security-Policy, read from the Caddyfile so the app is tested
 * under the exact policy it ships with (vite preview sends none).
 */
const CONTENT_SECURITY_POLICY = (() => {
  const caddyfile = readFileSync(path.join(repoRoot, "infrastructure/caddy/Caddyfile"), "utf8");
  const match = /Content-Security-Policy\s+"([^"]+)"/.exec(caddyfile);
  if (!match?.[1]) throw new Error("Content-Security-Policy not found in the Caddyfile");
  return match[1];
})();

/*
 * Fixed API answers so the System status screen renders the same way on every run. They
 * mirror the real response shapes (see src/types/api.gen.ts); no product data is involved.
 */
const HEALTH = { status: "ok", service: "promptos-api", version: "0.1.0", environment: "test" };
const READINESS = {
  status: "ready",
  version: "0.1.0",
  checked_at: "2026-12-16T10:00:00Z",
  // Wording matches app/services/health_service.py for a healthy development stack.
  checks: [
    ["database", "ok", true, "Connected to PostgreSQL."],
    [
      "extensions",
      "ok",
      true,
      "Extensions citext, pg_trgm, unaccent, vector and text search configuration 'promptos' are installed.",
    ],
    ["migrations", "ok", true, "Schema is at head revision 0001."],
    ["vault", "ok", true, "Vault directory is available and writable."],
    ["configuration", "ok", true, "Required settings are present and valid."],
    [
      "worker",
      "not_initialized",
      false,
      "Worker heartbeats arrive with the job queue (Phase 3); worker liveness is not reported yet.",
    ],
  ].map(([name, status, required, detail]) => ({
    name,
    status,
    required,
    detail,
    duration_ms: 2.4,
  })),
};

export function viewportOf(testInfo: TestInfo): Viewport {
  const width = testInfo.project.use.viewport?.width;
  const viewport = VIEWPORTS.find((candidate) => candidate.width === width);
  if (!viewport) throw new Error(`No viewport for project ${testInfo.project.name}`);
  return viewport;
}

interface Fixtures {
  /** Problems the page reported: console errors, uncaught exceptions, CSP violations. */
  pageProblems: string[];
  /** The project's viewport and the navigation it must show. */
  breakpoint: Viewport;
}

export const test = base.extend<Fixtures>({
  // Playwright reads fixture dependencies from this (empty) destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  breakpoint: async ({}, provide, testInfo) => {
    await provide(viewportOf(testInfo));
  },
  pageProblems: [
    async ({ page }, provide) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
      });
      page.on("pageerror", (error) => {
        problems.push(`pageerror: ${error.message}`);
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
        });
      });

      await page.route("**/*", async (route) => {
        const request = route.request();
        if (request.resourceType() !== "document") {
          await route.fallback();
          return;
        }
        const response = await route.fetch();
        await route.fulfill({
          response,
          headers: { ...response.headers(), "content-security-policy": CONTENT_SECURITY_POLICY },
        });
      });
      await page.route("**/api/v1/health", (route) => route.fulfill({ json: HEALTH }));
      await page.route("**/api/v1/health/ready", (route) => route.fulfill({ json: READINESS }));

      await provide(problems);

      expect(problems, "the page reported errors").toEqual([]);
    },
    { auto: true },
  ],
});

/** Load the app with a theme preference already saved (as a returning user). */
export async function useTheme(page: Page, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((preference) => {
    window.localStorage.setItem("promptos-theme", preference);
  }, theme);
}

/** Navigate and wait until the page, its data and its fonts are on screen. */
export async function openRoute(page: Page, route: AppRoute) {
  await page.goto(route.path);
  await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
  if (route.name === "system") {
    await expect(page.getByRole("list", { name: "Readiness checks" })).toBeVisible();
  }
  await page.evaluate(() => document.fonts.ready);
}

export function routeNamed(name: string): AppRoute {
  const route = ROUTES.find((candidate) => candidate.name === name);
  if (!route) throw new Error(`Unknown route ${name}`);
  return route;
}

export function screenshotPath(theme: string, width: number, name: string) {
  return path.join(ARTIFACTS_DIR, "screenshots", theme, String(width), `${name}.png`);
}

/** The navigation each breakpoint shows, and the two it must hide. */
export async function expectNavigationFor(page: Page, viewport: Viewport) {
  for (const slot of ["sidebar", "rail", "bottom-nav"] as const) {
    const locator = page.locator(`[data-slot="${slot}"]`);
    if (slot === viewport.navigation) await expect(locator).toBeVisible();
    else await expect(locator).toBeHidden();
  }
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "page is wider than the viewport").toBeLessThanOrEqual(0);
}

/** On phones, the end of the page must clear the fixed tab bar. */
export async function expectContentClearsTabBar(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const { contentBottom, tabBarTop } = await page.evaluate(() => {
    const content = document.querySelector("#main > div");
    const tabBar = document.querySelector('[data-slot="bottom-nav"]');
    const last = content?.lastElementChild ?? content;
    return {
      contentBottom: last?.getBoundingClientRect().bottom ?? 0,
      tabBarTop: tabBar?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
    };
  });
  expect(contentBottom).toBeLessThanOrEqual(tabBarTop);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
}

export const MOD = "Control";
