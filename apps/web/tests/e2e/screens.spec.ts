import {
  AUTH_ROUTES,
  expect,
  FRESH_INSTALL,
  expectContentClearsTabBar,
  expectNavigationFor,
  expectNoHorizontalOverflow,
  MOD,
  openRoute,
  ROUTES,
  routeNamed,
  screenshotPath,
  test,
  THEMES,
  useTheme,
} from "./support/app";

/*
 * Every route, in both themes, at the project's viewport: the right navigation, no
 * horizontal overflow, content clear of the tab bar, and a full-page screenshot in
 * test-artifacts/screenshots/<theme>/<width>/<route>.png.
 */
for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await useTheme(page, theme);
    });

    for (const route of ROUTES) {
      test(`${route.name} renders without overflow`, async ({ page, breakpoint }) => {
        await openRoute(page, route);

        await expect(page.locator("html")).toHaveClass(
          theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
        );
        await expectNavigationFor(page, breakpoint);
        await expectNoHorizontalOverflow(page);
        if (breakpoint.navigation === "bottom-nav") await expectContentClearsTabBar(page);

        await page.screenshot({
          path: screenshotPath(theme, breakpoint.width, route.name),
          fullPage: true,
          animations: "disabled",
        });
      });
    }

    for (const route of AUTH_ROUTES) {
      test.describe(() => {
        test.use({ authState: route.auth });

        test(`${route.name} screen renders without overflow`, async ({ page, breakpoint }) => {
          await openRoute(page, route);
          await expectNoHorizontalOverflow(page);
          for (const slot of ["sidebar", "rail", "bottom-nav"]) {
            await expect(page.locator(`[data-slot="${slot}"]`)).toHaveCount(0);
          }
          await page.screenshot({
            path: screenshotPath(theme, breakpoint.width, route.name),
            fullPage: true,
            animations: "disabled",
          });
        });
      });
    }

    test("command palette", async ({ page, breakpoint }) => {
      await openRoute(page, routeNamed("dashboard"));
      await page.keyboard.press(`${MOD}+K`);
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await expect(palette).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "overlay-command-palette"),
        animations: "disabled",
      });
    });

    test("search", async ({ page, breakpoint }) => {
      await openRoute(page, routeNamed("dashboard"));
      await page.keyboard.press("/");
      await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
      await expect(page.getByText("Search isn't available yet")).toBeVisible();
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "overlay-search"),
        animations: "disabled",
      });
    });

    test("navigation sheet", async ({ page, breakpoint }) => {
      test.skip(breakpoint.navigation === "sidebar", "The sidebar shows every section");
      await openRoute(page, routeNamed("graph"));
      if (breakpoint.navigation === "bottom-nav") {
        await page.getByRole("button", { name: "More" }).click();
      } else {
        await page.getByRole("button", { name: "Show navigation with labels" }).click();
      }
      const sheet = page.getByRole("dialog", { name: "Navigation" });
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute(
        "data-side",
        breakpoint.navigation === "bottom-nav" ? "bottom" : "left",
      );
      await expect(sheet.getByRole("link", { name: "Knowledge Graph" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "overlay-navigation-sheet"),
        animations: "disabled",
      });
    });

    test("collapsed sidebar", async ({ page, breakpoint }) => {
      test.skip(breakpoint.navigation !== "sidebar", "Desktop widths only");
      await openRoute(page, routeNamed("vault"));
      await page.getByRole("button", { name: "Collapse sidebar" }).click();
      const sidebar = page.locator('[data-slot="sidebar"]');
      await expect(sidebar).toHaveAttribute("data-collapsed", "true");
      await page
        .getByRole("complementary", { name: "Sidebar" })
        .getByRole("link", { name: "Prompts" })
        .hover();
      await expect(page.getByRole("tooltip")).toHaveText("Prompts");
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "sidebar-collapsed"),
        animations: "disabled",
      });
    });

    test("account and theme menus", async ({ page, breakpoint }) => {
      await openRoute(page, routeNamed("dashboard"));
      if (breakpoint.navigation === "sidebar") {
        await page
          .getByRole("complementary", { name: "Sidebar" })
          .getByRole("button", { name: new RegExp(FRESH_INSTALL.me.user.display_name) })
          .click();
      } else {
        await page.getByRole("button", { name: "Account" }).click();
      }
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await expect(menu.getByText(FRESH_INSTALL.me.user.email)).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
      await page.screenshot({
        path: screenshotPath(theme, breakpoint.width, "menu-account"),
        animations: "disabled",
      });
    });
  });
}
