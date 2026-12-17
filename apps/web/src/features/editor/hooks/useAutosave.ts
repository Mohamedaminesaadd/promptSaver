import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { RevisionConflictError } from "@/services/vault/vaultRepository";
import type { Note } from "@/types/api";

import { clearDraft, writeDraft } from "../lib/drafts";

/** Spec §5.2: save after 1 s idle, at most every 5 s while typing. */
export const AUTOSAVE_IDLE_MS = 1_000;
export const AUTOSAVE_MAX_WAIT_MS = 5_000;
export const AUTOSAVE_RETRY_MS = 5_000;
const DRAFT_WRITE_MS = 400;

export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export interface ConflictInfo {
  /** The local text that lost (still in the editor, and in the local draft). */
  local: string;
  /** The note on the server now, when the server sent it. */
  server: Note | null;
  conflictId: string | null;
}

export interface AutosaveOptions {
  noteId: string;
  /** The revision and text the editor was opened with. */
  revision: string;
  content: string;
  save: (content: string, baseRevision: string) => Promise<Note>;
  onSaved?: (note: Note) => void;
  idleMs?: number;
  maxWaitMs?: number;
  retryMs?: number;
}

export interface Autosave {
  status: SaveStatus;
  error: Error | null;
  conflict: ConflictInfo | null;
  lastSavedAt: Date | null;
  /** True while autosave waits for an explicit save (manual conflict resolution). */
  manual: boolean;
  /** Report the editor's text after a user edit. */
  change: (content: string) => void;
  /** Save now (Ctrl/Cmd+S, blur, navigation). Resolves to true when the server has it. */
  flush: () => Promise<boolean>;
  /** Conflict: write the local text over the server version (explicit choice). */
  keepMine: () => Promise<boolean>;
  /** Conflict: take the server version; returns the text to show in the editor. */
  takeServer: () => string | null;
  /** Conflict: keep editing the local text from the server revision; save explicitly. */
  mergeManually: () => void;
  /** A newer server version arrived while nothing is unsaved: adopt it. */
  rebase: (note: Note) => boolean;
  /** After a server write made by the app (properties, restore): adopt its result. */
  adopt: (note: Note) => void;
  /** Enter the conflict state (a local draft that does not match the server). */
  reportConflict: (info: ConflictInfo) => void;
  baseRevision: () => string;
  hasUnsavedWork: () => boolean;
}

/**
 * Autosave with optimistic concurrency (spec §5.2, CLAUDE.md rule 4). Every save sends
 * the revision the text was edited from; a 409 never replaces either version: the editor
 * keeps the local text, the draft stays in this browser, and the caller shows both.
 */
