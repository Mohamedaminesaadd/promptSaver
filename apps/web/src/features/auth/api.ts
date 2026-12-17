import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";

import {
  ApiError,
  apiClient,
  expectNoContent,
  setCsrfToken,
  unwrap,
  type ApiClient,
} from "@/services/api";
import { useSessionStore } from "@/stores/session-store";
import type {
  AuthStatus,
  LoginRequest,
  LoginResponse,
  MeResponse,
  SetupRequest,
} from "@/types/api";

export const authKeys = {
  all: ["auth"] as const,
  status: () => [...authKeys.all, "status"] as const,
  session: () => [...authKeys.all, "session"] as const,
};

/** Codes that mean "this browser is not signed in (any more)". */
const SIGNED_OUT_CODES = new Set(["session_expired", "not_authenticated"]);

export function isSignedOutError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && SIGNED_OUT_CODES.has(error.code);
}

/**
 * Global reaction to a signed-out answer from any request: forget the CSRF token and let
 * the auth guard show the sign-in page (with an "expired" notice). Cached data of the
 * account is dropped at the next sign-in.
 */
export function handleSignedOutError(error: unknown, queryClient?: QueryClient): boolean {
  if (!isSignedOutError(error)) return false;
  setCsrfToken(null);
  useSessionStore.getState().markExpired();
  queryClient?.setQueryData<AuthStatus>(authKeys.status(), (status) =>
    status ? { ...status, authenticated: false } : status,
  );
  return true;
}

export async function fetchAuthStatus(client: ApiClient = apiClient): Promise<AuthStatus> {
  return unwrap(client.GET("/api/v1/auth/status"));
}

/** The signed-in account, plus a fresh CSRF token kept in memory for unsafe requests. */
export async function fetchSession(client: ApiClient = apiClient): Promise<MeResponse> {
  const [me, csrf] = await Promise.all([
    unwrap(client.GET("/api/v1/auth/me")),
    unwrap(client.GET("/api/v1/auth/csrf")),
  ]);
  setCsrfToken(csrf.csrf_token);
  return me;
}

export async function login(
  body: LoginRequest,
  client: ApiClient = apiClient,
): Promise<LoginResponse> {
  const response = await unwrap(client.POST("/api/v1/auth/login", { body }));
  setCsrfToken(response.csrf_token);
  useSessionStore.getState().reset();
  return response;
}

export async function setupOwner(
  body: SetupRequest,
  client: ApiClient = apiClient,
): Promise<LoginResponse> {
  const response = await unwrap(client.POST("/api/v1/auth/setup", { body }));
  setCsrfToken(response.csrf_token);
  useSessionStore.getState().reset();
  return response;
}

export async function logout(client: ApiClient = apiClient): Promise<void> {
  try {
    await expectNoContent(client.POST("/api/v1/auth/logout"));
  } catch (error) {
    // Already signed out on the server: the goal is reached.
    if (!isSignedOutError(error)) throw error;
  } finally {
    setCsrfToken(null);
  }
}

/** Auth state changes only through sign-in, sign-out and expiry, which update it. */
export const authStatusQuery = queryOptions({
  queryKey: authKeys.status(),
  queryFn: () => fetchAuthStatus(),
  staleTime: Number.POSITIVE_INFINITY,
});

export const sessionQuery = queryOptions({
  queryKey: authKeys.session(),
  queryFn: () => fetchSession(),
  staleTime: Number.POSITIVE_INFINITY,
});

export function useAuthStatus() {
  return useQuery(authStatusQuery);
}
