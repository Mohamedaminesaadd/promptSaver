import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { mockMatchMedia, renderRoute } from "@/test/utils";

const NOTE = "0193e0a0-0000-7000-8000-a00000000501";
const V1 = "# Draft\n\nFirst line.\n";
const V2 = "# Draft\n\nFirst line.\nSecond line.\n";

const api = installFakeVaultServer();
let vault: FakeVault;

/** A note with two saved versions; the editor is open on the newest. */
async function openHistory() {
  vault = api.use(createFakeVault([{ id: NOTE, path: "Draft.md", content: V1 }]));
  vault.externalEdit(NOTE, V2);
  const user = userEvent.setup();
  renderRoute(`/vault/notes/${NOTE}`);
  await screen.findByTestId("note-editor");
  await user.click(screen.getByRole("button", { name: "Version history" }));
  const sheet = await screen.findByRole("dialog");
  const versions = await within(sheet).findByRole("list", { name: "Versions, newest first" });
  return { user, sheet, versions };
}

async function versionAction(
  user: ReturnType<typeof userEvent.setup>,
  version: number,
  action: string,
) {
  await user.click(screen.getByRole("button", { name: `Actions for version ${String(version)}` }));
  await user.click(await screen.findByRole("menuitem", { name: action }));
}

describe("Revision history", () => {
  beforeEach(() => {
    // Phone layout: in jsdom the desktop panel separators would claim pointer events.
    mockMatchMedia({});
  });

  it("lists the versions newest first and marks the current one", async () => {
    const { versions } = await openHistory();
    const items = within(versions).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("v2");
    expect(items[0]).toHaveTextContent("Current");
    expect(items[1]).toHaveTextContent("v1");
    expect(items[1]).toHaveTextContent("You");
  });

  it("shows an old version and its changes against the current file", async () => {
    const { user } = await openHistory();
    await versionAction(user, 1, "View");
    const dialog = await screen.findByRole("dialog", { name: "Version 1" });
    // The Markdown source first, the rendered note on request.
    expect(await within(dialog).findByText(/First line\./)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Second line/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Show rendered" }));
    expect(
      await within(dialog).findByRole("heading", { level: 1, name: "Draft" }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("tab", { name: /Changes/ }));
    await waitFor(() => {
      expect(vault.find("GET", `/api/v1/notes/${NOTE}/revisions/diff`)).toHaveLength(1);
    });
    expect(vault.find("GET", `/api/v1/notes/${NOTE}/revisions/diff`)[0]?.query.get("from")).toBe(
      "1",
    );
    const diff = await within(dialog).findByRole("region");
    expect(diff).toHaveTextContent("Second line.");
  });

  it("restores an old version as a new one, with the current base revision", async () => {
    const { user } = await openHistory();
    const current = vault.get(NOTE)?.revision;
    await versionAction(user, 1, "Restore this version");
    const confirm = await screen.findByRole("dialog", { name: "Restore version 1?" });
    await user.click(within(confirm).getByRole("button", { name: "Restore" }));

    await waitFor(() => {
      expect(vault.find("POST", `/api/v1/notes/${NOTE}/revisions/1/restore`)).toHaveLength(1);
    });
    expect(vault.find("POST", `/api/v1/notes/${NOTE}/revisions/1/restore`)[0]?.body).toEqual({
      base_revision: current,
    });
    // Restoring writes a new version; nothing is lost.
    expect(vault.get(NOTE)?.content).toBe(V1);
    expect(vault.get(NOTE)?.version).toBe(3);
    expect(await screen.findByText("Version 1 restored as version 3")).toBeInTheDocument();
  });

  it("names a version", async () => {
    const { user, versions } = await openHistory();
    await versionAction(user, 1, "Name version");
    const dialog = await screen.findByRole("dialog", { name: "Name version 1" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Before review");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(vault.find("PATCH", `/api/v1/notes/${NOTE}/revisions/1`)[0]?.body).toEqual({
        name: "Before review",
      });
    });
    expect(await within(versions).findByText("Before review")).toBeInTheDocument();
  });
});
