import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { meBody, mockMatchMedia, renderRoute } from "@/test/utils";

import { DRAG_TYPE } from "./tree-model";

const HELLO = "0193e0a0-0000-7000-8000-a00000000201";
const PROMPT = "0193e0a0-0000-7000-8000-a00000000202";

const api = installFakeVaultServer();
let vault: FakeVault;

function setup(role: "owner" | "editor" | "viewer" = "owner") {
  vault = api.use(
    createFakeVault(
      [
        { id: HELLO, path: "Projects/Hello.md", favorite: true },
        { id: PROMPT, path: "Prompts/Summarize.md", type: "prompt" },
        { path: "Inbox.md" },
      ],
      { role },
    ),
  );
}

/**
 * The explorer in the phone drawer. (In jsdom every element has an empty box, so the
 * desktop panel separators would claim every pointer event; the explorer is the same
 * component in both places.)
 */
async function openExplorer(role: "owner" | "viewer" = "owner") {
  renderRoute("/vault", { session: meBody({ role }) });
  await userEvent.click(await screen.findByRole("button", { name: "Show explorer" }));
  const drawer = await screen.findByRole("dialog", { name: "Explorer" });
  const explorer = within(drawer).getByTestId("vault-explorer");
  const files = await within(explorer).findByRole("list", { name: "Files" });
  return { explorer, files };
}

/** A stand-in for the browser's DataTransfer (jsdom has none). */
function dataTransfer() {
  const data = new Map<string, string>();
  return {
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
    dropEffect: "none",
    effectAllowed: "all",
  };
}

