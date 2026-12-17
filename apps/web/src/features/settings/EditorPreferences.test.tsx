import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { createFakeVault, installFakeVaultServer, type FakeVault } from "@/test/fake-vault";
import { mockMatchMedia, renderRoute } from "@/test/utils";

const NOTE = "0193e0a0-0000-7000-8000-a00000000601";
const CONTENT = "# Pictures\n\n![chart](https://images.example.com/chart.png)\n";

const api = installFakeVaultServer();
let vault: FakeVault;

function settingsPatches() {
  return vault.find("PATCH", "/api/v1/settings").map((request) => request.body);
}

describe("Editor preferences", () => {
  beforeEach(() => {
    mockMatchMedia({});
  });

  it("saves each change to the account through PATCH /settings", async () => {
    vault = api.use(createFakeVault());
    const user = userEvent.setup();
    renderRoute("/settings");
    await user.click(await screen.findByRole("tab", { name: /Editor/ }));

    await user.click(await screen.findByRole("switch", { name: "Line numbers" }));
    await waitFor(() => {
      expect(settingsPatches()).toEqual([{ editor: { line_numbers: true } }]);
    });
    await user.click(screen.getByRole("combobox", { name: "Open notes in" }));
    await user.click(await screen.findByRole("option", { name: "Split" }));
    await user.click(screen.getByRole("switch", { name: "Load external images" }));
    await waitFor(() => {
      expect(settingsPatches()).toEqual([
        { editor: { line_numbers: true } },
        { editor: { default_mode: "split" } },
        { preview: { external_images: true } },
      ]);
    });
    expect(vault.preferences.editor).toMatchObject({ line_numbers: true, default_mode: "split" });
    expect(screen.getByRole("switch", { name: "Line numbers" })).toBeChecked();
  });

  it("blocks external images in the preview by default", async () => {
    vault = api.use(
      createFakeVault([{ id: NOTE, path: "Pictures.md", content: CONTENT }], {
        preferences: { editor: { default_mode: "preview" } },
      }),
    );
    renderRoute(`/vault/notes/${NOTE}`);
    const preview = await screen.findByTestId("markdown-view");
    await waitFor(() => {
      expect(preview.querySelector(".md-blocked-image")).toHaveTextContent(
        "External image blocked (images.example.com): chart",
      );
    });
    expect(preview.querySelector("img")).toBeNull();
  });

  it("shows external images once they are allowed, and line numbers when chosen", async () => {
    vault = api.use(
      createFakeVault([{ id: NOTE, path: "Pictures.md", content: CONTENT }], {
        preferences: {
          editor: { default_mode: "preview", line_numbers: true },
          preview: { external_images: true },
        },
      }),
    );
    renderRoute(`/vault/notes/${NOTE}`);
    const preview = await screen.findByTestId("markdown-view");
    await waitFor(() => {
      expect(preview.querySelector("img")).toHaveAttribute(
        "src",
        "https://images.example.com/chart.png",
      );
    });
    // The editor stays mounted behind the preview, with the gutter the setting asks for.
    expect(screen.getByTestId("markdown-editor").querySelector(".cm-lineNumbers")).not.toBeNull();
  });
});
