import { Copy, Download, FolderInput, PencilLine, Trash2 } from "lucide-react";
import { useState, type DragEvent } from "react";

import { vaultRepository } from "@/services/vault/vaultRepository";
import type { NoteSummary } from "@/types/api";

import type { MenuEntry } from "./ItemMenu";

/** What the explorer asks its dialogs to do. */
export type ExplorerRequest =
  | { kind: "new-note"; folder: string }
  | { kind: "new-folder"; parent: string }
  | { kind: "rename-note"; note: NoteSummary }
  | { kind: "move-note"; note: NoteSummary }
  | { kind: "delete-note"; note: NoteSummary }
  | { kind: "rename-folder"; path: string }
  | { kind: "move-folder"; path: string }
  | { kind: "delete-folder"; path: string };

/** Drag payload type: only rows of this tree can be dropped on its folders. */
export const DRAG_TYPE = "application/x-promptos-item";

export type DragPayload = { kind: "note"; id: string } | { kind: "folder"; path: string };

export interface TreeActions {
  canWrite: boolean;
  activeNoteId: string | null;
  expanded: ReadonlySet<string>;
  onToggle: (path: string, expanded: boolean) => void;
  onRequest: (request: ExplorerRequest) => void;
  onDuplicate: (note: NoteSummary) => void;
  /** A row was dropped on a folder ("" is the vault root). */
  onDrop: (payload: DragPayload, folder: string) => void;
  /** Called after following a link (closes the drawer on phones). */
  onNavigate?: () => void;
}

function readPayload(event: DragEvent): DragPayload | null {
  try {
    const value = JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as unknown;
    if (typeof value !== "object" || value === null) return null;
    const payload = value as Record<string, unknown>;
    if (payload.kind === "note" && typeof payload.id === "string") {
      return { kind: "note", id: payload.id };
    }
    if (payload.kind === "folder" && typeof payload.path === "string") {
      return { kind: "folder", path: payload.path };
    }
    return null;
  } catch {
    return null;
  }
}

/** Props that make an element a drop target for tree rows. */
export function useDropTarget(folder: string, actions: TreeActions) {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent) =>
    actions.canWrite && event.dataTransfer.types.includes(DRAG_TYPE);
  return {
    over,
    props: {
      onDragOver: (event: DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: () => {
        setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const payload = readPayload(event);
        if (payload) actions.onDrop(payload, folder);
      },
    },
  };
}

export function dragProps(payload: DragPayload, enabled: boolean) {
  if (!enabled) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
      event.dataTransfer.effectAllowed = "move";
    },
  };
}

export function noteEntries(note: NoteSummary, actions: TreeActions): MenuEntry[] {
  const download: MenuEntry = {
    label: "Download",
    icon: Download,
    onSelect: () => {
      const link = document.createElement("a");
      link.href = vaultRepository.downloadUrl(note.id);
      link.download = "";
      link.click();
    },
  };
  if (!actions.canWrite) return [download];
  return [
    {
      label: "Rename",
      icon: PencilLine,
      onSelect: () => {
        actions.onRequest({ kind: "rename-note", note });
      },
    },
    {
      label: "Move to…",
      icon: FolderInput,
      onSelect: () => {
        actions.onRequest({ kind: "move-note", note });
      },
    },
    {
      label: "Duplicate",
      icon: Copy,
      onSelect: () => {
        actions.onDuplicate(note);
      },
    },
    download,
    {
      label: "Move to trash",
      icon: Trash2,
      destructive: true,
      separated: true,
      onSelect: () => {
        actions.onRequest({ kind: "delete-note", note });
      },
    },
  ];
}
