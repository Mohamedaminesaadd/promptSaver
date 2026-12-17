import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { jsonResponse, meBody, mockFetch, renderWithProviders } from "@/test/utils";

import { App } from "./App";

describe("App", () => {
  it("checks the session, then renders the shell and the dashboard", async () => {
    const fetchMock = mockFetch({
      "/api/v1/auth/status": () => jsonResponse({ setup_required: false, authenticated: true }),
      "/api/v1/auth/me": () => jsonResponse(meBody()),
      "/api/v1/auth/csrf": () => jsonResponse({ csrf_token: "csrf-from-test" }),
    });

    renderWithProviders(<App />);

    // Auth check, then the lazily loaded page: allow for a busy test machine.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dashboard" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(sidebar).getByRole("link", { name: "System status" })).toBeInTheDocument();
    expect(within(sidebar).getByText("Test Owner")).toBeInTheDocument();
    expect(document.title).toBe("Dashboard · PromptOS");
    const paths = fetchMock.mock.calls.map(
      ([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname,
    );
    expect(paths).toEqual(
      expect.arrayContaining(["/api/v1/auth/status", "/api/v1/auth/me", "/api/v1/auth/csrf"]),
    );
  });
});
