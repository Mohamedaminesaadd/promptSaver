import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { cacheNote, invalidateVaultLists, vaultKeys } from "@/services/vault/queries";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { Note } from "@/types/api";

export function useRevisionList(noteId: string) {
  return useInfiniteQuery({
    queryKey: vaultKeys.revisions(noteId),
    queryFn: ({ pageParam }) => vaultRepository.listRevisions(noteId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
}

export function useRevisionContent(noteId: string, version: number | null) {
  return useQuery({
    queryKey: vaultKeys.revision(noteId, version ?? 0),
    queryFn: () => vaultRepository.getRevision(noteId, version ?? 0),
    enabled: version !== null,
    staleTime: Infinity, // a version never changes
  });
}

/** Compare `from` with `to`, or with the file as it is now when `to` is null. */
export function useRevisionDiff(noteId: string, from: number | null, to: number | null) {
  return useQuery({
    queryKey: vaultKeys.diff(noteId, from ?? 0, to),
    queryFn: () => vaultRepository.diffRevisions(noteId, from ?? 0, to),
    enabled: from !== null,
  });
}

function invalidateHistory(queryClient: ReturnType<typeof useQueryClient>, noteId: string) {
  return queryClient.invalidateQueries({ queryKey: vaultKeys.revisions(noteId) });
}

export function useRestoreRevision(noteId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, baseRevision }: { version: number; baseRevision: string }) =>
      vaultRepository.restoreRevision(noteId, version, baseRevision),
    onSuccess: async (note: Note) => {
      cacheNote(queryClient, note);
      await Promise.all([
        invalidateHistory(queryClient, noteId),
        invalidateVaultLists(queryClient),
      ]);
    },
  });
}

export function useNameRevision(noteId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, name }: { version: number; name: string | null }) =>
      vaultRepository.nameRevision(noteId, version, name),
    onSuccess: () => invalidateHistory(queryClient, noteId),
  });
}
