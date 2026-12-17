import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { meBody, mockMatchMedia, renderRoute } from "@/test/utils";

import { vaultRepository } from "@/services/vault/vaultRepository";

import { readDraft, writeDraft } from "./lib/drafts";

const NOTE_ID = "0193e0a0-0000-7000-8000-a00000000101";
const CONTENT = "---\ntags: [demo]\n---\n# Hello\n\nSome **bold** text.\n";
const DESKTOP = { "(min-width: 768px)": true, "(min-width: 1280px)": true };

const api = installFakeVaultServer();
let vault: FakeVault;

function setup(options: Parameters<typeof createFakeVault>[1] = {}, content = CONTENT) {
  vault = api.use(createFakeVault([{ id: NOTE_ID, path: "Projects/Hello.md", content }], options));
}

afterEach(() => {
  vi.restoreAllMocks();
});

function editorView(): EditorView {
  const dom = screen.getByTestId("markdown-editor").querySelector<HTMLElement>(".cm-editor");
  const view = dom ? EditorView.findFromDOM(dom) : null;
  if (!view) throw new Error("no editor");
  return view;
}

/** Type at the end of the document, as the keyboard would (a user input transaction). */
function typeInEditor(text: string) {
  const view = editorView();
  act(() => {
    view.dispatch({
      changes: { from: view.state.doc.length, insert: text },
      userEvent: "input.type",
    });
  });
}

async function openNote() {
  const view = renderRoute(`/vault/notes/${NOTE_ID}`);
  await screen.findByTestId("note-editor");
  return view;
}

function saveStatus() {
  return screen.getByTestId("editor-status").querySelector("[data-save-status]");
}

