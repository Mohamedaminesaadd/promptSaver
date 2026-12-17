import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  PencilLine,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { notePath } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { treeQuery } from "@/services/vault/queries";
import type { NoteSummary, TreeNode } from "@/types/api";

import { ItemContextMenu, ItemMenuButton, type MenuEntry } from "./ItemMenu";
import { NoteIcon } from "./NoteIcon";
import { dragProps, noteEntries, useDropTarget, type TreeActions } from "./tree-model";

const ROW =
  "group flex min-h-11 items-center gap-1 rounded-md pr-1 text-body-sm text-foreground hover:bg-accent md:min-h-8";

function indent(depth: number) {
  return { paddingInlineStart: `${String(0.25 + depth * 0.875)}rem` };
}

/** The vault's folders and notes (spec §5.1), with menus and drag-and-drop moves. */
export function FileTree({ root, actions }: { root: TreeNode; actions: TreeActions }) {
  return (
    <ul className="flex flex-col" aria-label="Files">
      <FolderChildren node={root} depth={0} actions={actions} />
    </ul>
  );
}

function FolderChildren({
  node,
  depth,
  actions,
}: {
  node: TreeNode;
  depth: number;
  actions: TreeActions;
}) {
  return (
    <>
      {node.folders.map((folder) => (
        <FolderRow key={folder.path} node={folder} depth={depth} actions={actions} />
      ))}
      {node.notes.map((note) => (
        <NoteRow key={note.id} note={note} depth={depth} actions={actions} />
      ))}
    </>
  );
}

function FolderRow({
  node,
  depth,
  actions,
}: {
  node: TreeNode;
  depth: number;
  actions: TreeActions;
}) {
  const open = actions.expanded.has(node.path);
  const drop = useDropTarget(node.path, actions);
  const entries: MenuEntry[] = actions.canWrite
    ? [
        {
          label: "New note",
          icon: FilePlus2,
          onSelect: () => {
            actions.onRequest({ kind: "new-note", folder: node.path });
          },
        },
        {
          label: "New folder",
          icon: FolderPlus,
          onSelect: () => {
            actions.onRequest({ kind: "new-folder", parent: node.path });
          },
        },
        {
          label: "Rename",
          icon: PencilLine,
          separated: true,
          onSelect: () => {
            actions.onRequest({ kind: "rename-folder", path: node.path });
          },
        },
        {
          label: "Move to…",
          icon: FolderInput,
          onSelect: () => {
            actions.onRequest({ kind: "move-folder", path: node.path });
          },
        },
        {
          label: "Move to trash",
          icon: Trash2,
          destructive: true,
          separated: true,
          onSelect: () => {
            actions.onRequest({ kind: "delete-folder", path: node.path });
          },
        },
      ]
    : [];
  const Icon = open ? FolderOpen : Folder;

  return (
    <li>
      <ItemContextMenu entries={entries}>
        <div
          className={cn(ROW, drop.over && "bg-primary/10 ring-1 ring-primary")}
          style={indent(depth)}
          data-folder={node.path}
          {...drop.props}
          {...dragProps({ kind: "folder", path: node.path }, actions.canWrite)}
        >
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              actions.onToggle(node.path, !open);
            }}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left md:min-h-8"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast)",
                open && "rotate-90",
              )}
            />
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{node.name}</span>
          </button>
          <ItemMenuButton entries={entries} label={`Actions for folder ${node.name}`} />
        </div>
      </ItemContextMenu>
      {open && (
        <ul className="flex flex-col">
          {node.truncated ? (
            <LazyFolder path={node.path} depth={depth + 1} actions={actions} />
          ) : (
            <FolderChildren node={node} depth={depth + 1} actions={actions} />
          )}
          {!node.truncated && node.folders.length === 0 && node.notes.length === 0 && (
            <li className="py-1 text-caption text-muted-foreground" style={indent(depth + 2)}>
              Empty folder
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** Folders below the first ten levels load when opened. */
function LazyFolder({
  path,
  depth,
  actions,
}: {
  path: string;
  depth: number;
  actions: TreeActions;
}) {
  const query = useQuery(treeQuery(path));
  if (query.isPending) {
    return (
      <li style={indent(depth)} className="py-1 pr-2">
        <Skeleton className="h-5 w-full" />
      </li>
    );
  }
  if (query.isError) {
    return (
      <li style={indent(depth)} className="py-1 text-caption text-destructive">
        Could not load this folder.
      </li>
    );
  }
  return <FolderChildren node={query.data} depth={depth} actions={actions} />;
}

export function NoteRow({
  note,
  depth,
  actions,
  trailing,
  flat = false,
}: {
  note: NoteSummary;
  depth: number;
  actions: TreeActions;
  trailing?: ReactNode;
  /** In lists (favorites, recent) rows do not leave room for a folder chevron. */
  flat?: boolean;
}) {
  const active = actions.activeNoteId === note.id;
  const entries = noteEntries(note, actions);
  return (
    <li>
      <ItemContextMenu entries={entries}>
        <div
          className={cn(
            ROW,
            active && "bg-accent font-medium text-accent-foreground hover:bg-accent",
          )}
          style={indent(depth)}
          {...dragProps({ kind: "note", id: note.id }, actions.canWrite)}
        >
          <Link
            to={notePath(note.id)}
            aria-current={active ? "page" : undefined}
            onClick={actions.onNavigate}
            className={cn(
              "flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-sm md:min-h-8",
              !flat && "pl-5",
            )}
            draggable={false}
          >
            <NoteIcon type={note.type} />
            <span className="truncate">{note.title}</span>
          </Link>
          {trailing}
          <ItemMenuButton entries={entries} label={`Actions for ${note.title}`} />
        </div>
      </ItemContextMenu>
    </li>
  );
}
