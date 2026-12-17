import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { PRIMARY_NAVIGATION, SECONDARY_NAVIGATION } from "@/app/navigation";
import {
  healthBody,
  jsonResponse,
  mockFetch,
  readinessBody,
  renderRoute,
  treeBody,
  vaultInfoBody,
} from "@/test/utils";

function sidebarNav() {
  const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
  return within(sidebar).getByRole("navigation", { name: "Main" });
}

describe("router", () => {
  it("navigates from the dashboard to the system status page", async () => {
    mockFetch({
      "/api/v1/health": () => jsonResponse(healthBody()),
      "/api/v1/health/ready": () => jsonResponse(readinessBody()),
    });
    const { router } = renderRoute("/");
    await screen.findByRole("heading", { level: 1, name: "Dashboard" });

    await userEvent.click(within(sidebarNav()).getByRole("link", { name: "System status" }));

    // The page's code loads first (lazy route); the location commits with it.
    expect(
      await screen.findByRole("heading", { level: 1, name: "System status" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/system");
    expect(document.title).toBe("System status · PromptOS");
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(within(trail).getByText("System status")).toHaveAttribute("aria-current", "page");
  });

  it.each([...PRIMARY_NAVIGATION, ...SECONDARY_NAVIGATION].filter((d) => d.id !== "system"))(
    "renders the $label page shell at $path",
    async (destination) => {
      mockFetch({
        "/api/v1/vault": () => jsonResponse(vaultInfoBody()),
        "/api/v1/vault/tree": () => jsonResponse(treeBody()),
      });
      renderRoute(destination.path);

      expect(
        await screen.findByRole("heading", { level: 1, name: destination.label }),
      ).toBeInTheDocument();
      expect(document.title).toBe(`${destination.label} · PromptOS`);
      // The dashboard and the vault (status view since Phase 3) show real content.
      const placeholder = destination.id !== "dashboard" && destination.id !== "vault";
      if (destination.availableInPhase !== undefined && placeholder) {
        expect(
          screen.getByText(`Arrives in Phase ${String(destination.availableInPhase)}`),
        ).toBeInTheDocument();
      }
    },
  );

  it("marks the current destination as active in every navigation", async () => {
    renderRoute("/graph");
    await screen.findByRole("heading", { level: 1, name: "Knowledge Graph" });

    const active = within(sidebarNav()).getByRole("link", { name: "Knowledge Graph" });
    expect(active).toHaveAttribute("aria-current", "page");
    expect(within(sidebarNav()).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute(
      "aria-current",
    );
    const rail = within(screen.getByRole("complementary", { name: "Navigation rail" })).getByRole(
      "navigation",
      { name: "Main" },
    );
    expect(within(rail).getByRole("link", { name: "Knowledge Graph" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("renders the not-found page for unknown routes", async () => {
    renderRoute("/does/not/exist");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    expect(document.title).toBe("Page not found · PromptOS");
  });
});
