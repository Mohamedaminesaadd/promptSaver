import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CSRF_HEADER, getCsrfToken, setCsrfToken } from "@/services/api";
import { useSessionStore } from "@/stores/session-store";
import {
  jsonResponse,
  meBody,
  mockFetch,
  problemResponse,
  renderRoute,
  treeBody,
  vaultInfoBody,
} from "@/test/utils";

import { loginPath, safeNextPath } from "./paths";
import { deviceName, setupSchema } from "./schemas";

const signedOut = () => jsonResponse({ setup_required: false, authenticated: false });
const loginResponse = () => {
  const me = meBody();
  return jsonResponse({ user: me.user, vault: me.vault, csrf_token: "csrf-from-login" });
};

function requestsTo(fetchMock: ReturnType<typeof mockFetch>, path: string): Request[] {
  return fetchMock.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => new URL(request.url).pathname === path);
}

describe("auth guard", () => {
  it("sends a fresh install to the setup screen", async () => {
    mockFetch({
      "/api/v1/auth/status": () => jsonResponse({ setup_required: true, authenticated: false }),
    });
    const { router } = renderRoute("/vault", { auth: "none" });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Set up PromptOS" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/setup");
  });

  it("sends a signed-out browser to the sign-in screen and remembers the page", async () => {
    mockFetch({ "/api/v1/auth/status": signedOut });
    const { router } = renderRoute("/vault", { auth: "none" });

    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe("?next=%2Fvault");
    expect(screen.queryByText("Your session ended")).not.toBeInTheDocument();
  });

  it("loads the account and the CSRF token for a signed-in browser", async () => {
    mockFetch({
      "/api/v1/auth/status": () => jsonResponse({ setup_required: false, authenticated: true }),
      "/api/v1/auth/me": () => jsonResponse(meBody()),
      "/api/v1/auth/csrf": () => jsonResponse({ csrf_token: "csrf-restored" }),
    });
    renderRoute("/", { auth: "none" });

    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(getCsrfToken()).toBe("csrf-restored");
  });

  it("explains when the API cannot be reached", async () => {
    mockFetch({
      "/api/v1/auth/status": () => {
        throw new TypeError("Failed to fetch");
      },
    });
    renderRoute("/", { auth: "none" });

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Cannot reach the PromptOS API")).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("does not show the sign-in screen to a signed-in user", async () => {
    mockFetch({
      "/api/v1/vault": () => jsonResponse(vaultInfoBody()),
      "/api/v1/vault/tree": () => jsonResponse(treeBody()),
    });
    const { router } = renderRoute("/login?next=/vault");

    expect(await screen.findByRole("heading", { level: 1, name: "Vault" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/vault");
  });

  it("does not show the setup screen once an owner exists", async () => {
    const { router } = renderRoute("/setup", { auth: "signed-out" });

    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });
});

describe("sign-in", () => {
  it("validates the form before sending anything", async () => {
    const fetchMock = mockFetch({});
    renderRoute("/login", { auth: "signed-out" });

    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));

    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Enter your email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports wrong credentials, then signs in and continues to the page", async () => {
    let attempts = 0;
    const fetchMock = mockFetch({
      "/api/v1/auth/login": () => {
        attempts += 1;
        return attempts === 1
          ? problemResponse(401, "invalid_credentials", "The email or password is incorrect.")
          : loginResponse();
      },
      "/api/v1/auth/me": () => jsonResponse(meBody()),
      "/api/v1/auth/csrf": () => jsonResponse({ csrf_token: "csrf-from-login" }),
      "/api/v1/vault": () => jsonResponse(vaultInfoBody()),
      "/api/v1/vault/tree": () => jsonResponse(treeBody()),
    });
    const { router } = renderRoute("/login?next=/vault", { auth: "signed-out" });

    await userEvent.type(await screen.findByLabelText("Email"), "owner@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "wrong password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Sign-in failed")).toBeInTheDocument();
    expect(within(alert).getByText("The email or password is incorrect.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Password"));
    await userEvent.type(screen.getByLabelText("Password"), "correct horse battery staple");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Vault" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/vault");

    const [, second] = requestsTo(fetchMock, "/api/v1/auth/login");
    expect(second).toBeDefined();
    const body = (await second?.clone().json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      email: "owner@example.test",
      password: "correct horse battery staple",
    });
    expect(typeof body.device_name).toBe("string");
    // The session lives in an HttpOnly cookie; the CSRF token only in memory. Web storage
    // holds UI preferences (layout, theme) only.
    const stored = [window.localStorage, window.sessionStorage].flatMap((storage) =>
      Object.keys(storage).map((key) => `${key}=${storage.getItem(key) ?? ""}`),
    );
    expect(stored.join("\n")).not.toMatch(/csrf|session|token|owner@example/i);
    expect(getCsrfToken()).toBe("csrf-from-login");
  });

  it("explains rate limiting and network failures", async () => {
    let attempt = 0;
    mockFetch({
      "/api/v1/auth/login": () => {
        attempt += 1;
        if (attempt === 1) {
          return problemResponse(429, "rate_limited", "Too many attempts. Wait a moment.");
        }
        throw new TypeError("Failed to fetch");
      },
    });
    renderRoute("/login", { auth: "signed-out" });

    await userEvent.type(await screen.findByLabelText("Email"), "owner@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "whatever password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Too many attempts")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Cannot reach PromptOS")).toBeInTheDocument();
  });
});

