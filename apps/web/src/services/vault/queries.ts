import { queryOptions, type QueryClient } from "@tanstack/react-query";

import type { Note, NoteSummary } from "@/types/api";

import { vaultRepository, type NoteListQuery } from "./vaultRepository";

/**
 * TanStack Query keys and options for vault data, shared by the vault, editor, prompts,
 * revisions and attachments features (each reads through `vaultRepository`).
 */
export const vaultKeys = {
  all: ["vault"] as const,
  info: () => [...vaultKeys.all, "info"] as const,
  tree: (path: string, depth: number) => [...vaultKeys.all, "tree", path, depth] as const,
  notes: (query: NoteListQuery) => [...vaultKeys.all, "notes", query] as const,
  note: (id: string) => [...vaultKeys.all, "note", id] as const,
  backlinks: (id: string) => [...vaultKeys.all, "backlinks", id] as const,
  related: (id: string) => [...vaultKeys.all, "related", id] as const,
  recent: (kind: "opened" | "edited") => [...vaultKeys.all, "recent", kind] as const,
  tags: () => [...vaultKeys.all, "tags"] as const,
  attachments: () => [...vaultKeys.all, "attachments"] as const,
  revisions: (id: string) => [...vaultKeys.all, "revisions", id] as const,
  revision: (id: string, version: number) => [...vaultKeys.all, "revision", id, version] as const,
  diff: (id: string, from: number, to: number | null) =>
    [...vaultKeys.all, "diff", id, from, to] as const,
};

/** The explorer reads ten folder levels at once; deeper folders load when expanded. */
export const TREE_DEPTH = 10;

export function treeQuery(path = "", depth = TREE_DEPTH) {
  return queryOptions({
    queryKey: vaultKeys.tree(path, depth),
    queryFn: () => vaultRepository.tree(path || undefined, depth),
  });
}

export function noteQuery(id: string) {
  return queryOptions({
    queryKey: vaultKeys.note(id),
    queryFn: () => vaultRepository.getNote(id),
    staleTime: 15_000,
  });
}

export function notesQuery(query: NoteListQuery) {
  return queryOptions({
    queryKey: vaultKeys.notes(query),
    queryFn: () => vaultRepository.listNotes(query),
  });
}

export function backlinksQuery(id: string) {
  return queryOptions({
    queryKey: vaultKeys.backlinks(id),
    queryFn: () => vaultRepository.backlinks(id),
  });
}

export function relatedQuery(id: string) {
  return queryOptions({
    queryKey: vaultKeys.related(id),
    queryFn: () => vaultRepository.related(id, 10),
  });
}

export function recentQuery(kind: "opened" | "edited") {
  return queryOptions({
    queryKey: vaultKeys.recent(kind),
    queryFn: () => vaultRepository.recent(kind, 15),
  });
}

export const tagTreeQuery = queryOptions({
  queryKey: vaultKeys.tags(),
  queryFn: () => vaultRepository.tags(),
});

export function revisionsQuery(id: string) {
  return queryOptions({
    queryKey: vaultKeys.revisions(id),
    queryFn: () => vaultRepository.listRevisions(id),
  });
}

/** Lists that show note titles, paths, tags or types (not the open note itself). */
export function invalidateVaultLists(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const [root, kind] = query.queryKey;
      return (
        root === "vault" &&
        (kind === "tree" ||
          kind === "notes" ||
          kind === "tags" ||
          kind === "recent" ||
          kind === "info" ||
          kind === "backlinks" ||
          kind === "related")
      );
    },
  });
}

/** True when a save changed something the lists show (title, path, tags, type...). */
export function changesListings(before: NoteSummary | undefined, after: NoteSummary): boolean {
  if (!before) return true;
  return (
    before.title !== after.title ||
    before.path !== after.path ||
    before.type !== after.type ||
    before.favorite !== after.favorite ||
    before.tags.join("\n") !== after.tags.join("\n") ||
    before.aliases.join("\n") !== after.aliases.join("\n")
  );
}

/** Put a note returned by a write into the cache (so the editor's base stays current). */
export function cacheNote(queryClient: QueryClient, note: Note): void {
  queryClient.setQueryData(vaultKeys.note(note.id), note);
}
