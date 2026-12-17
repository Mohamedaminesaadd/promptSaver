import { cn } from "@/lib/utils";
import type { NoteType } from "@/types/api";

import { NOTE_TYPES } from "../../lib/note-types";

export function NoteIcon({ type, className }: { type: NoteType; className?: string }) {
  const entry = NOTE_TYPES[type];
  const Icon = entry.icon;
  return <Icon aria-hidden="true" className={cn("size-4 shrink-0", entry.className, className)} />;
}
