import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useDebouncedValue } from "@/hooks/useDebouncedValue";

import type { SearchProvider, SearchResult } from "./types";

export const SEARCH_DEBOUNCE_MS = 150;
export const SEARCH_LIMIT = 20;

export type SearchStatus = "unavailable" | "idle" | "loading" | "error" | "empty" | "results";

export interface SearchState {
  status: SearchStatus;
  results: SearchResult[];
  error: unknown;
  /** The query the current results belong to. */
  settledQuery: string;
}

export const searchKeys = {
  all: ["search"] as const,
  query: (providerId: string, query: string) => ["search", providerId, query] as const,
};

/** Debounced, cancellable search through `provider` (TanStack Query owns the results). */
export function useSearch(query: string, provider: SearchProvider | null): SearchState {
  const trimmed = query.trim();
  const debounced = useDebouncedValue(trimmed, SEARCH_DEBOUNCE_MS);
  const enabled = provider !== null && debounced.length > 0;

  const result = useQuery({
    queryKey: searchKeys.query(provider?.id ?? "none", debounced),
    queryFn: ({ signal }) =>
      provider ? provider.search(debounced, { signal, limit: SEARCH_LIMIT }) : Promise.resolve([]),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const base = { results: [], error: null, settledQuery: debounced };
  if (!provider) return { ...base, status: "unavailable" };
  if (trimmed.length === 0) return { ...base, status: "idle" };
  if (trimmed !== debounced || result.isPending || result.isPlaceholderData) {
    return { ...base, status: "loading" };
  }
  if (result.isError) return { ...base, status: "error", error: result.error };
  const results = result.data;
  return { ...base, results, status: results.length > 0 ? "results" : "empty" };
}
