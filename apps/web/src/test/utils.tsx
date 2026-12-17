import type { QueryClient } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";

import { AppProviders } from "@/app/AppProviders";
import { createQueryClient } from "@/app/query-client";
import { routes } from "@/app/routes";
import { authKeys } from "@/features/auth";
import type { SearchProvider } from "@/features/search";
import type {
  AuthStatus,
  HealthResponse,
  MeResponse,
  ReadinessCheck,
  ReadinessReport,
  TreeNode,
  VaultInfo,
} from "@/types/api";

/** The app's query client (including its signed-out handling), without retries or polling. */
export function createTestQueryClient() {
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, refetchInterval: false } });
  return queryClient;
}

/**
 * Auth state a test starts in. `signed-in` (the default) seeds the caches the auth guard
 * reads, so a page test needs no auth requests; `none` leaves them for the test to mock.
 */
export type TestAuth = "signed-in" | "signed-out" | "setup" | "none";

interface ProviderOptions {
  queryClient?: QueryClient;
  searchProvider?: SearchProvider | null;
}

interface RouteOptions extends ProviderOptions {
  auth?: TestAuth;
  session?: MeResponse;
}

export function seedAuth(
  queryClient: QueryClient,
  auth: TestAuth,
  session: MeResponse = meBody(),
): void {
  if (auth === "none") return;
  const status: AuthStatus = {
    setup_required: auth === "setup",
    authenticated: auth === "signed-in",
  };
  queryClient.setQueryData(authKeys.status(), status);
  if (auth === "signed-in") queryClient.setQueryData(authKeys.session(), session);
}

/** Render the real route table at `path`, with the app's providers. */
export function renderRoute(path: string, options: RouteOptions = {}) {
  const queryClient = options.queryClient ?? createTestQueryClient();
  seedAuth(queryClient, options.auth ?? "signed-in", options.session);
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
    status: "ok",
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

export function meBody(
  overrides: { role?: "owner" | "editor" | "viewer"; auth?: MeResponse["auth"] } = {},
): MeResponse {
  return {
    user: {
      id: "0193e0a0-0000-7000-8000-000000000001",
      email: "owner@example.test",
      display_name: "Test Owner",
      is_admin: true,
      timezone: "UTC",
      created_at: "2026-12-16T09:00:00Z",
      last_login_at: "2026-12-16T09:30:00Z",
    },
    vault: {
      id: "0193e0a0-0000-7000-8000-000000000002",
      name: "Test Vault",
      role: overrides.role ?? "owner",
    },
    auth: overrides.auth ?? "session",
    scopes: ["vault:read", "vault:write", "ai", "automation"],
    preferences: {},
  };
}

export function vaultInfoBody(overrides: Partial<VaultInfo> = {}): VaultInfo {
  return {
    id: "0193e0a0-0000-7000-8000-000000000002",
    name: "Test Vault",
    role: "owner",
    created_at: "2026-12-16T09:00:00Z",
    counts: {
      notes: 0,
      notes_by_type: {},
      folders: 0,
      attachments: 0,
      trash: 0,
      open_conflicts: 0,
    },
    storage: { notes_bytes: 0, attachments_bytes: 0 },
    index: { last_indexed_at: null, last_change_seq: 0, reindex: "idle" },
    settings: {},
    ...overrides,
  };
}

export function treeBody(overrides: Partial<TreeNode> = {}): TreeNode {
  return { path: "", name: "", folders: [], notes: [], truncated: false, ...overrides };
}

/** A Problem Details error response, as the API sends it. */
export function problemResponse(status: number, code: string, detail: string): Response {
  return jsonResponse(
    {
      type: `urn:promptos:problem:${code}`,
      title: detail,
      status,
      code,
      detail,
      request_id: "test-request",
    },
    status,
    { "Content-Type": "application/problem+json" },
  );
}
