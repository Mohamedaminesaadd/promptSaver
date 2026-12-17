import type { BrowserContext, Request } from "@playwright/test";

import {
  createVaultModel,
  type ModelRequest,
  type SeedNote,
  type VaultModel,
} from "../../../src/test/vault-model";

/*
 * The vault API for end-to-end tests: the same in-memory model the Vitest suite uses,
 * served to every page of the browser context (so two tabs share one vault, and a
 * reload sees what was saved). Endpoints it does not know fall through to the fixture's
 * "unmocked API request" handler, which fails the test.
 */

interface CapturedSummary {
  id: string;
  path: string;
  title: string;
  type: string;
  tags: string[];
  excerpt: string | null;
}

interface CapturedTree {
  path: string;
  folders: CapturedTree[];
  notes: CapturedSummary[];
}

/** Folders and notes of the captured fresh-install tree, as model seed. */
export function seedFromTree(tree: CapturedTree): { folders: string[]; notes: SeedNote[] } {
  const folders: string[] = [];
  const notes: SeedNote[] = [];
  const walk = (node: CapturedTree) => {
    if (node.path) folders.push(node.path);
    for (const note of node.notes) {
      const tags = note.tags.length > 0 ? `tags: [${note.tags.join(", ")}]\n` : "";
      notes.push({
        id: note.id,
        path: note.path,
        content: `---\ntype: ${note.type}\n${tags}---\n# ${note.title}\n\n${note.excerpt ?? ""}\n`,
      });
    }
    node.folders.forEach(walk);
  };
  walk(tree);
  return { folders, notes };
}

/** The `file` part of a multipart body (name, type and size are all the model needs). */
function multipartFile(request: Request): ModelRequest["file"] {
  const buffer = request.postDataBuffer();
  if (!buffer) return undefined;
  const raw = buffer.toString("latin1");
  const header =
    /Content-Disposition:[^\r\n]*name="file";\s*filename="([^"]*)"\r\n(?:Content-Type:\s*([^\r\n]+)\r\n)?\r\n/i.exec(
      raw,
    );
  if (!header) return undefined;
  const start = header.index + header[0].length;
  const end = raw.indexOf("\r\n--", start);
  return {
    name: header[1] ?? "upload.bin",
    type: header[2] ?? "application/octet-stream",
    size: Math.max(0, (end < 0 ? raw.length : end) - start),
  };
}

function toModelRequest(request: Request): ModelRequest {
  const url = new URL(request.url());
  const type = request.headers()["content-type"] ?? "";
  const modelRequest: ModelRequest = {
    method: request.method(),
    path: url.pathname.replace(/^\/api\/v1/, ""),
    query: url.searchParams,
    body: null,
  };
  if (type.includes("multipart/form-data")) {
    modelRequest.body = "multipart";
    modelRequest.file = multipartFile(request);
  } else if (type.includes("application/json")) {
    modelRequest.body = request.postDataJSON() as unknown;
  }
  return modelRequest;
}

export function createE2eVault(
  me: { user: { id: string } },
  vaultInfo: unknown,
  tree: CapturedTree,
): VaultModel {
  const seed = seedFromTree(tree);
  return createVaultModel(seed.notes, { me, vaultInfo, folders: seed.folders });
}

/** The bytes of a multipart upload's `file` part. */
function uploadedBytes(request: Request): Buffer | undefined {
  const buffer = request.postDataBuffer();
  const file = multipartFile(request);
  if (!buffer || !file) return undefined;
  const raw = buffer.toString("latin1");
  const start = raw.indexOf("\r\n\r\n", raw.indexOf(`filename="${file.name}"`)) + 4;
  return buffer.subarray(start, start + file.size);
}

/** Serve the model to every page of the context. Register after the fixture's mocks. */
export async function installVaultBackend(context: BrowserContext, model: VaultModel) {
  // Uploaded files, served back as the attachment's content (the model keeps metadata).
  const files = new Map<string, { type: string; bytes: Buffer }>();
  await context.route(
    (url) => url.pathname.startsWith("/api/v1/"),
    async (route) => {
      const request = route.request();
      const content = /^\/api\/v1\/attachments\/([^/]+)\/content$/.exec(
        new URL(request.url()).pathname,
      );
      const stored = content ? files.get(decodeURIComponent(content[1] ?? "")) : undefined;
      if (stored) {
        await route.fulfill({ status: 200, contentType: stored.type, body: stored.bytes });
        return;
      }
      const modelRequest = toModelRequest(request);
      const response = model.handle(modelRequest);
      if (response && modelRequest.path === "/attachments" && response.status === 201) {
        const bytes = uploadedBytes(request);
        const id = (response.body as { id: string }).id;
        if (bytes) files.set(id, { type: modelRequest.file?.type ?? "", bytes });
      }
      if (!response) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: response.status,
        contentType: response.contentType,
        body: response.body === null ? "" : JSON.stringify(response.body),
      });
    },
  );
}
