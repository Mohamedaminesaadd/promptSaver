import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronsDownUp, FilePlus2, FolderPlus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useMatch } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth";
import { cn } from "@/lib/utils";
import { treeQuery, vaultKeys } from "@/services/vault/queries";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { Note, NoteSummary, TreeNode } from "@/types/api";

import { useVaultActions } from "../../hooks/useVaultActions";
import { ancestors, baseName, isWithin, parentPath } from "../../lib/paths";
import { ConfirmDialog, MoveDialog, NameDialog } from "./ExplorerDialogs";
import {
  CollectionsSection,
  FavoritesSection,
  RecentSection,
  Section,
  TagsSection,
} from "./ExplorerSections";
import { FileTree, NoteRow } from "./FileTree";
import {
  useDropTarget,
  type DragPayload,
  type ExplorerRequest,
  type TreeActions,
} from "./tree-model";

function flattenNotes(node: TreeNode | undefined): NoteSummary[] {
  if (!node) return [];
  return [...node.notes, ...node.folders.flatMap(flattenNotes)];
}

interface ExplorerProps {
  /** Called after opening a note (closes the drawer on phones and tablets). */
  onNavigate?: () => void;
  className?: string;
}

/**
 * The left pane (spec §5.1): favorites, collections, tags, recent notes and the folder
 * tree, from the server's index. Every change goes through `useVaultActions`.
 */
export function Explorer({ onNavigate, className }: ExplorerProps) {
  const session = useSession();
  const canWrite = session.vault?.role !== "viewer";
  const queryClient = useQueryClient();
  const tree = useQuery(treeQuery());
  const vault = useVaultActions();
  const match = useMatch("/vault/notes/:noteId");
  const activeNoteId = match?.params.noteId ?? null;

  const expandedList = useWorkspaceStore((state) => state.expandedFolders);
  const setFolderExpanded = useWorkspaceStore((state) => state.setFolderExpanded);
  const expandFolders = useWorkspaceStore((state) => state.expandFolders);
  const expanded = useMemo(() => new Set(expandedList), [expandedList]);
  const [filter, setFilter] = useState("");
  const [request, setRequest] = useState<ExplorerRequest | null>(null);

  const allNotes = useMemo(() => flattenNotes(tree.data), [tree.data]);
  const byId = useMemo(() => new Map(allNotes.map((note) => [note.id, note])), [allNotes]);

  // Reveal the open note in the tree.
  const activePath = activeNoteId
    ? (byId.get(activeNoteId)?.path ??
      queryClient.getQueryData<Note>(vaultKeys.note(activeNoteId))?.path)
    : undefined;
  useEffect(() => {
    if (activePath) expandFolders(ancestors(activePath));
  }, [activePath, expandFolders]);

  const onDrop = (payload: DragPayload, folder: string) => {
    if (payload.kind === "note") {
      const note = byId.get(payload.id);
      if (note && parentPath(note.path) !== folder) void vault.moveNote(note, folder);
      return;
    }
    if (isWithin(folder, payload.path)) {
      if (folder !== payload.path) toast.error("A folder cannot go inside itself.");
      return;
    }
    if (parentPath(payload.path) !== folder) {
      void vault.moveFolder(payload.path, folder).then((ok) => {
        if (ok) setFolderExpanded(folder, true);
      });
    }
  };

  const actions: TreeActions = {
    canWrite,
    activeNoteId,
    expanded,
    onToggle: setFolderExpanded,
    onRequest: setRequest,
    onDuplicate: (note) => void vault.duplicateNote(note),
    onDrop,
    onNavigate,
  };
  const rootDrop = useDropTarget("", actions);

  const needle = filter.trim().toLowerCase();
  const matches = useMemo(
    () =>
      needle
        ? allNotes
            .filter(
              (note) =>
                note.title.toLowerCase().includes(needle) ||
                note.path.toLowerCase().includes(needle) ||
                note.aliases.some((alias) => alias.toLowerCase().includes(needle)),
            )
            .slice(0, 200)
        : [],
    [allNotes, needle],
  );

  const closeRequest = (open: boolean) => {
    if (!open) setRequest(null);
  };

  return (
    <div
      className={cn("flex h-full min-h-0 flex-col bg-sidebar", className)}
      data-testid="vault-explorer"
    >
      <div className="flex items-center gap-1 px-3 pt-3 pb-2">
        <h2 className="flex-1 text-label font-semibold text-foreground">Explorer</h2>
        {canWrite && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-11 md:size-(--control-height-sm)"
              aria-label="New note"
              title="New note"
              onClick={() => {
                setRequest({ kind: "new-note", folder: "" });
              }}
            >
              <FilePlus2 aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-11 md:size-(--control-height-sm)"
              aria-label="New folder"
              title="New folder"
              onClick={() => {
                setRequest({ kind: "new-folder", parent: "" });
              }}
            >
              <FolderPlus aria-hidden="true" />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-11 md:size-(--control-height-sm)"
          aria-label="Collapse all folders"
          title="Collapse all folders"
          onClick={() => {
            for (const path of expandedList) setFolderExpanded(path, false);
          }}
        >
          <ChevronsDownUp aria-hidden="true" />
        </Button>
      </div>

      <div className="relative px-3 pb-2">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-5.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setFilter("");
          }}
          placeholder="Filter notes"
          aria-label="Filter notes by title or path"
          className="h-11 pr-9 pl-8 md:h-(--control-height-sm)"
        />
        {filter && (
          <button
            type="button"
            aria-label="Clear filter"
            onClick={() => {
              setFilter("");
            }}
            className="absolute top-1/2 right-4 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {needle ? (
          <section aria-label="Matching notes">
            <p className="px-2 pb-1 text-caption text-muted-foreground" role="status">
              {matches.length === 0
                ? "No notes match."
                : `${String(matches.length)} ${matches.length === 1 ? "note" : "notes"}`}
            </p>
            <ul className="flex flex-col">
              {matches.map((note) => (
                <NoteRow
                  key={note.id}
                  note={note}
                  depth={0}
                  actions={actions}
                  flat
                  trailing={
                    parentPath(note.path) ? (
                      <span className="max-w-24 shrink truncate text-caption text-muted-foreground">
                        {parentPath(note.path)}
                      </span>
                    ) : undefined
                  }
                />
              ))}
            </ul>
          </section>
        ) : (
          <>
            <FavoritesSection actions={actions} />
            <RecentSection actions={actions} />
            <CollectionsSection actions={actions} />
            <TagsSection actions={actions} />
            <Section id="files" title="Files" count={allNotes.length}>
              {tree.isPending ? (
                <div className="flex flex-col gap-1.5 px-1">
                  <Skeleton className="h-6" />
                  <Skeleton className="h-6 w-4/5" />
                  <Skeleton className="h-6 w-3/5" />
                </div>
              ) : tree.isError ? (
                <div className="flex flex-col items-start gap-2 px-2">
                  <p className="text-caption text-destructive">The files could not be loaded.</p>
                  <Button size="sm" variant="outline" onClick={() => void tree.refetch()}>
                    Try again
                  </Button>
                </div>
              ) : tree.data.folders.length === 0 && tree.data.notes.length === 0 ? (
                <p className="px-2 py-1 text-caption text-muted-foreground">
                  The vault is empty. Create a note to start.
                </p>
              ) : (
                <div
                  {...rootDrop.props}
                  className={cn(
                    "rounded-md pb-6",
                    rootDrop.over && "bg-primary/5 ring-1 ring-primary/40",
                  )}
                >
                  <FileTree root={tree.data} actions={actions} />
                </div>
              )}
            </Section>
          </>
        )}
      </div>

      <ExplorerRequestDialogs request={request} onOpenChange={closeRequest} />
    </div>
  );
}

