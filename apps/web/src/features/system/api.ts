import { queryOptions, useQuery } from "@tanstack/react-query";

import { ApiError, apiClient, rethrowAsNetworkError, unwrap, type ApiClient } from "@/services/api";
import type { HealthResponse, ReadinessReport } from "@/types/api";

const REFRESH_INTERVAL_MS = 15_000;

export interface HealthSnapshot {
  health: HealthResponse;
  /** Round-trip time measured by the browser, in milliseconds. */
  latencyMs: number;
}

export async function fetchHealth(client: ApiClient = apiClient): Promise<HealthSnapshot> {
  const started = performance.now();
  const health = await unwrap(client.GET("/api/v1/health"));
  return { health, latencyMs: Math.round(performance.now() - started) };
}

/**
 * Readiness returns 503 with the same report when a required check fails; that is a
 * valid answer to display, not a request failure.
 */
export async function fetchReadiness(client: ApiClient = apiClient): Promise<ReadinessReport> {
  const result = await client.GET("/api/v1/health/ready").catch(rethrowAsNetworkError);
  if (result.data !== undefined) return result.data;
  if (result.response.status === 503 && isReadinessReport(result.error)) return result.error;
  throw ApiError.fromResponse(result.response, result.error);
}

function isReadinessReport(value: unknown): value is ReadinessReport {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.status === "string" && Array.isArray(candidate.checks);
}

export const systemKeys = {
  all: ["system"] as const,
  health: () => [...systemKeys.all, "health"] as const,
  readiness: () => [...systemKeys.all, "readiness"] as const,
};

export const healthQuery = queryOptions({
  queryKey: systemKeys.health(),
  queryFn: () => fetchHealth(),
  refetchInterval: REFRESH_INTERVAL_MS,
});

export const readinessQuery = queryOptions({
  queryKey: systemKeys.readiness(),
  queryFn: () => fetchReadiness(),
  refetchInterval: REFRESH_INTERVAL_MS,
});

export function useHealthQuery() {
  return useQuery(healthQuery);
}

export function useReadinessQuery() {
  return useQuery(readinessQuery);
}
