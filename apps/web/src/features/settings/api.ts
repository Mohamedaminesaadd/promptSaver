import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, unwrap } from "@/services/api";
import type { UserPreferences, UserPreferencesPatch } from "@/types/api";

/** User preferences stored on the server (`GET/PATCH /settings`). */
export const preferencesKeys = {
  all: ["preferences"] as const,
};

type Required2<T> = { [K in keyof T]-?: Required<NonNullable<T[K]>> };

/** Preferences with every field filled in. */
export type ResolvedPreferences = Required2<UserPreferences>;

/** What the app assumes until the server answers (the server's own defaults). */
export const DEFAULT_PREFERENCES: ResolvedPreferences = {
  theme: "system",
  editor: { line_numbers: false, default_mode: "edit", wrap_lines: true },
  preview: { external_images: false },
};

export function resolvePreferences(value: UserPreferences | undefined): ResolvedPreferences {
  return {
    theme: value?.theme ?? DEFAULT_PREFERENCES.theme,
    editor: { ...DEFAULT_PREFERENCES.editor, ...stripNulls(value?.editor ?? {}) },
    preview: { ...DEFAULT_PREFERENCES.preview, ...stripNulls(value?.preview ?? {}) },
  };
}

export const preferencesQuery = queryOptions({
  queryKey: preferencesKeys.all,
  queryFn: () => unwrap(apiClient.GET("/api/v1/settings")),
  staleTime: 5 * 60_000,
});

/** Preferences, with defaults while they load (never blocks rendering). */
export function usePreferences(): { preferences: ResolvedPreferences; isLoading: boolean } {
  const query = useQuery(preferencesQuery);
  return { preferences: resolvePreferences(query.data), isLoading: query.isPending };
}

export function useUpdatePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: UserPreferencesPatch) =>
      unwrap(apiClient.PATCH("/api/v1/settings", { body: patch })),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: preferencesKeys.all });
      const previous = queryClient.getQueryData<UserPreferences>(preferencesKeys.all);
      const base = resolvePreferences(previous);
      queryClient.setQueryData<UserPreferences>(preferencesKeys.all, {
        theme: patch.theme ?? base.theme,
        editor: { ...base.editor, ...stripNulls(patch.editor ?? {}) },
        preview: { ...base.preview, ...stripNulls(patch.preview ?? {}) },
      });
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(preferencesKeys.all, context.previous);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(preferencesKeys.all, data);
    },
  });
}

function stripNulls<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], null> } {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== null && item !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], null> };
}
