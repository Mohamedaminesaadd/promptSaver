import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";

import { formatRelativeTime } from "@/lib/format";
import { ApiError } from "@/services/api";
import {
  cacheNote,
  changesListings,
  invalidateVaultLists,
  vaultKeys,
} from "@/services/vault/queries";
import { RevisionConflictError, vaultRepository } from "@/services/vault/vaultRepository";
import type { Note } from "@/types/api";

import type { ConflictChoice } from "../components/ConflictDialog";
import type { MarkdownEditorHandle } from "../components/MarkdownEditor";
import { clearDraft, readDraft, type Draft } from "../lib/drafts";
import { conflictCopyPath, renamedPath, withoutId } from "../lib/paths";
import { useAutosave, type Autosave } from "./useAutosave";

export interface NoteSession {
  /** The note as the server last returned it (updated after every save or change). */
  note: Note;
  /** The editor's text right now. */
  content: string;
  /** Text the editor starts with (a restored draft, or the file). */
  initialContent: string;
  autosave: Autosave;
  editorRef: RefObject<MarkdownEditorHandle | null>;
  canWrite: boolean;
  onEditorChange: (content: string) => void;
  /** Merge-patch the frontmatter through the API (saving pending edits first). */
  patchMetadata: (patch: Record<string, unknown>) => Promise<boolean>;
  /** Load a server version written elsewhere in the app (restore, rename). */
  adoptServerNote: (note: Note) => void;
  /** Save pending edits; false while there is an unresolved conflict or an error. */
  ensureSaved: () => Promise<boolean>;
  /**
   * Apply the user's choice for a 409 conflict. Resolves to the new note when the local
   * text was saved as a copy, true when resolved here, false when nothing changed.
   */
  resolveConflict: (choice: ConflictChoice) => Promise<Note | boolean>;
  /** Change the title: in the frontmatter when it has `title`, else by renaming the file. */
  rename: (title: string) => Promise<boolean>;
}

/**
 * Everything about one open note: its server state, the editor's text, autosave, local
 * drafts and server-side changes (properties, restores). Mount it with `key={note.id}`.
 */
