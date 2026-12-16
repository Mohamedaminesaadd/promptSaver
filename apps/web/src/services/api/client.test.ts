import { afterEach, describe, expect, it } from "vitest";

import { fetchHealth, fetchReadiness } from "@/features/system";
import { healthBody, jsonResponse, mockFetch, readinessBody } from "@/test/utils";

import { createApiClient, unwrap } from "./client";
import { CSRF_HEADER, csrfMiddleware, setCsrfToken } from "./csrf";
import { ApiError } from "./errors";

const problem = {
  type: "urn:promptos:problem:service_unavailable",
  title: "Service Unavailable",
  status: 503,
  code: "service_unavailable",
  detail: "The database connection is not initialized.",
  request_id: "req-123",
};

describe("API client", () => {
  afterEach(() => {
    setCsrfToken(null);
  });

  it("returns typed data and sends cookies", async () => {
    const fetchMock = mockFetch({ "/api/v1/health": () => jsonResponse(healthBody()) });

    const { health, latencyMs } = await fetchHealth(createApiClient());

    expect(health.version).toBe("0.1.0");
    expect(latencyMs).toBeGreaterThanOrEqual(0);
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.credentials).toBe("include");
    expect(request.url).toBe(`${window.location.origin}/api/v1/health`);
  });

  it("turns Problem Details into an ApiError", async () => {
    mockFetch({
      "/api/v1/health": () =>
        jsonResponse(problem, 503, { "Content-Type": "application/problem+json" }),
    });

    const error = await unwrap(createApiClient().GET("/api/v1/health")).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 503,
      code: "service_unavailable",
      message: "The database connection is not initialized.",
      requestId: "req-123",
    });
  });

  it("handles non-JSON error bodies (e.g. a proxy error page)", async () => {
    mockFetch({
      "/api/v1/health": () =>
        new Response("<html>Bad Gateway</html>", {
          status: 502,
          headers: { "Content-Type": "text/html", "X-Request-Id": "edge-1" },
        }),
    });

    const error = await unwrap(createApiClient().GET("/api/v1/health")).catch(
      (caught: unknown) => caught,
    );

    expect(error).toMatchObject({ status: 502, code: "server_error", requestId: "edge-1" });
  });

  it("reports network failures as status 0", async () => {
    mockFetch({
      "/api/v1/health": () => {
        throw new TypeError("Failed to fetch");
      },
    });

    const error = await unwrap(createApiClient().GET("/api/v1/health")).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "network_error", isNetworkError: true });
  });

  it("treats a 503 readiness report as data, not as a failure", async () => {
    const report = readinessBody({
      database: { status: "fail", detail: "Database is unreachable." },
    });
    mockFetch({ "/api/v1/health/ready": () => jsonResponse(report, 503) });

    const result = await fetchReadiness(createApiClient());

    expect(result.status).toBe("not_ready");
    expect(result.checks[0]).toMatchObject({ name: "database", status: "fail" });
  });

  it("still fails readiness on a 503 that is not a report", async () => {
    mockFetch({
      "/api/v1/health/ready": () =>
        jsonResponse(problem, 503, { "Content-Type": "application/problem+json" }),
    });

    await expect(fetchReadiness(createApiClient())).rejects.toMatchObject({
      code: "service_unavailable",
    });
  });
});

describe("CSRF middleware", () => {
  type OnRequestParams = Parameters<NonNullable<typeof csrfMiddleware.onRequest>>[0];

  async function run(method: string): Promise<Request> {
    const request = new Request("http://localhost/api/v1/example", { method });
    const result = await csrfMiddleware.onRequest?.({ request } as OnRequestParams);
    return result instanceof Request ? result : request;
  }

  afterEach(() => {
    setCsrfToken(null);
  });

  it("adds the token to unsafe methods only", async () => {
    setCsrfToken("csrf-token-1");

    expect((await run("POST")).headers.get(CSRF_HEADER)).toBe("csrf-token-1");
    expect((await run("DELETE")).headers.get(CSRF_HEADER)).toBe("csrf-token-1");
    expect((await run("GET")).headers.get(CSRF_HEADER)).toBeNull();
  });

  it("sends nothing before a token is known", async () => {
    expect((await run("POST")).headers.get(CSRF_HEADER)).toBeNull();
  });
});
