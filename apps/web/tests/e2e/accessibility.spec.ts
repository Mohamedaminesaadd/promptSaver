import {
  AUTH_ROUTES,
  expect,
  MOD,
  openRoute,
  ROUTES,
  routeNamed,
  test,
  THEMES,
  useTheme,
} from "./support/app";
import { scan } from "./support/axe";

/*
 * axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every route and the global overlays, in
 * both themes, at the project's viewport. Serious and critical violations fail the test;
 * every finding, whatever its impact, is written to test-artifacts/accessibility/.
 */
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

    for (const route of AUTH_ROUTES) {
      test.describe(() => {
        test.use({ authState: route.auth });

        test(`${route.name} screen has no serious violations`, async ({ page, breakpoint }) => {
          await openRoute(page, route);
          await scan(page, breakpoint.width, theme, route.name);
        });

        test(`${route.name} screen shows field errors accessibly`, async ({ page, breakpoint }) => {
          await openRoute(page, route);
          await page.getByRole("button", { name: /Sign in|Create account/ }).click();
          await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
          await scan(page, breakpoint.width, theme, `${route.name}-errors`);
        });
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
