import createClient, { type Client } from "openapi-fetch";

import type { paths } from "@/types/api";

import { resolveApiBaseUrl } from "./config";
import { csrfMiddleware } from "./csrf";
import { ApiError } from "./errors";

export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  baseUrl?: string;
  /** Injectable for tests; defaults to the global fetch resolved at call time. */
  fetch?: (request: Request) => Promise<Response>;
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? resolveApiBaseUrl(),
    credentials: "include",
    headers: { Accept: "application/json" },
    fetch: options.fetch ?? ((request: Request) => globalThis.fetch(request)),
  });
  client.use(csrfMiddleware);
  return client;
}

/** Shared client for the app. Typed by the generated OpenAPI paths. */
export const apiClient: ApiClient = createApiClient();

interface ApiResult<T, E> {
  data?: T;
  error?: E;
  response: Response;
}

/** Map a rejected fetch (offline, DNS, CORS, aborted) to an ApiError. */
export function rethrowAsNetworkError(cause: unknown): never {
  throw ApiError.network(cause);
}

/**
 * Await an openapi-fetch call and return its data, or throw an ApiError
 * (network failure, Problem Details, or a non-JSON error body).
 */
export async function unwrap<T, E>(call: Promise<ApiResult<T, E>>): Promise<T> {
  const result = await call.catch(rethrowAsNetworkError);
  if (result.error !== undefined || !result.response.ok) {
    throw ApiError.fromResponse(result.response, result.error);
  }
  if (result.data === undefined) {
    throw new ApiError(
      "The API returned an empty response.",
      result.response.status,
      "empty_response",
      null,
      result.response.headers.get("X-Request-Id"),
    );
  }
  return result.data;
}

/** Await a call answered with 204 No Content; throws an ApiError on failure. */
export async function expectNoContent(
  call: Promise<{ error?: unknown; response: Response }>,
): Promise<void> {
  const result = await call.catch(rethrowAsNetworkError);
  if (result.error !== undefined || !result.response.ok) {
    throw ApiError.fromResponse(result.response, result.error);
  }
}
