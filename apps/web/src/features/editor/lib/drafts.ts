/**
 * Unsaved local drafts, kept in this browser until the server has them.
 *
 * The editor writes a draft while a note has unsaved changes, a failed save or a conflict,
 * and removes it once the same text is saved. If the tab closes, the session expires or a
 * save loses against a newer revision, the text is still here when the note is opened
 * again. Nothing is ever replaced silently: a draft that does not match the server's
 * revision opens the conflict dialog.
 */

export interface Draft {
  content: string;
  /** The revision the draft was edited from. */
  baseRevision: string;
  updatedAt: string;
}

const PREFIX = "promptos-draft:";
const MAX_DRAFT_CHARS = 2_000_000;

function key(noteId: string): string {
  return `${PREFIX}${noteId}`;
}

function isDraft(value: unknown): value is Draft {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.content === "string" &&
    typeof candidate.baseRevision === "string" &&
    typeof candidate.updatedAt === "string"
  );
}

export function readDraft(noteId: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key(noteId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isDraft(value) ? value : null;
  } catch {
    return null;
  }
}

/** Store a draft; returns false when the browser refused (quota, private mode). */
export function writeDraft(noteId: string, content: string, baseRevision: string): boolean {
  if (content.length > MAX_DRAFT_CHARS) return false;
  try {
    const draft: Draft = { content, baseRevision, updatedAt: new Date().toISOString() };
    window.localStorage.setItem(key(noteId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(noteId: string): void {
  try {
    window.localStorage.removeItem(key(noteId));
  } catch {
    // Storage unavailable: nothing was stored either.
  }
}
