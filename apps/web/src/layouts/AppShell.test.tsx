import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LAYOUT_STORAGE_KEY, useLayoutStore } from "@/stores/layout-store";
import { useThemeStore } from "@/stores/theme-store";
import { renderRoute } from "@/test/utils";

async function renderShell(path = "/") {
  const view = renderRoute(path);
  await screen.findByRole("heading", { level: 1 });
  return view;
}

const sidebar = () => screen.getByRole("complementary", { name: "Sidebar" });

/** The mobile tab bar (also labelled "Main"; CSS shows one navigation per breakpoint). */
function tabBar() {
  const nav = screen
    .getAllByRole("navigation", { name: "Main" })
    .find((element) => element.dataset.slot === "bottom-nav");
  if (!nav) throw new Error("Bottom navigation not rendered");
  return nav;
}

describe("Sidebar", () => {
  it("collapses to icons, keeps link names and persists the choice", async () => {
    await renderShell();
    const toggle = within(sidebar()).getByRole("button", { name: "Collapse sidebar" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "app-sidebar");

    await userEvent.click(toggle);

    expect(sidebar()).toHaveAttribute("data-collapsed", "true");
    const expand = within(sidebar()).getByRole("button", { name: "Expand sidebar" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    // Labels become visually hidden, so links keep their accessible names.
    expect(within(sidebar()).getByRole("link", { name: "Vault" })).toBeInTheDocument();
    const stored = JSON.parse(window.localStorage.getItem(LAYOUT_STORAGE_KEY) ?? "{}") as {
      state?: { sidebarCollapsed?: boolean };
    };
    expect(stored.state?.sidebarCollapsed).toBe(true);
  });

  it("shows the label in a tooltip when collapsed", async () => {
    useLayoutStore.setState({ sidebarCollapsed: true });
    await renderShell();
    const link = within(sidebar()).getByRole("link", { name: "Prompts" });

    act(() => {
      link.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Prompts");
  });

  it("keeps token styling on icon-only links (sidebar collapsed, rail)", async () => {
    useLayoutStore.setState({ sidebarCollapsed: true });
    await renderShell("/vault");
    const rail = screen.getByRole("complementary", { name: "Navigation rail" });
    for (const container of [sidebar(), rail]) {
      const active = within(container).getByRole("link", { name: "Vault" });
      const inactive = within(container).getByRole("link", { name: "Prompts" });
      // Regression: Radix Slot stringified NavLink's className function into the DOM.
      expect(active.className).not.toContain("=>");
      expect(active).toHaveClass("bg-sidebar-accent");
      expect(inactive).toHaveClass("text-muted-foreground");
      expect(inactive).not.toHaveClass("bg-sidebar-accent");
    }
  });

  it("restores the collapsed state from storage", async () => {
    window.localStorage.setItem(
      LAYOUT_STORAGE_KEY,
      JSON.stringify({ state: { sidebarCollapsed: true }, version: 1 }),
    );
    await useLayoutStore.persist.rehydrate();
    await renderShell();
    expect(sidebar()).toHaveAttribute("data-collapsed", "true");
  });
});

describe("mobile and tablet navigation", () => {
  it("opens every section from the tab bar's More button", async () => {
    await renderShell();
    const more = within(tabBar()).getByRole("button", { name: "More" });
    expect(more).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(more);

    const sheet = await screen.findByRole("dialog", { name: "Navigation" });
    const all = within(sheet).getByRole("navigation", { name: "All sections" });
    expect(within(all).getAllByRole("link")).toHaveLength(9);
    expect(within(all).getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await userEvent.click(within(all).getByRole("link", { name: "Automation Studio" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Navigation" })).not.toBeInTheDocument();
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Automation Studio" }),
    ).toBeInTheDocument();
  });

  it("steps the tab bar aside while the on-screen keyboard is open, not when zoomed", async () => {
    const listeners = new Set<() => void>();
    const visualViewport = {
      height: window.innerHeight,
      scale: 1,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    };
    vi.stubGlobal("visualViewport", visualViewport);
    const resize = (height: number, scale = 1) => {
      act(() => {
        Object.assign(visualViewport, { height, scale });
        for (const listener of listeners) listener();
      });
    };
    await renderShell();
    expect(tabBar()).not.toHaveAttribute("data-hidden");

    resize(window.innerHeight * 0.5); // keyboard up
    expect(tabBar()).toHaveAttribute("data-hidden", "true");
    expect(tabBar()).toHaveAttribute("inert");

    resize(window.innerHeight); // keyboard down
    expect(tabBar()).not.toHaveAttribute("data-hidden");

    resize(window.innerHeight / 2, 2); // pinch-zoom 2x
    expect(tabBar()).not.toHaveAttribute("data-hidden");
  });

  it("marks the active tab in the tab bar", async () => {
    await renderShell("/prompts");
    expect(within(tabBar()).getByRole("link", { name: "Prompts" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the labelled navigation from the rail", async () => {
    await renderShell();
    const rail = screen.getByRole("complementary", { name: "Navigation rail" });
    await userEvent.click(
      within(rail).getByRole("button", { name: "Show navigation with labels" }),
    );
    expect(await screen.findByRole("dialog", { name: "Navigation" })).toBeInTheDocument();
  });
});

describe("top bar", () => {
  it("switches the theme from the theme menu", async () => {
    await renderShell();
    await userEvent.click(screen.getByRole("button", { name: "Theme: System" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Dark" }));

    expect(useThemeStore.getState().preference).toBe("dark");
    expect(screen.getByRole("button", { name: "Theme: Dark" })).toBeInTheDocument();
  });

  it("shows breadcrumbs for the current page", async () => {
    await renderShell("/system");
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(trail)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Settings", "System status"]);
  });

  it("offers a skip link to the main content", async () => {
    await renderShell();
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });

  it("moves focus to the new page after navigation", async () => {
    await renderShell();
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Vault" }));
    await screen.findByRole("heading", { level: 1, name: "Vault" });
    await waitFor(() => {
      expect(screen.getByRole("main")).toHaveFocus();
    });
  });
});
