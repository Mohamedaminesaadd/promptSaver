import { useQueryClient } from "@tanstack/react-query";
import { FilePlus2 } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { useOptionalSession } from "@/features/auth";
import { useRegisterCommands, type AppCommand } from "@/features/command-palette";
import { useHotkey } from "@/hooks/useHotkey";
import { notePath } from "@/lib/routes";
import { SHORTCUTS } from "@/lib/shortcuts";
import { ApiError } from "@/services/api";
import { cacheNote, invalidateVaultLists } from "@/services/vault/queries";
import { vaultRepository } from "@/services/vault/vaultRepository";

/** Create "Untitled" at the top of the vault and open it (Obsidian's new-note flow). */
export function useCreateNote(): (() => Promise<void>) | null {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const session = useOptionalSession();
  const role = session?.vault?.role;
  const canWrite = role !== undefined && role !== "viewer";

  const create = useCallback(async () => {
    try {
      const note = await vaultRepository.createNote({ title: "Untitled" }, { rename: true });
      cacheNote(queryClient, note);
      void invalidateVaultLists(queryClient);
      await navigate(notePath(note.id));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "The note could not be created.");
    }
  }, [navigate, queryClient]);

  return canWrite ? create : null;
}

/**
 * The new-note shortcut (⌘/Ctrl+N, with Alt+N where the browser keeps ⌘/Ctrl+N) and the
 * palette command, for as long as the shell is mounted.
 */
export function useNewNoteShortcut(): void {
  const create = useCreateNote();
  useHotkey(SHORTCUTS.newNote, () => void create?.(), { enabled: create !== null });
  useHotkey(SHORTCUTS.newNoteFallback, () => void create?.(), {
    enabled: create !== null,
    allowInEditable: true,
  });
  const commands = useMemo<AppCommand[]>(
    () =>
      create
        ? [
            {
              id: "vault.new-note",
              title: "New note",
              group: "vault",
              icon: FilePlus2,
              keywords: ["create", "add", "file", "markdown"],
              shortcut: SHORTCUTS.newNote,
              run: () => create(),
            },
          ]
        : [],
    [create],
  );
  useRegisterCommands(commands);
}
