/**
 * Central API configuration.
 *
 * The SPA and the API share one origin: the Vite dev server proxies /api to FastAPI, and
 * Caddy does the same in Docker. Set VITE_API_BASE_URL only to target another origin.
 */

export const API_PREFIX = "/api/v1";

export function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return globalThis.location.origin;
}
