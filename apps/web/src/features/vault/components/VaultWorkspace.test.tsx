import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { meBody, mockMatchMedia, renderRoute } from "@/test/utils";

const NOTE = "0193e0a0-0000-7000-8000-a00000000301";
const OTHER = "0193e0a0-0000-7000-8000-a00000000302";
const CONTENT = "---\ntags: [demo]\nstatus: draft\n---\n# Plan\n\nText.\n";
const DESKTOP = { "(min-width: 768px)": true, "(min-width: 1280px)": true };
const TABLET = { "(min-width: 768px)": true };

const api = installFakeVaultServer();
let vault: FakeVault;

function setup(content = CONTENT) {
  vault = api.use(
    createFakeVault([
      { id: NOTE, path: "Projects/Plan.md", content },
      { id: OTHER, path: "Inbox.md" },
    ]),
  );
}

function workspace() {
  return screen.getByTestId("vault-workspace");
}

describe("Vault workspace layout", () => {
  it("shows explorer, note and inspector side by side on a desktop", async () => {
    mockMatchMedia(DESKTOP);
    setup();
    renderRoute(`/vault/notes/${NOTE}`);
    await screen.findByTestId("note-editor");
    expect(workspace()).toHaveAttribute("data-layout", "desktop");
    const explorer = screen.getByRole("complementary", { name: "Explorer" });
    expect(within(explorer).getByTestId("vault-explorer")).toBeInTheDocument();
    const inspector = screen.getByRole("complementary", { name: "Inspector" });
    expect(await within(inspector).findByTestId("note-inspector")).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize explorer" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize inspector" })).toBeInTheDocument();
    // The editor has the full toolbar at this width.
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeInTheDocument();
  });

  it("keeps two panes on a tablet and opens the inspector as a drawer", async () => {
    mockMatchMedia(TABLET);
    setup();
    renderRoute(`/vault/notes/${NOTE}`);
    await screen.findByTestId("note-editor");
    expect(workspace()).toHaveAttribute("data-layout", "tablet");
    expect(screen.getByRole("complementary", { name: "Explorer" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Inspector" })).not.toBeInTheDocument();

    // fireEvent: jsdom boxes are empty, so pointer events would land on the separators.
    fireEvent.click(screen.getByRole("button", { name: "Show inspector" }));
    const drawer = await screen.findByRole("dialog", { name: "Inspector" });
    expect(await within(drawer).findByTestId("note-inspector")).toBeInTheDocument();
  });

  it("uses a single pane on a phone, with the explorer in a drawer", async () => {
    mockMatchMedia({});
    setup();
    renderRoute("/vault");
    await screen.findByTestId("vault-workspace");
    expect(workspace()).toHaveAttribute("data-layout", "mobile");
    expect(screen.queryByRole("complementary", { name: "Explorer" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("vault-explorer")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show explorer" }));
    const drawer = await screen.findByRole("dialog", { name: "Explorer" });
    await userEvent.click(within(drawer).getByRole("link", { name: /Inbox/ }));

    // Choosing a note opens it and closes the drawer.
    expect(await screen.findByTestId("note-editor")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Explorer" })).not.toBeInTheDocument();
    });
    // Formatting moves to a touch toolbar under the text.
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeInTheDocument();
  });

  it("toggles the explorer with Ctrl+\\ on a desktop", async () => {
    mockMatchMedia(DESKTOP);
    setup();
    renderRoute("/vault");
    await screen.findByTestId("vault-explorer");
    expect(screen.queryByRole("button", { name: "Show explorer" })).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "\\", code: "Backslash", ctrlKey: true });
    expect(await screen.findByRole("button", { name: "Show explorer" })).toBeInTheDocument();
  });
});

describe("Inspector", () => {
  async function openInspector(role: "owner" | "viewer" = "owner") {
    mockMatchMedia({});
    renderRoute(`/vault/notes/${NOTE}`, { session: meBody({ role }) });
    await screen.findByTestId("note-editor");
    await userEvent.click(screen.getByRole("button", { name: "Show inspector" }));
    const drawer = await screen.findByRole("dialog", { name: "Inspector" });
    return within(drawer).findByTestId("note-inspector");
  }

  function patches() {
    return vault.find("PATCH", `/api/v1/notes/${NOTE}/metadata`).map((r) => r.body);
  }

  it("shows the properties and details of the note", async () => {
    setup();
    const inspector = within(await openInspector());
    expect(inspector.getByRole("textbox", { name: "Title property" })).toHaveValue("");
    expect(inspector.getByRole("switch", { name: "Favorite" })).not.toBeChecked();
    expect(inspector.getByText("#demo")).toBeInTheDocument();
    expect(inspector.getByText("Projects/Plan.md")).toBeInTheDocument();
    // Keys PromptOS has no field for are listed as they are.
    expect(inspector.getByRole("textbox", { name: "status" })).toHaveValue("draft");
  });

  it("sends only the changed key through the metadata endpoint", async () => {
    setup();
    const inspector = within(await openInspector());
    await userEvent.click(inspector.getByRole("switch", { name: "Favorite" }));
    await waitFor(() => {
      expect(patches()).toEqual([{ patch: { favorite: true }, base_revision: "rev-1" }]);
    });
    await waitFor(() => {
      expect(inspector.getByRole("switch", { name: "Favorite" })).toBeChecked();
    });
    // The server's file keeps the other keys; the editor shows the new text.
    expect(vault.get(NOTE)?.frontmatter).toMatchObject({ status: "draft", favorite: true });
  });

  it("adds a tag and a custom property", async () => {
    setup();
    const inspector = within(await openInspector());
    await userEvent.type(inspector.getByRole("textbox", { name: "Tags" }), "Work{Enter}");
    await waitFor(() => {
      expect(patches()[0]).toEqual({ patch: { tags: ["demo", "Work"] }, base_revision: "rev-1" });
    });
    // The next change starts from the revision the server returned.
    await waitFor(() => {
      expect(vault.get(NOTE)?.revision).not.toBe("rev-1");
    });
    const afterTag = vault.get(NOTE)?.revision;
    await userEvent.click(inspector.getByRole("button", { name: "Add property" }));
    await userEvent.type(inspector.getByRole("textbox", { name: "Name" }), "priority");
    await userEvent.type(inspector.getByRole("textbox", { name: "Value" }), "3");
    await userEvent.click(inspector.getByRole("button", { name: "Add" }));
    await waitFor(() => {
      expect(patches()[1]).toEqual({ patch: { priority: 3 }, base_revision: afterTag });
    });
  });

  it("removes a custom property with a null patch", async () => {
    setup();
    const inspector = within(await openInspector());
    await userEvent.click(inspector.getByRole("button", { name: "Remove property status" }));
    await waitFor(() => {
      expect(patches()).toEqual([{ patch: { status: null }, base_revision: "rev-1" }]);
    });
  });

  it("shows invalid frontmatter as a warning and offers no editing", async () => {
    setup("---\ntags: [demo\nbroken line\n---\nText.\n");
    const inspector = within(await openInspector());
    expect(inspector.getByRole("alert")).toHaveTextContent("The frontmatter is not valid YAML.");
    expect(inspector.queryByRole("switch", { name: "Favorite" })).not.toBeInTheDocument();
    expect(patches()).toHaveLength(0);
  });

  it("is read-only for viewers", async () => {
    setup();
    const inspector = within(await openInspector("viewer"));
    expect(inspector.getByRole("switch", { name: "Favorite" })).toBeDisabled();
    expect(inspector.queryByRole("button", { name: "Add property" })).not.toBeInTheDocument();
  });
});
