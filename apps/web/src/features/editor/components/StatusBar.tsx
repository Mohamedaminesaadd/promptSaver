import { AlertTriangle, Check, CircleDot, CloudOff, GitMerge, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCount, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { CursorInfo } from "../lib/extensions";
import type { SaveStatus } from "../hooks/useAutosave";

interface StatusBarProps {
  status: SaveStatus;
  manual: boolean;
  canWrite: boolean;
  words: number;
  readingMinutes: number;
  cursor: CursorInfo | null;
  updatedAt: string;
  uploading: number;
  onResolve: () => void;
  onRetry: () => void;
  className?: string;
}

const STATUS: Record<SaveStatus, { label: string; icon: typeof Check; tone: string }> = {
  saved: { label: "Saved", icon: Check, tone: "text-muted-foreground" },
  dirty: { label: "Unsaved changes", icon: CircleDot, tone: "text-muted-foreground" },
  saving: { label: "Saving…", icon: LoaderCircle, tone: "text-muted-foreground" },
  error: { label: "Not saved", icon: CloudOff, tone: "text-destructive" },
  conflict: { label: "Conflict", icon: AlertTriangle, tone: "text-warning-subtle-foreground" },
};

/** Save state, counts, cursor and last update (spec §5.2). The save state is announced. */
export function StatusBar({
  status,
  manual,
  canWrite,
  words,
  readingMinutes,
  cursor,
  updatedAt,
  uploading,
  onResolve,
  onRetry,
  className,
}: StatusBarProps) {
  const state = STATUS[status];
  const Icon = manual && status !== "saving" ? GitMerge : state.icon;
  const label = !canWrite
    ? "Read only"
    : manual && status === "dirty"
      ? "Merging by hand: save when ready"
      : state.label;

  return (
    <div
      className={cn(
        "flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 border-t bg-surface px-3 py-1.5 text-caption text-muted-foreground",
        className,
      )}
      data-testid="editor-status"
    >
      <span
        role="status"
        aria-live="polite"
        className={cn("inline-flex items-center gap-1.5 font-medium", canWrite && state.tone)}
        data-save-status={status}
      >
        <Icon
          aria-hidden="true"
          className={cn("size-3.5", status === "saving" && "animate-spin")}
        />
        {label}
      </span>
      {status === "conflict" && (
        <Button size="sm" variant="outline" className="h-7" onClick={onResolve}>
          Resolve
        </Button>
      )}
      {status === "error" && (
        <Button size="sm" variant="outline" className="h-7" onClick={onRetry}>
          Retry now
        </Button>
      )}
      {uploading > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Uploading {formatCount(uploading)} {uploading === 1 ? "file" : "files"}
        </span>
      )}
      <span className="ml-auto">
        {formatCount(words)} {words === 1 ? "word" : "words"}
      </span>
      <span>{formatCount(readingMinutes)} min read</span>
      {cursor && (
        <span className="hidden sm:inline">
          Ln {formatCount(cursor.line)}, Col {formatCount(cursor.column)}
          {cursor.selected > 0 && ` (${formatCount(cursor.selected)} selected)`}
        </span>
      )}
      <span className="hidden md:inline">Updated {formatRelativeTime(updatedAt)}</span>
    </div>
  );
}
