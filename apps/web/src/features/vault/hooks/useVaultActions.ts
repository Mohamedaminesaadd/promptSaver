import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { notePath } from "@/lib/routes";
import { ApiError } from "@/services/api";
import { cacheNote, invalidateVaultLists, vaultKeys } from "@/services/vault/queries";
import { RevisionConflictError, vaultRepository } from "@/services/vault/vaultRepository";
import type { Note, NoteSummary } from "@/types/api";

import { baseName, joinPath, parentPath } from "../lib/paths";

export interface VaultActions {
  createNote: (folder: string, title?: string) => Promise<Note | null>;
  createFolder: (parent: string, name: string) => Promise<boolean>;
  renameNote: (note: NoteSummary, name: string) => Promise<boolean>;
  moveNote: (note: NoteSummary, folder: string) => Promise<boolean>;
  duplicateNote: (note: NoteSummary) => Promise<Note | null>;
  deleteNote: (note: NoteSummary) => Promise<boolean>;
  renameFolder: (path: string, name: string) => Promise<boolean>;
  moveFolder: (path: string, folder: string) => Promise<boolean>;
  deleteFolder: (path: string) => Promise<boolean>;
}

function message(error: unknown, fallback: string): string {
  if (error instanceof RevisionConflictError) {
    return "The note changed in the meantime. Try again.";
  }
  if (error instanceof ApiError) return error.message;
  return fallback;
}

/**
 * Explorer operations, all through `vaultRepository` (and so through the server's single
 * write path). Every move sends the newest revision the app knows (the open editor keeps
 * the cache current) and refreshes the listings afterwards.
 */
export function useVaultActions(): VaultActions {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  return useMemo(() => {
    const refresh = () => invalidateVaultLists(queryClient);
    const latestRevision = (note: NoteSummary) =>
      queryClient.getQueryData<Note>(vaultKeys.note(note.id))?.revision ?? note.revision;
    const isOpen = (id: string) => location.pathname === notePath(id);

    const run = async <T>(task: () => Promise<T>, fallback: string): Promise<T | null> => {
      try {
        return await task();
      } catch (error) {
        toast.error(message(error, fallback));
        return null;
      } finally {
        void refresh();
      }
    };

    const moveNoteTo = (note: NoteSummary, newPath: string) =>
      run(async () => {
        if (newPath === note.path) return true;
        const result = await vaultRepository.moveNote(note.id, newPath, latestRevision(note));
        cacheNote(queryClient, result.note);
        const updated = result.updated_sources.length;
        if (updated > 0) {
          toast.success(`Links updated in ${String(updated)} ${updated === 1 ? "note" : "notes"}.`);
        }
        return true;
      }, "The note could not be moved.").then((ok) => ok === true);

    const moveFolderTo = (path: string, newPath: string) =>
      run(async () => {
        if (newPath === path) return true;
        await vaultRepository.moveFolder(path, newPath);
        // Open notes inside it have new paths.
        await queryClient.invalidateQueries({ queryKey: [...vaultKeys.all, "note"] });
        return true;
      }, "The folder could not be moved.").then((ok) => ok === true);

    return {
      createNote: (folder, title) =>
        run(async () => {
          const note = await vaultRepository.createNote(
            { folder: folder || null, title: (title ?? "").trim() || "Untitled" },
            { rename: true },
          );
          cacheNote(queryClient, note);
          void navigate(notePath(note.id));
          return note;
        }, "The note could not be created."),

      createFolder: (parent, name) =>
        run(async () => {
          await vaultRepository.createFolder(joinPath(parent, name.trim()));
          return true;
        }, "The folder could not be created.").then((ok) => ok === true),

      renameNote: (note, name) => {
        const extension = /\.md$/i.exec(note.path)?.[0] ?? ".md";
        return moveNoteTo(note, joinPath(parentPath(note.path), `${name.trim()}${extension}`));
      },

      moveNote: (note, folder) => moveNoteTo(note, joinPath(folder, baseName(note.path))),

      duplicateNote: (note) =>
        run(async () => {
          const copy = await vaultRepository.duplicateNote(note.id);
          cacheNote(queryClient, copy);
          void navigate(notePath(copy.id));
          return copy;
        }, "The note could not be duplicated."),

      deleteNote: (note) =>
        run(async () => {
          await vaultRepository.deleteNote(note.id, latestRevision(note));
          queryClient.removeQueries({ queryKey: vaultKeys.note(note.id) });
          if (isOpen(note.id)) void navigate("/vault", { replace: true });
          toast.success(`“${note.title}” moved to the trash.`);
          return true;
        }, "The note could not be deleted.").then((ok) => ok === true),

      renameFolder: (path, name) => moveFolderTo(path, joinPath(parentPath(path), name.trim())),

      moveFolder: (path, folder) => moveFolderTo(path, joinPath(folder, baseName(path))),

      deleteFolder: (path) =>
        run(async () => {
          await vaultRepository.deleteFolder(path, true);
          toast.success(`“${baseName(path)}” moved to the trash.`);
          if (location.pathname.startsWith("/vault/notes/")) {
            await queryClient.invalidateQueries({ queryKey: [...vaultKeys.all, "note"] });
          }
          return true;
        }, "The folder could not be deleted.").then((ok) => ok === true),
    };
  }, [location.pathname, navigate, queryClient]);
}
