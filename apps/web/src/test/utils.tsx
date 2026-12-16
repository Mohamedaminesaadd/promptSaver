import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";

import { routes } from "@/app/routes";
import type { HealthResponse, ReadinessCheck, ReadinessReport } from "@/types/api";

/** Render the real route table at `path` with a fresh, non-retrying query client. */
export function renderRoute(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, router, queryClient };
}

type Handler = (request: Request) => Response | Promise<Response>;

/** Stub global fetch, routing by URL pathname. Unrouted requests fail loudly. */
export function mockFetch(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const handler = handlers[new URL(request.url).pathname];
    if (!handler) {
      throw new Error(`Unexpected request in test: ${request.method} ${request.url}`);
    }
    return handler(request);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  const responseHeaders = new Headers(headers);
  if (!responseHeaders.has("Content-Type")) {
    responseHeaders.set("Content-Type", "application/json");
  }
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

/** Response shapes mirror the generated API types; values are test inputs, not product data. */
export function healthBody(overrides: Partial<HealthResponse> = {}): HealthResponse {
  return {
    status: "ok",
    service: "promptos-api",
    version: "0.1.0",
    environment: "test",
    ...overrides,
  };
}

export function readinessBody(
  checks: Partial<Record<ReadinessCheck["name"], Partial<ReadinessCheck>>> = {},
): ReadinessReport {
  const names: ReadinessCheck["name"][] = [
    "database",
    "extensions",
    "migrations",
    "vault",
    "configuration",
    "worker",
  ];
  const all = names.map<ReadinessCheck>((name) => ({
    name,
    status: name === "worker" ? "not_initialized" : "ok",
    required: name !== "worker",
    detail: `${name} detail`,
    duration_ms: 1.5,
    ...checks[name],
  }));
  const ready = all.every((check) => !check.required || check.status !== "fail");
  return {
    status: ready ? "ready" : "not_ready",
    version: "0.1.0",
    checked_at: "2026-12-16T10:00:00Z",
    checks: all,
  };
}
