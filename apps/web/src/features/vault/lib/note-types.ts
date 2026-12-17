import { FileText, FolderKanban, LayoutTemplate, Library, MessageSquareText } from "lucide-react";

import type { NoteType } from "@/types/api";

/** One icon and a quiet accent color per document type (spec §5.1). */
export const NOTE_TYPES: Record<
  NoteType,
  { icon: typeof FileText; className: string; label: string }
> = {
  note: { icon: FileText, className: "text-muted-foreground", label: "Note" },
  prompt: { icon: MessageSquareText, className: "text-ai", label: "Prompt" },
  project: { icon: FolderKanban, className: "text-info", label: "Project" },
  collection: { icon: Library, className: "text-success", label: "Collection" },
  template: { icon: LayoutTemplate, className: "text-warning", label: "Template" },
};
