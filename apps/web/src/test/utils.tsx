import { QueryClient } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";

import { AppProviders } from "@/app/AppProviders";
import { routes } from "@/app/routes";
import type { SearchProvider } from "@/features/search";
import type { HealthResponse, ReadinessCheck, ReadinessReport } from "@/types/api";

export function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } },
  });
}

interface ProviderOptions {
  queryClient?: QueryClient;
  searchProvider?: SearchProvider | null;
}

/** Render the real route table at `path`, with the app's providers. */
export function renderRoute(path: string, options: ProviderOptions = {}) {
  const queryClient = options.queryClient ?? createTestQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <AppProviders queryClient={queryClient} searchProvider={options.searchProvider ?? null}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...view, router, queryClient };
}

/** Render a component with the app's providers (no router). */
export function renderWithProviders(
  ui: ReactElement,
  {
    queryClient = createTestQueryClient(),
    searchProvider = null,
    ...options
  }: ProviderOptions & Omit<RenderOptions, "wrapper"> = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AppProviders queryClient={queryClient} searchProvider={searchProvider}>
      {children}
    </AppProviders>
  );
  return { ...render(ui, { wrapper, ...options }), queryClient };
}

/**
 * Replace matchMedia with a controllable fake. `set(query, matches)` flips a query and
 * notifies its listeners, like the OS changing theme or a window resize.
 */
export function mockMatchMedia(initial: Record<string, boolean> = {}) {
  const state = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<(event: MediaQueryListEvent) => void>>();
  const matchMedia = vi.fn((query: string): MediaQueryList => {
    const list: Omit<MediaQueryList, "addListener" | "removeListener"> = {
      get matches() {
        return state.get(query) ?? false;
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        const set = listeners.get(query) ?? new Set();
        set.add(listener as (event: MediaQueryListEvent) => void);
        listeners.set(query, set);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.get(query)?.delete(listener as (event: MediaQueryListEvent) => void);
      },
      dispatchEvent: () => false,
    };
    return list as MediaQueryList;
  });
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    set(query: string, matches: boolean) {
      state.set(query, matches);
      for (const listener of listeners.get(query) ?? []) {
        listener({ matches, media: query } as MediaQueryListEvent);
      }
    },
  };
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
