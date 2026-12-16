import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import {
  ARTIFACTS_DIR,
  expect,
  MOD,
  openRoute,
  ROUTES,
  routeNamed,
  test,
  THEMES,
  useTheme,
} from "./support/app";

/*
 * axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every route and the global overlays, in
 * both themes, at the project's viewport. Serious and critical violations fail the test;
 * every finding, whatever its impact, is written to test-artifacts/accessibility/.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const BLOCKING = new Set(["serious", "critical"]);

const REPORT_DIR = path.join(ARTIFACTS_DIR, "accessibility");

/** Scans the page and appends every finding to accessibility/axe-<width>.jsonl. */
async function scan(page: Page, width: number, theme: string, screen: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact ?? null,
    help: violation.help,
    nodes: violation.nodes.map((node) => node.target.join(" ")),
  }));
  mkdirSync(REPORT_DIR, { recursive: true });
  appendFileSync(
    path.join(REPORT_DIR, `axe-${String(width)}.jsonl`),
    `${JSON.stringify({ width, theme, screen, passes: results.passes.length, violations })}\n`,
  );
  const blocking = violations.filter((violation) => BLOCKING.has(violation.impact ?? ""));
  expect(blocking, `serious or critical axe violations on ${screen}`).toEqual([]);
}

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await useTheme(page, theme);
    });

    for (const route of ROUTES) {
      test(`${route.name} has no serious violations`, async ({ page, breakpoint }) => {
        await openRoute(page, route);
        await scan(page, breakpoint.width, theme, route.name);
      });
    }

    test("overlays have no serious violations", async ({ page, breakpoint }) => {
      await openRoute(page, routeNamed("dashboard"));

      const palette = page.getByRole("dialog", { name: "Command palette" });
      await page.keyboard.press(`${MOD}+K`);
      await expect(palette).toBeVisible();
      await scan(page, breakpoint.width, theme, "command-palette");
      await page.keyboard.press("Escape");
      await expect(palette).toBeHidden();

      const search = page.getByRole("dialog", { name: "Search" });
      await page.keyboard.press("/");
      await expect(search).toBeVisible();
      await scan(page, breakpoint.width, theme, "search");
      await page.keyboard.press("Escape");
      await expect(search).toBeHidden();

      if (breakpoint.navigation !== "sidebar") {
        const opener =
          breakpoint.navigation === "bottom-nav"
            ? page.getByRole("button", { name: "More" })
            : page.getByRole("button", { name: "Show navigation with labels" });
        await opener.click();
        await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
        await scan(page, breakpoint.width, theme, "navigation-sheet");
        await page.keyboard.press("Escape");
      } else {
        await page.getByRole("button", { name: "Collapse sidebar" }).click();
        await scan(page, breakpoint.width, theme, "sidebar-collapsed");
      }
    });
  });
}
