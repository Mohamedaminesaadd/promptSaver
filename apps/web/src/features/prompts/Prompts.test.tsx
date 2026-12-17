import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { meBody, mockMatchMedia, renderRoute } from "@/test/utils";

const SUMMARIZE = "0193e0a0-0000-7000-8000-a00000000401";
const TRANSLATE = "0193e0a0-0000-7000-8000-a00000000402";
const NOTE = "0193e0a0-0000-7000-8000-a00000000403";

const SUMMARIZE_TEXT = [
  "---",
  "type: prompt",
  "category: Writing",
  "tags: [ai]",
  "favorite: true",
  "description: Short summaries",
  "---",
  "# Summarize",
  "",
  "Notes about this prompt.",
  "",
  "```prompt",
  "Summarize {{topic}} in a {{tone}} tone. Keep \\{{literal}} as is.",
  "```",
  "",
].join("\n");

const api = installFakeVaultServer();
let vault: FakeVault;

function setup() {
  vault = api.use(
    createFakeVault([
      { id: SUMMARIZE, path: "Prompts/Summarize.md", content: SUMMARIZE_TEXT },
      {
        id: TRANSLATE,
        path: "Prompts/Translate.md",
        content: "---\ntype: prompt\ncategory: Language\ntags: [lang]\n---\nTranslate {{text}}.\n",
      },
      { id: NOTE, path: "Notes/Plain.md" },
    ]),
  );
}

function promptRequests() {
  return vault.find("GET", "/api/v1/prompts");
}

describe("Prompt library", () => {
  beforeEach(() => {
    mockMatchMedia({ "(min-width: 768px)": true, "(min-width: 1280px)": true });
  });

  it("lists the prompts of the vault as cards, and only prompts", async () => {
    setup();
    renderRoute("/prompts");
    const list = await screen.findByRole("list", { name: "Prompts" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(list).getByRole("link", { name: /Summarize/ })).toHaveAttribute(
      "href",
      `/prompts/${SUMMARIZE}`,
    );
    expect(within(list).queryByText("Plain")).not.toBeInTheDocument();
    // Usage comes from PostgreSQL; nothing is invented before the first use.
    expect(within(list).getAllByText("Not used yet")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Cards" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches to the list layout", async () => {
    setup();
    const user = userEvent.setup();
    const { router } = renderRoute("/prompts");
    await screen.findByRole("list", { name: "Prompts" });
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(router.state.location.search).toContain("view=list");
    expect(screen.getByRole("list", { name: "Prompts" })).toHaveClass("divide-y");
  });

  it("searches on the server, debounced, and keeps the query in the URL", async () => {
    setup();
    const user = userEvent.setup();
    const { router } = renderRoute("/prompts");
    await screen.findByRole("list", { name: "Prompts" });
    await user.type(screen.getByRole("searchbox", { name: "Search prompts" }), "trans");
    await waitFor(() => {
      expect(promptRequests().some((r) => r.query.get("q") === "trans")).toBe(true);
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole("list", { name: "Prompts" })).getAllByRole("listitem"),
      ).toHaveLength(1);
    });
    expect(router.state.location.search).toContain("q=trans");
  });

  it("filters by category, tag and favorites through the API", async () => {
    setup();
    const user = userEvent.setup();
    renderRoute("/prompts");
    await screen.findByRole("list", { name: "Prompts" });

    await user.click(screen.getByRole("combobox", { name: "Category" }));
    await user.click(await screen.findByRole("option", { name: /Language/ }));
    await waitFor(() => {
      expect(promptRequests().at(-1)?.query.get("category")).toBe("Language");
    });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Translate/ })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Summarize/ })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.click(screen.getByRole("combobox", { name: "Tag" }));
    await user.click(await screen.findByRole("option", { name: /ai/ }));
    await waitFor(() => {
      expect(promptRequests().at(-1)?.query.get("tag")).toBe("ai");
    });

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.click(screen.getByRole("button", { name: /Favorites/ }));
    await waitFor(() => {
      expect(promptRequests().at(-1)?.query.get("favorite")).toBe("true");
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole("list", { name: "Prompts" })).getAllByRole("listitem"),
      ).toHaveLength(1);
    });
  });

  it("shows a designed empty state when nothing matches", async () => {
    setup();
    renderRoute("/prompts?q=nothing-like-this");
    expect(await screen.findByText("No prompts match")).toBeInTheDocument();
  });

  it("shows the empty state of a vault without prompts", async () => {
    vault = api.use(createFakeVault([{ path: "Inbox.md" }]));
    renderRoute("/prompts");
    expect(await screen.findByText("No prompts yet")).toBeInTheDocument();
  });

  it("marks a prompt as favorite through the metadata endpoint", async () => {
    setup();
    const user = userEvent.setup();
    renderRoute("/prompts");
    const list = await screen.findByRole("list", { name: "Prompts" });
    const card = within(list)
      .getByRole("link", { name: /Translate/ })
      .closest("li");
    if (!card) throw new Error("no card");
    await user.click(within(card).getByRole("button", { name: /favorite/i }));
    await waitFor(() => {
      expect(vault.find("PATCH", `/api/v1/notes/${TRANSLATE}/metadata`)[0]?.body).toEqual({
        patch: { favorite: true },
        base_revision: vault.notes.get(TRANSLATE)?.history[0]?.revision,
      });
    });
    expect(vault.get(TRANSLATE)?.favorite).toBe(true);
  });
});

