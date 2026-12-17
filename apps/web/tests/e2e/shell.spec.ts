import {
  expect,
  FRESH_INSTALL,
  MOD,
  openRoute,
  ROUTES,
  routeNamed,
  screenshotPath,
  test,
} from "./support/app";

const dashboard = routeNamed("dashboard");
const settings = routeNamed("settings");

test.describe("keyboard", () => {
  test("skip link, focus ring and focus on main", async ({ page, breakpoint }) => {
    await openRoute(page, dashboard);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.screenshot({
      path: screenshotPath("light", breakpoint.width, "focus-skip-link"),
      animations: "disabled",
    });

    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();

    // The next Tab stop shows the token focus ring (2px solid, --ring).
    await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement)) return null;
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline).toEqual({ style: "solid", width: "2px" });
  });

  test("command palette: open, filter, arrow, run, close", async ({ page }) => {
    await openRoute(page, dashboard);
    await page.keyboard.press(`${MOD}+K`);
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole("combobox", { name: "Search commands" })).toBeFocused();

    const options = palette.getByRole("option");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");

    await page.keyboard.type("automation");
    await expect(options.first()).toHaveText("Automation Studio");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/automation$/);
    await expect(palette).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "Automation Studio" })).toBeVisible();

    await page.keyboard.press(`${MOD}+K`);
    await expect(palette).toBeVisible();
    await page.keyboard.type("zzzz");
    await expect(palette.getByText("No commands match “zzzz”.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
  });

  test("search: / opens it, Escape closes it", async ({ page }) => {
    await openRoute(page, dashboard);
    await page.keyboard.press("/");
    const search = page.getByRole("dialog", { name: "Search" });
    await expect(search).toBeVisible();
    await expect(search.getByRole("combobox", { name: "Search" })).toBeFocused();
    await expect(search.getByText("Search isn't available yet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
  });
});

test.describe("theme", () => {
  test("persists across reloads and follows the OS in system mode", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openRoute(page, settings);
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/\bdark\b/);

    await page.getByText("Dark", { exact: true }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();

    await page.getByText("System", { exact: true }).click();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  test("the saved theme is applied before the app's code runs (no flash)", async ({
    page,
    breakpoint,
    pageProblems,
  }) => {
    await openRoute(page, dashboard);
    await page.evaluate(() => {
      window.localStorage.setItem("promptos-theme", "dark");
    });

    // Block the application bundle: only index.html, CSS and theme-init.js load.
    await page.route("**/assets/*.js", (route) => route.abort());
    await page.reload({ waitUntil: "load" });

    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("#root")).toBeEmpty();
    const firstPaint = await page.evaluate(() => {
      // Computed colors come back as oklch(); a canvas converts them to sRGB.
      const context = document.createElement("canvas").getContext("2d");
      if (!context) throw new Error("No 2D canvas");
      context.fillStyle = getComputedStyle(document.body).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const [red = 255, green = 255, blue = 255] = context.getImageData(0, 0, 1, 1).data;
      return { rgb: [red, green, blue], scheme: document.documentElement.style.colorScheme };
    });
    expect(firstPaint.scheme).toBe("dark");
    // A dark first paint: the body background is dark before React renders anything.
    expect(Math.max(...firstPaint.rgb)).toBeLessThan(60);
    await page.screenshot({
      path: screenshotPath("dark", breakpoint.width, "first-paint-before-app"),
    });

    // The only problems are the scripts this test blocked on purpose.
    expect(pageProblems.length).toBeGreaterThan(0);
    expect(pageProblems.every((problem) => problem.includes("net::ERR_FAILED"))).toBe(true);
    pageProblems.length = 0;
  });
});