describe("Note editor", () => {
  beforeEach(() => {
    mockMatchMedia(DESKTOP);
  });

  it("opens the note from the API with its title, text and counts", async () => {
    setup();
    await openNote();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Hello");
    expect(editorView().state.doc.toString()).toBe(CONTENT);
    expect(saveStatus()).toHaveTextContent("Saved");
    expect(screen.getByTestId("editor-status")).toHaveTextContent("4 words");
    expect(vault.find("POST", `/api/v1/notes/${NOTE_ID}/opened`)).toHaveLength(1);
  });

  it("saves immediately with Ctrl+S and sends the base revision", async () => {
    setup();
    await openNote();
    typeInEditor("More.\n");
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
    await userEvent.keyboard("{Control>}s{/Control}");
    await waitFor(() => {
      expect(saveStatus()).toHaveTextContent("Saved");
    });
    const puts = vault.find("PUT", `/api/v1/notes/${NOTE_ID}`);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toEqual({ content: `${CONTENT}More.\n`, base_revision: "rev-1" });
    expect(vault.get(NOTE_ID)?.content).toBe(`${CONTENT}More.\n`);
    expect(readDraft(NOTE_ID)).toBeNull();
  });

  it("autosaves after a second without typing", async () => {
    setup();
    await openNote();
    typeInEditor("Autosaved line\n");
    await waitFor(
      () => {
        expect(vault.find("PUT", `/api/v1/notes/${NOTE_ID}`)).toHaveLength(1);
      },
      { timeout: 3000 },
    );
    await waitFor(() => {
      expect(saveStatus()).toHaveTextContent("Saved");
    });
  });

  it("switches between edit, split and preview, and Ctrl+E toggles the preview", async () => {
    setup();
    await openNote();
    const view = screen.getByRole("group", { name: "View" });
    await userEvent.click(within(view).getByRole("button", { name: /Preview/ }));
    const preview = await screen.findByTestId("markdown-view");
    await waitFor(() => {
      expect(within(preview).getByRole("heading", { level: 1, name: "Hello" })).toBeInTheDocument();
    });
    expect(preview.querySelector("strong")).toHaveTextContent("bold");
    // The frontmatter is not part of the preview.
    expect(preview).not.toHaveTextContent("tags:");

    await userEvent.click(within(view).getByRole("button", { name: /Split/ }));
    expect(screen.getByTestId("markdown-editor").parentElement).not.toHaveClass("hidden");
    expect(screen.getByTestId("note-preview")).toBeInTheDocument();

    await userEvent.click(within(view).getByRole("button", { name: /Edit/ }));
    expect(screen.queryByTestId("note-preview")).not.toBeInTheDocument();
    await userEvent.keyboard("{Control>}e{/Control}");
    expect(await screen.findByTestId("note-preview")).toBeInTheDocument();
  });

  it("keeps the local text when the server has a newer version, and shows both", async () => {
    setup();
    await openNote();
    vault.externalEdit(NOTE_ID, "# Hello\n\nWritten in another tab.\n");
    typeInEditor("Mine.\n");
    await userEvent.keyboard("{Control>}s{/Control}");

    const dialog = await screen.findByRole("dialog", { name: "This note changed somewhere else" });
    // Nothing was replaced: the editor still has the local text, and a draft keeps it.
    expect(editorView().state.doc.toString()).toBe(`${CONTENT}Mine.\n`);
    expect(readDraft(NOTE_ID)?.content).toBe(`${CONTENT}Mine.\n`);
    expect(vault.get(NOTE_ID)?.content).toBe("# Hello\n\nWritten in another tab.\n");
    expect(saveStatus()).toHaveTextContent("Conflict");

    await userEvent.click(within(dialog).getByRole("tab", { name: "Server version" }));
    expect(within(dialog).getByRole("tabpanel")).toHaveTextContent("Written in another tab.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Keep my version" }));
    await waitFor(() => {
      expect(vault.get(NOTE_ID)?.content).toBe(`${CONTENT}Mine.\n`);
    });
    const puts = vault.find("PUT", `/api/v1/notes/${NOTE_ID}`);
    // The explicit choice is sent against the server's current revision.
    expect(puts.at(-1)?.body).toMatchObject({ base_revision: "rev-2" });
    await waitFor(() => {
      expect(saveStatus()).toHaveTextContent("Saved");
    });
  });

  it("takes the server version only after confirmation", async () => {
    setup();
    await openNote();
    vault.externalEdit(NOTE_ID, "Server text\n");
    typeInEditor("Local.\n");
    await userEvent.keyboard("{Control>}s{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "This note changed somewhere else" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Use server version" }));
    // A second, explicit confirmation.
    const confirm = within(dialog).getByRole("alert");
    await userEvent.click(within(confirm).getByRole("button", { name: "Use server version" }));
    await waitFor(() => {
      expect(editorView().state.doc.toString()).toBe("Server text\n");
    });
    expect(readDraft(NOTE_ID)).toBeNull();
    expect(saveStatus()).toHaveTextContent("Saved");
  });

  it("can save the local text as a separate note", async () => {
    setup();
    await openNote();
    vault.externalEdit(NOTE_ID, "Server text\n");
    typeInEditor("Local copy.\n");
    await userEvent.keyboard("{Control>}s{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "This note changed somewhere else" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save mine as a new note" }));
    await waitFor(() => {
      expect(vault.find("POST", "/api/v1/notes")).toHaveLength(1);
    });
    const body = vault.find("POST", "/api/v1/notes")[0]?.body as { path: string; content: string };
    expect(body.path).toMatch(/^Projects\/Hello \(conflict \d{4}-\d{2}-\d{2} \d{4}\)\.md$/);
    expect(body.content).toBe(`${CONTENT}Local copy.\n`);
    await waitFor(() => {
      expect(editorView().state.doc.toString()).toBe("Server text\n");
    });
  });

  it("restores an unsaved draft from an earlier visit", async () => {
    setup();
    writeDraft(NOTE_ID, `${CONTENT}Draft line.\n`, "rev-1");
    await openNote();
    expect(editorView().state.doc.toString()).toBe(`${CONTENT}Draft line.\n`);
    expect(saveStatus()).toHaveTextContent("Unsaved changes");
  });

  it("opens the conflict dialog for a draft written against an older revision", async () => {
    setup();
    writeDraft(NOTE_ID, "Old draft\n", "rev-0");
    await openNote();
    expect(
      await screen.findByRole("dialog", { name: "This note changed somewhere else" }),
    ).toBeInTheDocument();
    expect(editorView().state.doc.toString()).toBe("Old draft\n");
  });

  it("keeps saved changes after a reload", async () => {
    setup();
    const first = await openNote();
    typeInEditor("Persisted.\n");
    await userEvent.keyboard("{Control>}s{/Control}");
    await waitFor(() => {
      expect(saveStatus()).toHaveTextContent("Saved");
    });
    first.unmount();

    await openNote();
    expect(editorView().state.doc.toString()).toBe(`${CONTENT}Persisted.\n`);
  });

  it("uploads a pasted image and inserts its embed", async () => {
    setup();
    await openNote();
    // jsdom's FormData cannot travel through Node's fetch, so the repository call is
    // stubbed here; the real upload is covered against the API (smoke test and e2e).
    const upload = vi.spyOn(vaultRepository, "uploadAttachment").mockResolvedValue({
      id: "0193e0a0-0000-7000-8000-f00000000001",
      path: "attachments/photo.png",
      mime_type: "image/png",
      size_bytes: 4,
      embed: "![[photo.png]]",
    });
    const file = new File([new Uint8Array([137, 80, 78, 71])], "photo.png", { type: "image/png" });
    const content = screen.getByTestId("markdown-editor").querySelector(".cm-content");
    if (!content) throw new Error("no content");
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { files: [file], getData: () => "" } });
    act(() => {
      content.dispatchEvent(paste);
    });
    await waitFor(() => {
      expect(editorView().state.doc.toString()).toContain("![[photo.png]]");
    });
    expect(upload).toHaveBeenCalledWith(file);
  });

  it("renames the file from the title when the note has no title property", async () => {
    // Phone layout: one pane (jsdom has no layout, so pane separators would catch clicks).
    mockMatchMedia({});
    setup();
    await openNote();
    const title = screen.getByRole("textbox", { name: "Title" });
    await userEvent.clear(title);
    await userEvent.type(title, "Greetings{Enter}");
    await waitFor(() => {
      expect(vault.find("POST", `/api/v1/notes/${NOTE_ID}/move`)).toHaveLength(1);
    });
    expect(vault.find("POST", `/api/v1/notes/${NOTE_ID}/move`)[0]?.body).toEqual({
      new_path: "Projects/Greetings.md",
      base_revision: "rev-1",
    });
  });

  it("shows invalid frontmatter as a warning without rewriting it", async () => {
    setup({}, "---\ntitle: [unclosed\n: broken\n---\nBody\n");
    await openNote();
    expect(
      await screen.findByText(/frontmatter of this file is not valid YAML/),
    ).toBeInTheDocument();
    expect(vault.find("PATCH", /metadata$/)).toHaveLength(0);
  });

  it("gives viewers a read-only preview", async () => {
    setup({ role: "viewer" });
    renderRoute(`/vault/notes/${NOTE_ID}`, { session: meBody({ role: "viewer" }) });
    await screen.findByTestId("note-editor");
    expect(screen.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();
    expect(await screen.findByTestId("markdown-view")).toBeInTheDocument();
  });

  it("formats the selection from the toolbar", async () => {
    setup({}, "word\n");
    await openNote();
    const view = editorView();
    act(() => {
      view.dispatch({ selection: { anchor: 0, head: 4 } });
    });
    fireEvent.click(screen.getByRole("button", { name: /^Bold/ }));
    expect(view.state.doc.toString()).toBe("**word**\n");
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    expect(view.state.doc.toString()).toBe("word\n");
  });
});
