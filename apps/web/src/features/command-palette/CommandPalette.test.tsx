import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { useLayoutStore } from "@/stores/layout-store";
import { useThemeStore } from "@/stores/theme-store";
import { renderRoute } from "@/test/utils";

import { groupCommands, useCommandRegistry } from "./registry";
import type { AppCommand } from "./types";

async function openPalette() {
  const view = renderRoute("/");
  await screen.findByRole("heading", { level: 1, name: "Dashboard" });
  // jsdom reports a Linux platform, so the shortcut is Ctrl+K.
  await userEvent.keyboard("{Control>}k{/Control}");
  const dialog = await screen.findByRole("dialog", { name: "Command palette" });
  return { ...view, dialog };
}

describe("Command palette", () => {
  it("opens with Ctrl+K, focuses the input and lists grouped commands", async () => {
    const { dialog } = await openPalette();
    const input = within(dialog).getByRole("combobox", { name: "Search commands" });
    expect(input).toHaveFocus();

    expect(within(dialog).getAllByRole("group")).toHaveLength(4);
    const headings = [...dialog.querySelectorAll("[cmdk-group-heading]")].map((h) => h.textContent);
    // An editor of the vault gets the new-note command (Phase 4).
    expect(headings).toEqual(["Go to", "General", "Vault", "Appearance"]);
    expect(within(dialog).getByRole("option", { name: /New note/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: "Knowledge Graph" })).toBeInTheDocument();
  });

  it("highlights the first command and moves with the arrow keys", async () => {
    const { dialog } = await openPalette();
    const options = within(dialog).getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");

    await userEvent.keyboard("{ArrowDown}");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("aria-selected", "false");

    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    // `loop`: up from the first command wraps to the last.
    expect(options.at(-1)).toHaveAttribute("aria-selected", "true");
  });

  it("filters as you type and runs the highlighted command with Enter", async () => {
    const { dialog, router } = await openPalette();
    await userEvent.keyboard("graph");
    expect(within(dialog).getAllByRole("option")[0]).toHaveTextContent("Knowledge Graph");

    await userEvent.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { level: 1, name: "Knowledge Graph" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/graph");
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
  });

  it("matches commands by keyword", async () => {
    const { dialog } = await openPalette();
    await userEvent.keyboard("collapse");
    expect(within(dialog).getByRole("option", { name: "Toggle sidebar" })).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(useLayoutStore.getState().sidebarCollapsed).toBe(true);
  });

  it("changes the theme from the Appearance group", async () => {
    const { dialog } = await openPalette();
    await userEvent.click(within(dialog).getByRole("option", { name: "Use dark theme" }));
    expect(useThemeStore.getState().preference).toBe("dark");
  });

  it("shows an empty state when nothing matches", async () => {
    const { dialog } = await openPalette();
    await userEvent.keyboard("qwertyuiop");
    expect(within(dialog).queryAllByRole("option")).toHaveLength(0);
    expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/No commands match/)).toHaveTextContent(
      "No commands match “qwertyuiop”.",
    );
  });

  it("closes with Escape and toggles with the shortcut", async () => {
    await openPalette();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    });

    await userEvent.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
    });
  });

  it("opens from the top bar button", async () => {
    renderRoute("/");
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Command palette" }));
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });
});

describe("command registry", () => {
  const command = (id: string, group: AppCommand["group"]): AppCommand => ({
    id,
    title: id,
    group,
    run: vi.fn(),
  });

  it("registers, replaces by id and unregisters", () => {
    const { register } = useCommandRegistry.getState();
    const first = command("a", "general");
    const unregister = register([first, command("b", "navigation")]);
    expect(useCommandRegistry.getState().commands.map((c) => c.id)).toEqual(["a", "b"]);

    const replacement = { ...command("a", "general"), title: "A2" };
    register([replacement]);
    expect(useCommandRegistry.getState().commands.find((c) => c.id === "a")?.title).toBe("A2");

    // The first registration no longer owns "a", so it only removes "b".
    unregister();
    expect(useCommandRegistry.getState().commands.map((c) => c.id)).toEqual(["a"]);
  });

  it("groups commands in a fixed order and drops empty groups", () => {
    const groups = groupCommands([
      command("theme", "appearance"),
      command("vault", "navigation"),
      command("graph", "navigation"),
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Go to", "Appearance"]);
    expect(groups[0]?.commands.map((c) => c.id)).toEqual(["vault", "graph"]);
  });
});