describe("Prompt detail", () => {
  beforeEach(() => {
    mockMatchMedia({ "(min-width: 768px)": true, "(min-width: 1280px)": true });
  });

  async function openPrompt(role: "owner" | "viewer" = "owner") {
    const user = userEvent.setup();
    renderRoute(`/prompts/${SUMMARIZE}`, { session: meBody({ role }) });
    await screen.findByRole("heading", { level: 1, name: "Summarize" });
    return user;
  }

  function rendered() {
    return screen.getByLabelText("Rendered prompt");
  }

  it("discovers the variables and renders a live preview", async () => {
    setup();
    const user = await openPrompt();
    const variables = screen.getByRole("region", { name: "Variables" });
    const topic = within(variables).getByRole("textbox", { name: /^topic/ });
    expect(topic).toHaveAttribute("aria-required", "true");
    expect(within(variables).getByRole("textbox", { name: /^tone/ })).toBeInTheDocument();
    // An escaped placeholder is text, not a variable.
    expect(within(variables).queryByRole("textbox", { name: /literal/ })).not.toBeInTheDocument();

    expect(rendered()).toHaveTextContent("Summarize {{topic}} in a {{tone}} tone.");
    expect(rendered().querySelectorAll("mark")).toHaveLength(2);
    await user.type(topic, "the meeting");
    expect(rendered()).toHaveTextContent(
      "Summarize the meeting in a {{tone}} tone. Keep {{literal}} as is.",
    );
    expect(screen.getByText("Not filled in: tone")).toBeInTheDocument();
  });

  it("refuses to copy while a required variable is empty", async () => {
    setup();
    const user = await openPrompt();
    await user.click(screen.getByRole("button", { name: "Copy prompt" }));
    const variables = screen.getByRole("region", { name: "Variables" });
    expect(await within(variables).findByText("Required.")).toBeInTheDocument();
    expect(within(variables).getByRole("textbox", { name: /^topic/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(vault.find("POST", `/api/v1/prompts/${SUMMARIZE}/usage`)).toHaveLength(0);
  });

  it("copies the rendered prompt and records the use in the database", async () => {
    setup();
    const user = await openPrompt();
    await user.type(screen.getByRole("textbox", { name: /^topic/ }), "Q4");
    await user.type(screen.getByRole("textbox", { name: /^tone/ }), "calm");
    await user.click(screen.getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => {
      expect(vault.find("POST", `/api/v1/prompts/${SUMMARIZE}/usage`)).toHaveLength(1);
    });
    expect(await navigator.clipboard.readText()).toBe(
      "Summarize Q4 in a calm tone. Keep {{literal}} as is.",
    );
    expect(vault.find("POST", `/api/v1/prompts/${SUMMARIZE}/usage`)[0]?.body).toMatchObject({
      action: "copy",
      variables: { topic: "Q4", tone: "calm" },
    });
    // The note file is not touched by usage.
    expect(vault.find("PUT", `/api/v1/notes/${SUMMARIZE}`)).toHaveLength(0);
    expect(vault.get(SUMMARIZE)?.content).toBe(SUMMARIZE_TEXT);
    // Stats come back from the server.
    await waitFor(() => {
      expect(screen.getByText("Uses").nextElementSibling).toHaveTextContent("1");
    });
  });

  it("copies the raw prompt with its placeholders", async () => {
    setup();
    const user = await openPrompt();
    await user.click(screen.getByRole("button", { name: "Copy raw" }));
    await waitFor(async () => {
      expect(await navigator.clipboard.readText()).toBe(
        "Summarize {{topic}} in a {{tone}} tone. Keep \\{{literal}} as is.",
      );
    });
  });

  it("says that running a prompt arrives in Phase 9, and offers no run button", async () => {
    setup();
    await openPrompt();
    expect(screen.getByText(/arrives with the AI assistant \(Phase 9\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /run|execute/i })).not.toBeInTheDocument();
  });

  it("opens the history of the prompt", async () => {
    setup();
    const user = await openPrompt();
    await user.click(screen.getByRole("button", { name: "History" }));
    const sheet = await screen.findByRole("dialog");
    const versions = await within(sheet).findByRole("list", { name: "Versions, newest first" });
    expect(within(versions).getByText("v1")).toBeInTheDocument();
    expect(within(versions).getByText("Current")).toBeInTheDocument();
  });

  it("shows a not-found state for a note that is not a prompt", async () => {
    setup();
    renderRoute(`/prompts/${NOTE}`);
    expect(await screen.findByText(/not a prompt|does not exist|not found/i)).toBeInTheDocument();
  });
});
