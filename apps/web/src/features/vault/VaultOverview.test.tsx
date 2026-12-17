import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CSRF_HEADER, setCsrfToken } from "@/services/api";
import {
  jsonResponse,
  meBody,
  mockFetch,
  problemResponse,
  renderRoute,
  treeBody,
  vaultInfoBody,
} from "@/test/utils";
import type { NoteSummary } from "@/types/api";

function note(overrides: Partial<NoteSummary>): NoteSummary {
  return {
    id: "0193e0a0-0000-7000-8000-0000000000aa",
    path: "Readme.md",
    title: "Readme",
    type: "note",
    tags: [],
    aliases: [],
    favorite: false,
    revision: "abc",
    version: 1,
    word_count: 120,
    excerpt: null,
    created_at: "2026-12-16T09:00:00Z",
    updated_at: "2026-12-16T09:00:00Z",
    ...overrides,
  };
}

const filledVault = vaultInfoBody({
  name: "Research",
  counts: {
    notes: 1284,
    notes_by_type: { note: 1200, prompt: 80, template: 4 },
    folders: 37,
    attachments: 12,
    trash: 3,
    open_conflicts: 1,
  },
  storage: { notes_bytes: 5 * 1024 * 1024, attachments_bytes: 1536 },
  index: { last_indexed_at: "2026-12-16T09:00:00Z", last_change_seq: 4242, reindex: "idle" },
});

const filledTree = treeBody({
  folders: [
    { path: "AI", name: "AI", folders: [], notes: [note({ path: "AI/x.md" })], truncated: true },
    { path: "Templates", name: "Templates", folders: [], notes: [], truncated: false },
  ],
  notes: [note({ title: "Welcome", word_count: 1 })],
});

describe("Vault overview", () => {
  it("shows the vault's real counts, storage and top level", async () => {
    mockFetch({
      "/api/v1/vault": () => jsonResponse(filledVault),
      "/api/v1/vault/tree": (request) => {
        expect(new URL(request.url).searchParams.get("depth")).toBe("1");
        return jsonResponse(filledTree);
      },
    });
    renderRoute("/vault");

    const stats = await screen.findByRole("region", { name: "Vault statistics" });
    expect(within(stats).getByText("1,284")).toBeInTheDocument();
    expect(within(stats).getByText("80 prompts · 4 templates")).toBeInTheDocument();
    expect(within(stats).getByText("37")).toBeInTheDocument();
    expect(within(stats).getByText("5 MB")).toBeInTheDocument();
    expect(within(stats).getByText("Notes 5 MB · Files 1.5 KB")).toBeInTheDocument();
    expect(screen.getByText("Research")).toBeInTheDocument();
    expect(screen.getByText("1 conflict")).toBeInTheDocument();

    const list = await screen.findByRole("list", { name: "Top-level folders and notes" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "AI1 note · subfolders",
      "TemplatesEmpty",
      "Welcome1 word",
    ]);
    expect(screen.getByText("4,242")).toBeInTheDocument();
  });

  it("shows a designed empty state for an empty vault", async () => {
    mockFetch({
      "/api/v1/vault": () => jsonResponse(vaultInfoBody()),
      "/api/v1/vault/tree": () => jsonResponse(treeBody()),
    });
    renderRoute("/vault");

    expect(
      await screen.findByRole("heading", { level: 3, name: "The vault is empty" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Not yet")).toBeInTheDocument();
  });

  it("lets the owner rebuild the index with a CSRF-protected request", async () => {
    setCsrfToken("csrf-owner");
    let reindex: "idle" | "queued" = "idle";
    const fetchMock = mockFetch({
      "/api/v1/vault": () =>
        jsonResponse(
          vaultInfoBody({ index: { last_indexed_at: null, last_change_seq: 0, reindex } }),
        ),
      "/api/v1/vault/tree": () => jsonResponse(treeBody()),
      "/api/v1/admin/reindex": () => {
        reindex = "queued";
        return jsonResponse({ job_id: "job-1", status: "queued", created: true }, 202);
      },
    });
    renderRoute("/vault");

    await userEvent.click(await screen.findByRole("button", { name: "Rebuild index" }));

    expect(await screen.findByText("Reindex started")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Reindexing…" })).toBeDisabled();
    expect(await screen.findByText("Reindex queued", { selector: "dd" })).toBeInTheDocument();
    const post = fetchMock.mock.calls
      .map(([input]) => input as Request)
      .find((request) => new URL(request.url).pathname === "/api/v1/admin/reindex");
    expect(post?.method).toBe("POST");
    expect(post?.headers.get(CSRF_HEADER)).toBe("csrf-owner");
  });

  it("hides owner actions from other roles", async () => {
    mockFetch({
      "/api/v1/vault": () => jsonResponse(vaultInfoBody({ role: "viewer" })),
      "/api/v1/vault/tree": () => jsonResponse(treeBody()),
    });
    renderRoute("/vault", { session: meBody({ role: "viewer" }) });

    expect(await screen.findByText("Viewer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rebuild index" })).not.toBeInTheDocument();
  });

  it("explains a failure to load", async () => {
    mockFetch({
      "/api/v1/vault": () => problemResponse(500, "internal_error", "Internal Server Error"),
      "/api/v1/vault/tree": () => problemResponse(500, "internal_error", "Internal Server Error"),
    });
    renderRoute("/vault");

    expect(await screen.findByText("Cannot load the vault")).toBeInTheDocument();
    expect(await screen.findByText("Cannot load the folders")).toBeInTheDocument();
  });
});