export function useNoteSession(
  initial: Note,
  canWrite: boolean,
  /** The note query's current data, which refetches on focus and after changes. */
  latest?: Note,
): NoteSession {
  const queryClient = useQueryClient();
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const [note, setNote] = useState(initial);
  const noteRef = useRef(initial);
  // A draft from an earlier visit, read once when the note opens.
  const [startup] = useState(() => planStartup(initial, canWrite));
  const [content, setContent] = useState(startup.content);

  const remember = useCallback(
    (next: Note) => {
      const before = noteRef.current;
      noteRef.current = next;
      setNote(next);
      cacheNote(queryClient, next);
      if (changesListings(before, next)) void invalidateVaultLists(queryClient);
      void queryClient.invalidateQueries({ queryKey: vaultKeys.revisions(next.id) });
    },
    [queryClient],
  );

  const autosave = useAutosave({
    noteId: initial.id,
    revision: initial.revision,
    content: initial.content,
    save: (text, baseRevision) => vaultRepository.updateNote(initial.id, text, baseRevision),
    onSaved: remember,
  });

  // Apply the startup plan once the editor and autosave exist.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (startup.kind === "restore") {
      autosave.change(startup.content);
      toast.info(`Restored unsaved changes from ${formatRelativeTime(startup.draft.updatedAt)}.`);
    } else if (startup.kind === "conflict") {
      autosave.reportConflict({ local: startup.content, server: initial, conflictId: null });
    }
  }, [autosave, initial, startup]);

  const onEditorChange = useCallback(
    (text: string) => {
      setContent(text);
      if (canWrite) autosave.change(text);
    },
    [autosave, canWrite],
  );

  const adoptServerNote = useCallback(
    (next: Note) => {
      autosave.adopt(next);
      editorRef.current?.setContent(next.content);
      setContent(next.content);
      remember(next);
    },
    [autosave, remember],
  );

  const ensureSaved = useCallback(async () => {
    if (!canWrite) return true;
    return autosave.flush();
  }, [autosave, canWrite]);

  const patchMetadata = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!(await ensureSaved())) {
        toast.error("Save or resolve your text changes first.");
        return false;
      }
      try {
        const next = await vaultRepository.patchMetadata(
          initial.id,
          patch,
          autosave.baseRevision(),
        );
        adoptServerNote(next);
        return true;
      } catch (error) {
        if (error instanceof RevisionConflictError) {
          autosave.reportConflict({
            local: editorRef.current?.getContent() ?? content,
            server: error.current,
            conflictId: error.conflictId,
          });
          return false;
        }
        toast.error(error instanceof Error ? error.message : "The property could not be saved.");
        return false;
      }
    },
    [adoptServerNote, autosave, content, ensureSaved, initial.id],
  );

  const resolveConflict = useCallback(
    async (choice: ConflictChoice): Promise<Note | boolean> => {
      const conflict = autosave.conflict;
      if (!conflict) return true;
      const server = conflict.server;
      switch (choice) {
        case "keep-mine":
          return autosave.keepMine();
        case "merge":
          autosave.mergeManually();
          if (server) remember(server);
          return true;
        case "use-server":
          if (!server) return false;
          autosave.takeServer();
          adoptServerNote(server);
          return true;
        case "save-copy": {
          const local = editorRef.current?.getContent() ?? conflict.local;
          try {
            const copy = await vaultRepository.createNote(
              {
                path: conflictCopyPath(noteRef.current.path, new Date()),
                content: withoutId(local),
              },
              { rename: true },
            );
            void invalidateVaultLists(queryClient);
            if (server) {
              autosave.takeServer();
              adoptServerNote(server);
            } else {
              // The original is gone; the copy now holds the text.
              clearDraft(initial.id);
            }
            return copy;
          } catch (error) {
            toast.error(
              error instanceof Error ? error.message : "Your version could not be saved as a copy.",
            );
            return false;
          }
        }
      }
    },
    [adoptServerNote, autosave, initial.id, queryClient, remember],
  );

  const rename = useCallback(
    async (title: string): Promise<boolean> => {
      const current = noteRef.current;
      const wanted = title.trim();
      if (!wanted || wanted === current.title) return true;
      if (Object.hasOwn(current.frontmatter, "title")) return patchMetadata({ title: wanted });
      const target = renamedPath(current.path, wanted);
      if (target === null) {
        toast.error("Use a name with letters or digits.");
        return false;
      }
      if (target === current.path) return true;
      if (!(await ensureSaved())) {
        toast.error("Save or resolve your text changes first.");
        return false;
      }
      try {
        const result = await vaultRepository.moveNote(current.id, target, autosave.baseRevision());
        adoptServerNote(result.note);
        void invalidateVaultLists(queryClient);
        const updated = result.updated_sources.length;
        if (updated > 0) {
          toast.success(
            `Renamed. Links updated in ${String(updated)} ${updated === 1 ? "note" : "notes"}.`,
          );
        }
        return true;
      } catch (error) {
        if (error instanceof RevisionConflictError) {
          autosave.reportConflict({
            local: editorRef.current?.getContent() ?? current.content,
            server: error.current,
            conflictId: error.conflictId,
          });
          return false;
        }
        const message =
          error instanceof ApiError && error.status === 409
            ? "A note with that name already exists in this folder."
            : error instanceof Error
              ? error.message
              : "The note could not be renamed.";
        toast.error(message);
        return false;
      }
    },
    [adoptServerNote, autosave, ensureSaved, patchMetadata, queryClient],
  );

  // A newer version from elsewhere (another tab, Obsidian) while nothing is unsaved:
  // show it. With unsaved text, keep it; the next save reports the conflict.
  // Versions only grow, so an older response (a refetch that started before a save)
  // is ignored instead of rolling the editor back.
  const applyLatest = useCallback(
    (next: Note) => {
      const current = noteRef.current;
      if (next.version < current.version) return;
      if (next.revision === current.revision) {
        // Same bytes, new metadata (a move or rename elsewhere in the app).
        if (next.path !== current.path || next.updated_at !== current.updated_at) {
          noteRef.current = next;
          setNote(next);
        }
        return;
      }
      if (autosave.rebase(next)) {
        editorRef.current?.setContent(next.content);
        setContent(next.content);
        noteRef.current = next;
        setNote(next);
        toast.info("This note changed elsewhere and was updated.");
      }
    },
    [autosave],
  );
  useEffect(() => {
    // The server version is an external source: the editor (CodeMirror) must follow it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (latest) applyLatest(latest);
  }, [applyLatest, latest]);

  return {
    note,
    content,
    initialContent: startup.content,
    autosave,
    editorRef,
    canWrite,
    onEditorChange,
    patchMetadata,
    adoptServerNote,
    ensureSaved,
    resolveConflict,
    rename,
  };
}

type Startup =
  | { kind: "clean"; content: string }
  | { kind: "restore"; content: string; draft: Draft }
  | { kind: "conflict"; content: string; draft: Draft };

function planStartup(note: Note, canWrite: boolean): Startup {
  const draft = canWrite ? readDraft(note.id) : null;
  if (!draft) return { kind: "clean", content: note.content };
  if (draft.content === note.content) {
    clearDraft(note.id);
    return { kind: "clean", content: note.content };
  }
  if (draft.baseRevision === note.revision) {
    return { kind: "restore", content: draft.content, draft };
  }
  return { kind: "conflict", content: draft.content, draft };
}