test.describe("layout preferences", () => {
  test("the collapsed sidebar is remembered", async ({ page, breakpoint }) => {
    test.skip(breakpoint.navigation !== "sidebar", "Desktop widths only");
    await openRoute(page, dashboard);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.reload();
    await expect(page.locator('[data-slot="sidebar"]')).toHaveAttribute("data-collapsed", "true");
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  test("reduced motion turns animation off", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openRoute(page, settings);
    const duration = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--duration-normal").trim(),
    );
    expect(Number.parseFloat(duration)).toBeCloseTo(0.01); // "0.01ms" (".01ms" minified)
    expect(duration).toMatch(/ms$/);
    const motion = page.getByText("Reduced motion").locator("xpath=../..");
    await expect(motion.getByText("On", { exact: true })).toBeVisible();

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(motion.getByText("Off", { exact: true })).toBeVisible();
  });
});

test("the app runs under the production Content-Security-Policy", async ({ page }) => {
  // The pageProblems fixture fails the test on any CSP violation or console error.
  for (const route of ROUTES) await openRoute(page, route);
});

test.describe("auth", () => {
  test.describe("signed out", () => {
    test.use({ authState: "signed-out" });

    test("sign in, then continue to the page that was asked for", async ({ page }) => {
      let loginBody: unknown = null;
      await page.route(
        (url) => url.pathname === "/api/v1/auth/login",
        async (route) => {
          loginBody = route.request().postDataJSON();
          const { user, vault } = FRESH_INSTALL.me;
          await route.fulfill({ json: { user, vault, csrf_token: "e2e-csrf-token" } });
        },
      );

      await page.goto("/vault");
      await expect(page).toHaveURL(/\/login\?next=%2Fvault$/);
      await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

      await page.getByLabel("Email").fill(FRESH_INSTALL.me.user.email);
      await page.getByLabel("Password").fill("correct horse battery staple");
      await page.getByLabel("Password").press("Enter");

      await expect(page.getByRole("heading", { level: 1, name: "Vault" })).toBeVisible();
      await expect(page).toHaveURL(/\/vault$/);
      expect(loginBody).toMatchObject({ email: FRESH_INSTALL.me.user.email });
      // Nothing about the session is kept in web storage.
      const stored = await page.evaluate(() =>
        [window.localStorage, window.sessionStorage]
          .flatMap((storage) =>
            Object.keys(storage).map((key) => `${key}=${storage.getItem(key) ?? ""}`),
          )
          .join("\n"),
      );
      expect(stored).not.toMatch(/csrf|session|token/i);
    });
  });

  test("sign out from the account menu", async ({ page, breakpoint }) => {
    let logoutCsrf: string | null = null;
    await page.route(
      (url) => url.pathname === "/api/v1/auth/logout",
      async (route) => {
        logoutCsrf = await route.request().headerValue("x-csrf-token");
        await route.fulfill({ status: 204 });
      },
    );
    await openRoute(page, dashboard);
    if (breakpoint.navigation === "sidebar") {
      await page
        .getByRole("complementary", { name: "Sidebar" })
        .getByRole("button", { name: new RegExp(FRESH_INSTALL.me.user.display_name) })
        .click();
    } else {
      await page.getByRole("button", { name: "Account" }).click();
    }
    await page.getByRole("menuitem", { name: "Sign out" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    expect(logoutCsrf).toBe("e2e-csrf-token");
  });

  test("an expired session returns to the sign-in screen", async ({ page, pageProblems }) => {
    await page.route(
      (url) => url.pathname.startsWith("/api/v1/vault"),
      (route) =>
        route.fulfill({
          status: 401,
          contentType: "application/problem+json",
          json: {
            type: "urn:promptos:problem:session_expired",
            title: "Your session has expired",
            status: 401,
            code: "session_expired",
            detail: "Sign in again.",
          },
        }),
    );
    await openRoute(page, dashboard);
    await page.goto("/vault");

    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await expect(page.getByText("Your session ended")).toBeVisible();
    await expect(page).toHaveURL(/\/login\?next=%2Fvault&reason=expired$/);

    // The browser logs the 401 answers this test sends on purpose.
    expect(pageProblems.every((problem) => problem.includes("401"))).toBe(true);
    pageProblems.length = 0;
  });
});