export function useAutosave({
  noteId,
  revision,
  content,
  save,
  onSaved,
  idleMs = AUTOSAVE_IDLE_MS,
  maxWaitMs = AUTOSAVE_MAX_WAIT_MS,
  retryMs = AUTOSAVE_RETRY_MS,
}: AutosaveOptions): Autosave {
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState<Error | null>(null);
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [manual, setManual] = useState(false);

  const base = useRef(revision);
  const saved = useRef(content);
  const current = useRef(content);
  const statusRef = useRef<SaveStatus>("saved");
  const manualRef = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const pending = useRef(false);
  const timers = useRef<{
    idle?: ReturnType<typeof setTimeout>;
    max?: ReturnType<typeof setTimeout>;
    retry?: ReturnType<typeof setTimeout>;
    draft?: ReturnType<typeof setTimeout>;
  }>({});
  const callbacks = useRef({ save, onSaved });
  useEffect(() => {
    callbacks.current = { save, onSaved };
  });

  const updateStatus = useCallback((next: SaveStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearTimers = useCallback(() => {
    clearTimeout(timers.current.idle);
    clearTimeout(timers.current.max);
    clearTimeout(timers.current.retry);
    timers.current.idle = undefined;
    timers.current.max = undefined;
    timers.current.retry = undefined;
  }, []);

  const persistDraft = useCallback(
    (immediate = false) => {
      clearTimeout(timers.current.draft);
      const write = () => {
        if (current.current === saved.current && statusRef.current !== "conflict") {
          clearDraft(noteId);
        } else {
          writeDraft(noteId, current.current, base.current);
        }
      };
      if (immediate) write();
      else timers.current.draft = setTimeout(write, DRAFT_WRITE_MS);
    },
    [noteId],
  );

  // Retries and queued saves call the latest `saveNow` through this ref.
  const saveNowRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const saveNow = useCallback((): Promise<boolean> => {
    clearTimers();
    if (statusRef.current === "conflict") return Promise.resolve(false);
    if (inFlight.current) {
      pending.current = true;
      return inFlight.current;
    }
    if (current.current === saved.current) {
      if (statusRef.current !== "saved") updateStatus("saved");
      clearDraft(noteId);
      return Promise.resolve(true);
    }
    manualRef.current = false;
    setManual(false);
    const sent = current.current;
    const sentBase = base.current;
    updateStatus("saving");
    const run = callbacks.current
      .save(sent, sentBase)
      .then((note) => {
        base.current = note.revision;
        saved.current = sent;
        setLastSavedAt(new Date());
        setError(null);
        callbacks.current.onSaved?.(note);
        if (current.current === sent) {
          updateStatus("saved");
          clearDraft(noteId);
        } else {
          updateStatus("dirty");
          persistDraft(true);
        }
        return true;
      })
      .catch((cause: unknown) => {
        if (cause instanceof RevisionConflictError) {
          updateStatus("conflict");
          setConflict({
            local: current.current,
            server: cause.current,
            conflictId: cause.conflictId,
          });
          writeDraft(noteId, current.current, base.current);
          return false;
        }
        updateStatus("error");
        setError(cause instanceof Error ? cause : new Error("The note could not be saved."));
        persistDraft(true);
        timers.current.retry = setTimeout(() => {
          void saveNowRef.current();
        }, retryMs);
        return false;
      })
      .finally(() => {
        inFlight.current = null;
        if (pending.current && statusRef.current !== "conflict") {
          pending.current = false;
          if (current.current !== saved.current) void saveNowRef.current();
        }
      });
    inFlight.current = run;
    return run;
  }, [clearTimers, noteId, persistDraft, retryMs, updateStatus]);
  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const change = useCallback(
    (next: string) => {
      current.current = next;
      if (statusRef.current === "conflict") {
        persistDraft();
        return;
      }
      if (next === saved.current) {
        clearTimeout(timers.current.idle);
        clearTimeout(timers.current.max);
        timers.current.idle = undefined;
        timers.current.max = undefined;
        if (statusRef.current !== "saving") updateStatus("saved");
        persistDraft(true);
        return;
      }
      if (statusRef.current !== "saving") updateStatus("dirty");
      persistDraft();
      if (manualRef.current) return;
      clearTimeout(timers.current.idle);
      timers.current.idle = setTimeout(() => {
        void saveNow();
      }, idleMs);
      timers.current.max ??= setTimeout(() => {
        void saveNow();
      }, maxWaitMs);
    },
    [idleMs, maxWaitMs, persistDraft, saveNow, updateStatus],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    if (statusRef.current === "conflict") return false;
    if (current.current !== saved.current) return saveNow();
    if (inFlight.current) return inFlight.current;
    return true;
  }, [saveNow]);

  const keepMine = useCallback(async () => {
    if (!conflict?.server) return false;
    base.current = conflict.server.revision;
    saved.current = conflict.server.content;
    setConflict(null);
    updateStatus("dirty");
    return saveNow();
  }, [conflict, saveNow, updateStatus]);

  const takeServer = useCallback((): string | null => {
    if (!conflict?.server) return null;
    const server = conflict.server;
    base.current = server.revision;
    saved.current = server.content;
    current.current = server.content;
    setConflict(null);
    clearDraft(noteId);
    updateStatus("saved");
    return server.content;
  }, [conflict, noteId, updateStatus]);

  const mergeManually = useCallback(() => {
    if (!conflict?.server) return;
    base.current = conflict.server.revision;
    saved.current = conflict.server.content;
    manualRef.current = true;
    setManual(true);
    setConflict(null);
    updateStatus(current.current === saved.current ? "saved" : "dirty");
    persistDraft(true);
  }, [conflict, persistDraft, updateStatus]);

  const rebase = useCallback((note: Note): boolean => {
    if (note.revision === base.current) return false;
    if (statusRef.current !== "saved" || inFlight.current) return false;
    base.current = note.revision;
    saved.current = note.content;
    current.current = note.content;
    return true;
  }, []);

  const adopt = useCallback(
    (note: Note) => {
      base.current = note.revision;
      saved.current = note.content;
      current.current = note.content;
      clearDraft(noteId);
      updateStatus("saved");
    },
    [noteId, updateStatus],
  );

  const reportConflict = useCallback(
    (info: ConflictInfo) => {
      clearTimers();
      current.current = info.local;
      updateStatus("conflict");
      setConflict(info);
      writeDraft(noteId, info.local, base.current);
    },
    [clearTimers, noteId, updateStatus],
  );

  // Leaving the note (unmount): send what is unsaved; the draft covers a failure.
  useEffect(
    () => () => {
      clearTimeout(timers.current.draft);
      clearTimers();
      if (statusRef.current !== "conflict" && current.current !== saved.current) {
        writeDraft(noteId, current.current, base.current);
        void callbacks.current
          .save(current.current, base.current)
          .then(() => {
            clearDraft(noteId);
          })
          .catch(() => undefined);
      }
    },
    [clearTimers, noteId],
  );

  // Closing the tab with unsaved work: try to save, and ask the browser to confirm.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (current.current === saved.current && statusRef.current !== "conflict") return;
      writeDraft(noteId, current.current, base.current);
      void flush();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flush, noteId]);

  return useMemo(
    () => ({
      status,
      error,
      conflict,
      lastSavedAt,
      manual,
      change,
      flush,
      keepMine,
      takeServer,
      mergeManually,
      rebase,
      adopt,
      reportConflict,
      baseRevision: () => base.current,
      hasUnsavedWork: () => current.current !== saved.current || statusRef.current === "conflict",
    }),
    [
      status,
      error,
      conflict,
      lastSavedAt,
      manual,
      change,
      flush,
      keepMine,
      takeServer,
      mergeManually,
      rebase,
      adopt,
      reportConflict,
    ],
  );
}