function ExplorerRequestDialogs({
  request,
  onOpenChange,
}: {
  request: ExplorerRequest | null;
  onOpenChange: (open: boolean) => void;
}) {
  const vault = useVaultActions();
  const setFolderExpanded = useWorkspaceStore((state) => state.setFolderExpanded);
  const kind = request?.kind;

  return (
    <>
      <NameDialog
        open={kind === "new-note"}
        onOpenChange={onOpenChange}
        title="New note"
        description={
          request?.kind === "new-note" && request.folder
            ? `In ${request.folder}`
            : "At the top of the vault"
        }
        label="Title"
        initialValue="Untitled"
        submitLabel="Create"
        onSubmit={async (title) => {
          if (request?.kind !== "new-note") return false;
          if (request.folder) setFolderExpanded(request.folder, true);
          return (await vault.createNote(request.folder, title)) !== null;
        }}
      />
      <NameDialog
        open={kind === "new-folder"}
        onOpenChange={onOpenChange}
        title="New folder"
        description={
          request?.kind === "new-folder" && request.parent
            ? `In ${request.parent}`
            : "At the top of the vault"
        }
        label="Folder name"
        submitLabel="Create"
        onSubmit={async (name) => {
          if (request?.kind !== "new-folder") return false;
          if (request.parent) setFolderExpanded(request.parent, true);
          return vault.createFolder(request.parent, name);
        }}
      />
      <NameDialog
        open={kind === "rename-note" || kind === "rename-folder"}
        onOpenChange={onOpenChange}
        title={kind === "rename-folder" ? "Rename folder" : "Rename note"}
        description="Links to it are updated automatically."
        label="Name"
        initialValue={
          request?.kind === "rename-note"
            ? baseName(request.note.path).replace(/\.md$/i, "")
            : request?.kind === "rename-folder"
              ? baseName(request.path)
              : ""
        }
        submitLabel="Rename"
        onSubmit={async (name) => {
          if (request?.kind === "rename-note") return vault.renameNote(request.note, name);
          if (request?.kind === "rename-folder") return vault.renameFolder(request.path, name);
          return false;
        }}
      />
      <MoveDialog
        open={kind === "move-note" || kind === "move-folder"}
        onOpenChange={onOpenChange}
        name={
          request?.kind === "move-note"
            ? request.note.title
            : request?.kind === "move-folder"
              ? baseName(request.path)
              : ""
        }
        movingFolder={request?.kind === "move-folder" ? request.path : undefined}
        currentFolder={
          request?.kind === "move-note"
            ? parentPath(request.note.path)
            : request?.kind === "move-folder"
              ? parentPath(request.path)
              : ""
        }
        onMove={async (folder) => {
          if (folder) setFolderExpanded(folder, true);
          if (request?.kind === "move-note") return vault.moveNote(request.note, folder);
          if (request?.kind === "move-folder") return vault.moveFolder(request.path, folder);
          return false;
        }}
      />
      <ConfirmDialog
        open={kind === "delete-note" || kind === "delete-folder"}
        onOpenChange={onOpenChange}
        title={kind === "delete-folder" ? "Move folder to trash?" : "Move note to trash?"}
        description={
          request?.kind === "delete-note"
            ? `“${request.note.title}” goes to the vault's .trash folder. You can restore it from there.`
            : request?.kind === "delete-folder"
              ? `“${baseName(request.path)}” and everything in it go to the vault's .trash folder.`
              : ""
        }
        confirmLabel="Move to trash"
        onConfirm={async () => {
          if (request?.kind === "delete-note") return vault.deleteNote(request.note);
          if (request?.kind === "delete-folder") return vault.deleteFolder(request.path);
          return false;
        }}
      />
    </>
  );
}
