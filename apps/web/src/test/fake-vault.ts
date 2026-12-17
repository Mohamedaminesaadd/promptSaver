/**
 * The vault API model (`vault-model.ts`) served through MSW (Mock Service Worker) in
 * Vitest, with every request recorded for assertions.
 *
 * Values here are test inputs, not product data.
 */
import { cleanup } from "@testing-library/react";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";

import type { UserPreferencesPatch } from "@/types/api";

import { meBody, vaultInfoBody } from "./utils";
import { createVaultModel, type ModelRequest, type SeedNote } from "./vault-model";

export { summaryOf, type SeedNote } from "./vault-model";

export interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const API_PREFIX = "/api/v1";

async function readRequest(request: Request): Promise<ModelRequest> {
  const url = new URL(request.url);
  const path = url.pathname.slice(url.pathname.indexOf(API_PREFIX) + API_PREFIX.length);
  const type = request.headers.get("Content-Type") ?? "";
  const modelRequest: ModelRequest = {
    method: request.method,
    path,
    query: url.searchParams,
    body: null,
  };
  if (request.method === "GET" || request.method === "HEAD") return modelRequest;
  try {
    if (type.includes("multipart/form-data")) {
      modelRequest.body = "multipart";
      const file = (await request.formData()).get("file");
      if (file instanceof File)
        modelRequest.file = { name: file.name, type: file.type, size: file.size };
    } else if (type.includes("application/json")) {
      modelRequest.body = await request.json();
    }
  } catch {
    modelRequest.body = "unreadable";
  }
  return modelRequest;
}

export function createFakeVault(
  seed: readonly SeedNote[] = [],
  options: { role?: "owner" | "editor" | "viewer"; preferences?: UserPreferencesPatch } = {},
) {
  const model = createVaultModel(seed, {
    me: meBody({ role: options.role }),
    vaultInfo: vaultInfoBody(),
    preferences: options.preferences,
  });
  const requests: RecordedRequest[] = [];

  const handlers = [
    http.all(`*${API_PREFIX}/*`, async ({ request }) => {
      const modelRequest = await readRequest(request);
      requests.push({
        method: modelRequest.method,
        path: `${API_PREFIX}${modelRequest.path}`,
        query: modelRequest.query,
        body: modelRequest.body,
      });
      const response = model.handle(modelRequest);
      // No such endpoint in the model: unhandled, which fails the test.
      if (!response) return undefined;
      if (response.body === null) return new HttpResponse(null, { status: response.status });
      return HttpResponse.json(response.body as JsonBodyType, {
        status: response.status,
        headers: { "Content-Type": response.contentType },
      });
    }),
  ];

  return {
    handlers,
    notes: model.notes,
    folders: model.folders,
    attachments: model.attachments,
    requests,
    get: model.get,
    externalEdit: model.externalEdit,
    /** Requests matching a method and a path (a string or a pattern). */
    find(method: string, path: string | RegExp) {
      return requests.filter(
        (request) =>
          request.method === method &&
          (typeof path === "string" ? request.path === path : path.test(request.path)),
      );
    },
    get preferences() {
      return model.preferences;
    },
  };
}

export type FakeVault = ReturnType<typeof createFakeVault>;

/**
 * One MSW server for a test file. Every request must match a handler (nothing reaches
 * the network); between tests the page is unmounted first and in-flight requests settle
 * against the old handlers, so one test's leftovers never touch the next test's vault.
 */
export function installFakeVaultServer() {
  const server = setupServer();
  beforeAll(() => {
    server.listen({ onUnhandledFrame: "error" });
  });
  afterEach(async () => {
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 30));
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });
  return {
    use(vault: FakeVault) {
      server.use(...vault.handlers);
      return vault;
    },
  };
}
