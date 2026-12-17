import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { diffStats, type DiffLine } from "@/lib/diff";
import { cn } from "@/lib/utils";

interface DiffViewProps {
  lines: DiffLine[];
  /** Unchanged lines shown around each change; longer runs fold. */
  context?: number;
  oldLabel?: string;
  newLabel?: string;
  className?: string;
}

type Row = { type: "line"; line: DiffLine } | { type: "fold"; id: number; count: number };

function fold(lines: DiffLine[], context: number, open: Set<number>): Row[] {
  const rows: Row[] = [];
  let index = 0;
  let foldId = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line?.kind !== "equal") {
      if (line) rows.push({ type: "line", line });
      index += 1;
      continue;
    }
    let end = index;
    while (end < lines.length && lines[end]?.kind === "equal") end += 1;
    const run = lines.slice(index, end);
    const head = index === 0 ? 0 : context;
    const tail = end === lines.length ? 0 : context;
    const id = foldId;
    foldId += 1;
    if (run.length > head + tail + 2 && !open.has(id)) {
      for (const item of run.slice(0, head)) rows.push({ type: "line", line: item });
      rows.push({ type: "fold", id, count: run.length - head - tail });
      for (const item of run.slice(run.length - tail)) rows.push({ type: "line", line: item });
    } else {
      for (const item of run) rows.push({ type: "line", line: item });
    }
    index = end;
  }
  return rows;
}

const MARK = { equal: " ", insert: "+", delete: "−" } as const;
const SPOKEN = { equal: "", insert: "Added: ", delete: "Removed: " } as const;

/** A unified line diff with folded unchanged runs. */
export function DiffView({
  lines,
  context = 3,
  oldLabel = "Before",
  newLabel = "After",
  className,
}: DiffViewProps) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const rows = useMemo(() => fold(lines, context, open), [lines, context, open]);
  const stats = diffStats(lines);

  if (stats.added === 0 && stats.removed === 0) {
    return (
      <p className={cn("text-body-sm text-muted-foreground", className)}>
        The two versions are identical.
      </p>
    );
  }

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <p className="text-caption text-muted-foreground">
        <span className="text-success-subtle-foreground">+{stats.added}</span>{" "}
        <span className="text-destructive-subtle-foreground">−{stats.removed}</span> lines ·{" "}
        {oldLabel} → {newLabel}
      </p>
      <div
        className="min-h-0 overflow-auto rounded-md border bg-surface font-mono text-code"
        role="region"
        aria-label={`Changes from ${oldLabel} to ${newLabel}`}
        // Scrollable regions must be reachable from the keyboard.
        tabIndex={0}
      >
        <table className="w-full border-collapse">
          <tbody>
            {rows.map((row, index) =>
              row.type === "fold" ? (
                <tr key={`fold-${String(row.id)}`}>
                  <td colSpan={4} className="bg-surface-muted px-3 py-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-caption"
                      onClick={() => {
                        setOpen((previous) => new Set(previous).add(row.id));
                      }}
                    >
                      Show {row.count} unchanged lines
                    </Button>
                  </td>
                </tr>
              ) : (
                <tr
                  key={`${String(index)}-${row.line.kind}`}
                  className={cn(
                    row.line.kind === "insert" && "bg-success-subtle",
                    row.line.kind === "delete" && "bg-destructive-subtle",
                  )}
                >
                  <td className="w-10 px-2 text-right align-top text-muted-foreground select-none">
                    {row.line.oldNumber ?? ""}
                  </td>
                  <td className="w-10 px-2 text-right align-top text-muted-foreground select-none">
                    {row.line.newNumber ?? ""}
                  </td>
                  <td
                    aria-hidden="true"
                    className={cn(
                      "w-5 align-top select-none",
                      row.line.kind === "insert" && "text-success-subtle-foreground",
                      row.line.kind === "delete" && "text-destructive-subtle-foreground",
                    )}
                  >
                    {MARK[row.line.kind]}
                  </td>
                  <td className="pr-3 align-top break-all whitespace-pre-wrap">
                    <span className="sr-only">{SPOKEN[row.line.kind]}</span>
                    {row.line.text || " "}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