describe("setup", () => {
  it("checks the password rules locally", async () => {
    const fetchMock = mockFetch({});
    renderRoute("/setup", { auth: "setup" });

    await userEvent.type(await screen.findByLabelText("Your name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "too short");
    await userEvent.type(screen.getByLabelText("Confirm password"), "different");
    await userEvent.click(screen.getByRole("button", { name: "Create account and vault" }));

    expect(screen.getByText("Use at least 12 characters.")).toBeInTheDocument();
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates the owner and the vault, then opens the app", async () => {
    const fetchMock = mockFetch({
      "/api/v1/auth/setup": () => loginResponse(),
      "/api/v1/auth/me": () => jsonResponse(meBody()),
      "/api/v1/auth/csrf": () => jsonResponse({ csrf_token: "csrf-from-login" }),
    });
    const { router } = renderRoute("/setup", { auth: "setup" });

    await userEvent.type(await screen.findByLabelText("Your name"), "Ada Lovelace");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "analytical engine 1843");
    await userEvent.type(screen.getByLabelText("Confirm password"), "analytical engine 1843");
    const vaultName = screen.getByLabelText("Vault name");
    await userEvent.clear(vaultName);
    await userEvent.type(vaultName, "Notebooks");
    await userEvent.click(screen.getByRole("switch", { name: "Starter folders and templates" }));
    await userEvent.click(screen.getByRole("button", { name: "Create account and vault" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");

    const [request] = requestsTo(fetchMock, "/api/v1/auth/setup");
    const body = (await request?.clone().json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      display_name: "Ada Lovelace",
      email: "ada@example.test",
      password: "analytical engine 1843",
      vault_name: "Notebooks",
      starter_content: false,
    });
    expect(body).not.toHaveProperty("confirm_password");
    expect(typeof body.timezone).toBe("string");
  });

  it("tells a second browser that setup is already done", async () => {
    mockFetch({
      "/api/v1/auth/setup": () =>
        problemResponse(409, "setup_already_done", "PromptOS is already set up."),
    });
    renderRoute("/setup", { auth: "setup" });

    await userEvent.type(await screen.findByLabelText("Your name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "analytical engine 1843");
    await userEvent.type(screen.getByLabelText("Confirm password"), "analytical engine 1843");
    await userEvent.click(screen.getByRole("button", { name: "Create account and vault" }));

    expect(await screen.findByText("PromptOS is already set up")).toBeInTheDocument();
  });
});

describe("session expiry and sign-out", () => {
  it("returns to the sign-in screen when the server ends the session", async () => {
    setCsrfToken("csrf-old");
    mockFetch({
      "/api/v1/vault": () => problemResponse(401, "session_expired", "Your session has expired."),
      "/api/v1/vault/tree": () =>
        problemResponse(401, "session_expired", "Your session has expired."),
    });
    const { router } = renderRoute("/vault");

    expect(await screen.findByText("Your session ended")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(new URLSearchParams(router.state.location.search).get("next")).toBe("/vault");
    expect(getCsrfToken()).toBeNull();
    expect(useSessionStore.getState().expired).toBe(true);
  });

  it("signs out from the account menu", async () => {
    setCsrfToken("csrf-current");
    const fetchMock = mockFetch({
      "/api/v1/auth/logout": () => new Response(null, { status: 204 }),
    });
    const { router } = renderRoute("/");
    await screen.findByRole("heading", { level: 1, name: "Dashboard" });

    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    await userEvent.click(within(sidebar).getByRole("button", { name: /Test Owner/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    const [logout] = requestsTo(fetchMock, "/api/v1/auth/logout");
    expect(logout?.method).toBe("POST");
    expect(logout?.headers.get(CSRF_HEADER)).toBe("csrf-current");
    expect(getCsrfToken()).toBeNull();
    await waitFor(() => {
      expect(screen.queryByText("Your session ended")).not.toBeInTheDocument();
    });
  });
});

describe("auth helpers", () => {
  it.each([
    [null, "/"],
    ["/vault", "/vault"],
    ["/vault?tab=1#x", "/vault?tab=1#x"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["https://evil.example", "/"],
    ["javascript:alert(1)", "/"],
    ["/login", "/"],
    ["/setup", "/"],
  ])("safeNextPath(%s) → %s", (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
  });

  it("builds sign-in links", () => {
    expect(loginPath("/")).toBe("/login");
    expect(loginPath("/vault")).toBe("/login?next=%2Fvault");
    expect(loginPath("/vault", "expired")).toBe("/login?next=%2Fvault&reason=expired");
  });

  it("names the device without sending the user agent", () => {
    expect(
      deviceName(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
      ),
    ).toBe("Chrome on Linux");
    expect(
      deviceName(
        "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36",
      ),
    ).toBe("Chrome on Android");
    expect(deviceName("curl/8.0")).toBe("Browser");
  });

  it("requires matching passwords of at least 12 characters", () => {
    const base = {
      display_name: "Ada",
      email: "ada@example.test",
      vault_name: "My Vault",
      starter_content: true,
    };
    expect(
      setupSchema.safeParse({ ...base, password: "x".repeat(12), confirm_password: "x".repeat(12) })
        .success,
    ).toBe(true);
    expect(
      setupSchema.safeParse({ ...base, password: "x".repeat(11), confirm_password: "x".repeat(11) })
        .success,
    ).toBe(false);
    expect(
      setupSchema.safeParse({ ...base, password: " ".repeat(12), confirm_password: " ".repeat(12) })
        .success,
    ).toBe(false);
  });
});