describe("Explorer", () => {
  beforeEach(() => {
    mockMatchMedia({});
  });

  it("shows the vault tree from the API, with folders that expand", async () => {
    setup();
    const { files } = await openExplorer();
    const projects = within(files).getByRole("button", { name: "Projects" });
    expect(within(files).getByRole("link", { name: /Inbox/ })).toBeInTheDocument();
    expect(projects).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(projects);
    expect(projects).toHaveAttribute("aria-expanded", "true");
    expect(within(files).getByRole("link", { name: /Hello/ })).toHaveAttribute(
      "href",
      `/vault/notes/${HELLO}`,
    );
  });

  it("lists favorites in their own section", async () => {
    setup();
    const { explorer } = await openExplorer();
    const favorites = within(explorer).getByRole("region", { name: /^Favorites/ });
    expect(await within(favorites).findByRole("link", { name: /Hello/ })).toBeInTheDocument();
    expect(within(favorites).queryByRole("link", { name: /Inbox/ })).not.toBeInTheDocument();
  });

  it("filters notes by title or path", async () => {
    setup();
    const { explorer } = await openExplorer();
    await userEvent.type(
      within(explorer).getByRole("searchbox", { name: "Filter notes by title or path" }),
      "summ",
    );
    const matches = within(explorer).getByRole("region", { name: "Matching notes" });
    expect(within(matches).getByRole("link", { name: /Summarize/ })).toBeInTheDocument();
    expect(within(matches).queryByRole("link", { name: /Inbox/ })).not.toBeInTheDocument();
    expect(within(explorer).getByRole("status")).toHaveTextContent("1");
  });

  it("creates a note from the header and opens it", async () => {
    setup();
    const { explorer } = await openExplorer();
    await userEvent.click(within(explorer).getByRole("button", { name: "New note" }));
    const dialog = await screen.findByRole("dialog", { name: "New note" });
    const title = within(dialog).getByRole("textbox", { name: "Title" });
    await userEvent.clear(title);
    await userEvent.type(title, "Ideas");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(vault.find("POST", "/api/v1/notes")).toHaveLength(1);
    });
    expect(vault.find("POST", "/api/v1/notes")[0]?.body).toMatchObject({ title: "Ideas" });
    expect(await screen.findByRole("textbox", { name: "Title" })).toHaveValue("Ideas");
    expect([...vault.notes.values()].some((entry) => entry.note.path === "Ideas.md")).toBe(true);
  });

  it("creates a folder", async () => {
    setup();
    const { explorer, files } = await openExplorer();
    await userEvent.click(within(explorer).getByRole("button", { name: "New folder" }));
    const dialog = await screen.findByRole("dialog", { name: "New folder" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Folder name" }), "Archive");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => {
      expect(vault.find("POST", "/api/v1/folders")[0]?.body).toEqual({ path: "Archive" });
    });
    expect(await within(files).findByRole("button", { name: "Archive" })).toBeInTheDocument();
  });

  it("renames a note from its menu, with the revision it knows", async () => {
    setup();
    const { files } = await openExplorer();
    await userEvent.click(within(files).getByRole("button", { name: "Projects" }));
    await userEvent.click(within(files).getByRole("button", { name: "Actions for Hello" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename note" });
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    expect(name).toHaveValue("Hello");
    await userEvent.clear(name);
    await userEvent.type(name, "Greetings");
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

    await waitFor(() => {
      expect(vault.find("POST", `/api/v1/notes/${HELLO}/move`)).toHaveLength(1);
    });
    expect(vault.find("POST", `/api/v1/notes/${HELLO}/move`)[0]?.body).toEqual({
      new_path: "Projects/Greetings.md",
      base_revision: "rev-1",
    });
    expect(await within(files).findByRole("link", { name: /Greetings/ })).toBeInTheDocument();
  });

  it("moves a note to another folder from the move dialog", async () => {
    setup();
    const { files } = await openExplorer();
    await userEvent.click(within(files).getByRole("button", { name: "Actions for Inbox" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }));
    const dialog = await screen.findByRole("dialog", { name: /Move/ });
    const destinations = within(dialog).getByRole("listbox", { name: "Destination folder" });
    await userEvent.click(await within(destinations).findByRole("option", { name: "Projects" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Move here" }));
    await waitFor(() => {
      expect(vault.get(vault.find("POST", /\/move$/)[0]?.path.split("/")[4] ?? "")?.path).toBe(
        "Projects/Inbox.md",
      );
    });
  });

  it("moves a note by dragging it onto a folder", async () => {
    setup();
    const { files } = await openExplorer();
    const transfer = dataTransfer();
    const inbox = within(files).getByRole("link", { name: /Inbox/ });
    const projects = within(files).getByRole("button", { name: "Projects" });
    fireEvent.dragStart(inbox, { dataTransfer: transfer });
    expect(transfer.types).toContain(DRAG_TYPE);
    fireEvent.dragOver(projects, { dataTransfer: transfer });
    fireEvent.drop(projects, { dataTransfer: transfer });

    await waitFor(() => {
      expect(vault.find("POST", /\/notes\/[^/]+\/move$/)).toHaveLength(1);
    });
    expect(vault.find("POST", /\/move$/)[0]?.body).toMatchObject({
      new_path: "Projects/Inbox.md",
    });
  });

  it("ignores drops that do not come from the tree", async () => {
    setup();
    const { files } = await openExplorer();
    const transfer = dataTransfer();
    transfer.setData("text/plain", "Projects");
    fireEvent.drop(within(files).getByRole("button", { name: "Projects" }), {
      dataTransfer: transfer,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(vault.find("POST", /\/move$/)).toHaveLength(0);
  });

  it("moves a note to the trash after confirmation", async () => {
    setup();
    const { files } = await openExplorer();
    await userEvent.click(within(files).getByRole("button", { name: "Actions for Inbox" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to trash" }));
    const dialog = await screen.findByRole("dialog", { name: "Move note to trash?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Move to trash" }));
    await waitFor(() => {
      expect(vault.find("DELETE", /\/api\/v1\/notes\//)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(within(files).queryByRole("link", { name: /Inbox/ })).not.toBeInTheDocument();
    });
  });

  it("gives viewers no write actions", async () => {
    setup("viewer");
    const { explorer, files } = await openExplorer("viewer");
    expect(within(explorer).queryByRole("button", { name: "New note" })).not.toBeInTheDocument();
    expect(within(explorer).queryByRole("button", { name: "New folder" })).not.toBeInTheDocument();
    // The row (the link's parent) is draggable only for writers.
    expect(within(files).getByRole("link", { name: /Inbox/ }).parentElement).not.toHaveAttribute(
      "draggable",
    );
    await userEvent.click(within(files).getByRole("button", { name: "Actions for Inbox" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Download"]);
  });
});
