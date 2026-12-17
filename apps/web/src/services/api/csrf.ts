import type { Middleware } from "openapi-fetch";

/**
 * CSRF protection for cookie-authenticated requests (API_DESIGN.md §1).
 *
 * The token is kept in memory only (never in localStorage): features/auth sets it after
 * login or setup and from GET /auth/csrf when a session is restored, and clears it on
 * logout or session expiry.
 */

export const CSRF_HEADER = "X-CSRF-Token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "TRACE"]);

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export const csrfMiddleware: Middleware = {
  onRequest({ request }) {
    if (csrfToken && !SAFE_METHODS.has(request.method.toUpperCase())) {
      request.headers.set(CSRF_HEADER, csrfToken);
    }
    return request;
  },
};
