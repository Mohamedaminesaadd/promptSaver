import { readFileSync } from "node:fs";
import path from "node:path";

import { test as base, expect, type Page, type TestInfo } from "@playwright/test";

import type { VaultModel } from "../../../src/test/vault-model";

import { createE2eVault, installVaultBackend } from "./vault-backend";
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

/** What the mocked API says about this browser (see the `authState` option). */
export type AuthState = "signed-in" | "signed-out" | "setup";

/** Screens shown before the app shell, each in the auth state that shows it. */
export const AUTH_ROUTES: readonly (AppRoute & { auth: AuthState })[] = [
  { name: "setup", path: "/setup", heading: "Set up PromptOS", auth: "setup" },
  { name: "login", path: "/login", heading: "Sign in", auth: "signed-out" },
];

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
 * Fixed API answers so every screen renders the same way on every run. They mirror the
 * real response shapes (see src/types/api.gen.ts). The account and vault answers are real
 * responses captured from a fresh setup with starter content (fresh-install.json).
 */
interface FreshInstall {
  me: { user: { id: string; display_name: string; email: string } } & Record<string, unknown>;
  vault: Record<string, unknown>;
  tree: Parameters<typeof createE2eVault>[2];
}
export const FRESH_INSTALL = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "fresh-install.json"), "utf8"),
) as FreshInstall;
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
    ["migrations", "ok", true, "Schema is at head revision 434d5a0954a6."],
    ["vault", "ok", true, "Vault directory is available and writable."],
    ["configuration", "ok", true, "Required settings are present and valid."],
    ["worker", "ok", false, "A worker reported a heartbeat 4s ago."],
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
  /** Auth state the mocked API reports. Override with `test.use({ authState })`. */
  authState: AuthState;
  /**
   * Problems any page of the test reported: console errors, uncaught exceptions, CSP
   * violations and API requests nothing answers. A test that provokes an expected error
   * (a 409 conflict) removes it before the end.
   */
  pageProblems: string[];
  /** The project's viewport and the navigation it must show. */
  breakpoint: Viewport;
  /** The in-memory vault API shared by every page (tab) of the test. */
  vault: VaultModel;
}

const apiPath = (pathname: string) => (url: URL) => url.pathname === pathname;

export const test = base.extend<Fixtures>({
  authState: ["signed-in", { option: true }],
  // Playwright reads fixture dependencies from this (empty) destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  breakpoint: async ({}, provide, testInfo) => {
    await provide(viewportOf(testInfo));
  },
  pageProblems: [
    async ({ context, page, authState }, provide) => {
      const problems: string[] = [];
      const watch = (target: Page) => {
        target.on("console", (message) => {
          if (message.type() === "error") problems.push(`console: ${message.text()}`);
        });
        target.on("pageerror", (error) => {
          problems.push(`pageerror: ${error.message}`);
        });
      };
      watch(page);
      context.on("page", watch);
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
        });
      });

      // Routes registered later run first: this one only sees what nothing else answers.
      await context.route(
        (url) => url.pathname.startsWith("/api/"),
        async (route) => {
          const url = new URL(route.request().url());
          problems.push(`unmocked API request: ${route.request().method()} ${url.pathname}`);
          await route.fulfill({ status: 501, json: { detail: "Not mocked in the e2e tests." } });
        },
      );
      await context.route("**/*", async (route) => {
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
      await context.route("**/api/v1/health", (route) => route.fulfill({ json: HEALTH }));
      await context.route("**/api/v1/health/ready", (route) => route.fulfill({ json: READINESS }));
      await context.route(apiPath("/api/v1/auth/status"), (route) =>
        route.fulfill({
          json: { setup_required: authState === "setup", authenticated: authState === "signed-in" },
        }),
      );
      await context.route(apiPath("/api/v1/auth/csrf"), (route) =>
        route.fulfill({ json: { csrf_token: "e2e-csrf-token" } }),
      );

      await provide(problems);

      expect(problems, "the page reported errors").toEqual([]);
    },
    { auto: true },
  ],
  vault: [
    // Depends on pageProblems so its routes are registered later and run first.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    async ({ context, pageProblems: _registeredFirst }, provide) => {
      const model = createE2eVault(FRESH_INSTALL.me, FRESH_INSTALL.vault, FRESH_INSTALL.tree);
      await installVaultBackend(context, model);
      await provide(model);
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
  if (route.name === "vault") {
    await expect(page.getByRole("list", { name: "Top-level folders and notes" })).toBeVisible();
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
