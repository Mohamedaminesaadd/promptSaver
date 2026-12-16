import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderRoute } from "@/test/utils";

import type { SearchProvider, SearchResult } from "./types";

/**
 * A provider owned by the test: it answers only what each test tells it to. The app
 * itself has no provider until full-text search ships, and never shows invented results.
 */
function controlledProvider() {
  const pending: {
    query: string;
    resolve: (results: SearchResult[]) => void;
    reject: (error: Error) => void;
  }[] = [];
  const search = vi.fn<SearchProvider["search"]>(
    (query) =>
      new Promise<SearchResult[]>((resolve, reject) => {
        pending.push({ query, resolve, reject });
      }),
  );
  const provider: SearchProvider = { id: "test", search };
  const lastRequest = () => {
    const request = pending.at(-1);
    if (!request) throw new Error("No search request was made");
    return request;
  };
  return { provider, search, lastRequest };
}

const result = (overrides: Partial<SearchResult>): SearchResult => ({
  id: "1",
  kind: "note",
  title: "Untitled",
  href: "/vault",
  ...overrides,
});

async function openSearch(provider: SearchProvider | null = null) {
  const view = renderRoute("/", { searchProvider: provider });
  await screen.findByRole("heading", { level: 1, name: "Dashboard" });
  await userEvent.keyboard("/");
  const dialog = await screen.findByRole("dialog", { name: "Search" });
  return { ...view, dialog };
}

describe("Search dialog", () => {
  it("opens with / and focuses the search field", async () => {
    const { dialog } = await openSearch();
    expect(within(dialog).getByRole("combobox", { name: "Search" })).toHaveFocus();
  });

  it("says plainly that search is not available yet (no provider)", async () => {
    const { dialog } = await openSearch(null);
    expect(within(dialog).getByText("Search isn't available yet")).toBeInTheDocument();
    await userEvent.keyboard("roadmap");
    expect(within(dialog).queryAllByRole("option")).toHaveLength(0);
    expect(within(dialog).getByText("Search isn't available yet")).toBeInTheDocument();
  });

  it("does not open while the user types / in a field", async () => {
    renderRoute("/settings");
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    await userEvent.keyboard("/");
    expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument();
    input.remove();
  });

  it("walks through idle, loading and results, then opens the chosen result", async () => {
    const { provider, search, lastRequest } = controlledProvider();
    const { dialog, router } = await openSearch(provider);
    expect(within(dialog).getByText("Search your workspace")).toBeInTheDocument();

    // No options yet: the listbox stays hidden (an empty listbox is invalid ARIA).
    expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument();

    await userEvent.keyboard("link");
    expect(await within(dialog).findByRole("progressbar", { name: "Searching" })).toBeVisible();
    await waitFor(() => {
      expect(search).toHaveBeenCalledTimes(1);
    });
    expect(lastRequest().query).toBe("link");
    expect(search.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);

    lastRequest().resolve([
      result({ id: "a", title: "Linking notes", subtitle: "Guides", href: "/vault" }),
      result({ id: "b", kind: "prompt", title: "Link checker", href: "/prompts" }),
    ]);

    const list = await within(dialog).findByRole("listbox", { name: "Search results" });
    const options = within(list).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Linking notesGuides",
      "Link checker",
    ]);
    expect(within(dialog).getByText("2 results")).toBeInTheDocument();

    await userEvent.keyboard("{ArrowDown}{Enter}");
    await screen.findByRole("heading", { level: 1, name: "Prompts" });
    expect(router.state.location.pathname).toBe("/prompts");
    expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument();
  });

  it("shows a no-results state", async () => {
    const { provider, lastRequest } = controlledProvider();
    const { dialog } = await openSearch(provider);
    await userEvent.keyboard("zzz");
    await waitFor(() => {
      lastRequest().resolve([]);
    });
    expect(await within(dialog).findByText("No results for “zzz”")).toBeInTheDocument();
  });

  it("shows an error state when the provider fails", async () => {
    const { provider, lastRequest } = controlledProvider();
    const { dialog } = await openSearch(provider);
    await userEvent.keyboard("boom");
    await waitFor(() => {
      lastRequest().reject(new Error("Index unavailable"));
    });
    expect(await within(dialog).findByText("Index unavailable")).toBeInTheDocument();
    // Shown as the message title and announced by the live region.
    expect(within(dialog).getAllByText("Search failed")).toHaveLength(2);
  });

  it("closes with Escape and clears the query", async () => {
    const { dialog } = await openSearch();
    await userEvent.keyboard("abc");
    expect(within(dialog).getByRole("combobox")).toHaveValue("abc");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument();
    });
    await userEvent.keyboard("/");
    expect(within(await screen.findByRole("dialog")).getByRole("combobox")).toHaveValue("");
  });

  it("opens from the top bar", async () => {
    renderRoute("/");
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeInTheDocument();
  });
});
