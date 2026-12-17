import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

import { apiClient, unwrap } from "@/services/api";
import { vaultKeys } from "@/services/vault/queries";
import type { PromptDetail, PromptSort, PromptStats } from "@/types/api";

export interface PromptFilters {
  q?: string;
  category?: string;
  tag?: string;
  model?: string;
  favorite?: boolean;
  sort: PromptSort;
}

export const promptKeys = {
  all: ["prompts"] as const,
  list: (filters: PromptFilters) => [...promptKeys.all, "list", filters] as const,
  facets: () => [...promptKeys.all, "facets"] as const,
  detail: (id: string) => [...promptKeys.all, "detail", id] as const,
};

const PAGE_SIZE = 100;

export function promptListQuery(filters: PromptFilters) {
  return queryOptions({
    queryKey: promptKeys.list(filters),
    queryFn: () =>
      unwrap(
        apiClient.GET("/api/v1/prompts", {
          params: {
            query: {
              q: filters.q,
              category: filters.category,
              tag: filters.tag,
              model: filters.model,
              favorite: filters.favorite === true ? true : undefined,
              sort: filters.sort,
              limit: PAGE_SIZE,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

export const promptFacetsQuery = queryOptions({
  queryKey: promptKeys.facets(),
  queryFn: () => unwrap(apiClient.GET("/api/v1/prompts/facets")),
});

export function promptDetailQuery(id: string) {
  return queryOptions({
    queryKey: promptKeys.detail(id),
    queryFn: () =>
      unwrap(apiClient.GET("/api/v1/prompts/{note_id}", { params: { path: { note_id: id } } })),
  });
}

/** Server-side render (pure substitution, no AI call); the page renders locally too. */
export function renderPromptOnServer(id: string, variables: Record<string, string | null>) {
  return unwrap(
    apiClient.POST("/api/v1/prompts/{note_id}/render", {
      params: { path: { note_id: id } },
      body: { variables },
    }),
  );
}

/** Record a copy or an export in PostgreSQL (never in the file); returns new stats. */
export function useRecordPromptUsage(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      action: "copy" | "export";
      revision?: string;
      variables?: Record<string, string | null>;
    }): Promise<PromptStats> =>
      unwrap(
        apiClient.POST("/api/v1/prompts/{note_id}/usage", {
          params: { path: { note_id: id } },
          body,
        }),
      ),
    onSuccess: (stats) => {
      queryClient.setQueryData<PromptDetail>(promptKeys.detail(id), (previous) =>
        previous ? { ...previous, stats } : previous,
      );
      void queryClient.invalidateQueries({ queryKey: [...promptKeys.all, "list"] });
    },
  });
}

/** Prompts are notes: vault changes (favorite, edits, renames) refresh prompt views. */
export function invalidatePrompts(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: promptKeys.all }),
    queryClient.invalidateQueries({ queryKey: vaultKeys.all }),
  ]);
}
