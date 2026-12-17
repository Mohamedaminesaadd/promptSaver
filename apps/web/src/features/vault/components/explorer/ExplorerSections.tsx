import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Hash, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { notesQuery, recentQuery, tagTreeQuery } from "@/services/vault/queries";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { NoteSummary, TagNode } from "@/types/api";

import { NoteRow } from "./FileTree";
import type { TreeActions } from "./tree-model";

/** A collapsible explorer section; its open state is remembered per browser. */
export function Section({
  id,
  title,
  count,
  children,
  defaultCollapsed = false,
}: {
  id: string;
  title: string;
  count?: number;
  children: ReactNode;
  defaultCollapsed?: boolean;
}) {
  const toggled = useWorkspaceStore((state) => state.collapsedSections.includes(id));
  const toggle = useWorkspaceStore((state) => state.toggleSection);
  // Stored ids flip the default, so sections that start closed can be opened.
  const collapsed = defaultCollapsed ? !toggled : toggled;
  const headingId = `explorer-section-${id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <h2 id={headingId} className="m-0">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => {
            toggle(id);
          }}
          className="flex min-h-11 w-full items-center gap-1 rounded-md px-1 text-caption font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground md:min-h-8"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 transition-transform duration-(--duration-fast)",
              !collapsed && "rotate-90",
            )}
          />
          {title}
          {count !== undefined && count > 0 && (
            <span className="ml-auto font-normal tabular-nums">{formatCount(count)}</span>
          )}
        </button>
      </h2>
      {!collapsed && <div className="pb-2">{children}</div>}
    </section>
  );
}

function NoteList({
  notes,
  actions,
  empty,
  loading,
  error,
}: {
  notes: readonly NoteSummary[];
  actions: TreeActions;
  empty: string;
  loading: boolean;
  error: boolean;
}) {
  if (loading) return <Skeleton className="mx-1 h-6" />;
  if (error) return <p className="px-2 text-caption text-destructive">Could not load this list.</p>;
  if (notes.length === 0)
    return <p className="px-2 py-1 text-caption text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col">
      {notes.map((note) => (
        <NoteRow key={note.id} note={note} depth={0} actions={actions} flat />
      ))}
    </ul>
  );
}

export function FavoritesSection({ actions }: { actions: TreeActions }) {
  const query = useQuery(notesQuery({ favorite: true, sort: "title", limit: 100 }));
  const notes = query.data?.items ?? [];
  return (
    <Section id="favorites" title="Favorites" count={notes.length}>
      <NoteList
        notes={notes}
        actions={actions}
        loading={query.isPending}
        error={query.isError}
        empty="Mark a note as a favorite in its properties."
      />
    </Section>
  );
}

export function CollectionsSection({ actions }: { actions: TreeActions }) {
  const query = useQuery(notesQuery({ type: "collection", sort: "title", limit: 100 }));
  const notes = query.data?.items ?? [];
  return (
    <Section id="collections" title="Collections" count={notes.length} defaultCollapsed>
      <NoteList
        notes={notes}
        actions={actions}
        loading={query.isPending}
        error={query.isError}
        empty="Notes with type: collection appear here."
      />
    </Section>
  );
}

export function RecentSection({ actions }: { actions: TreeActions }) {
  const query = useQuery(recentQuery("opened"));
  const notes = (query.data?.items ?? []).map((item) => item.note).slice(0, 8);
  return (
    <Section id="recent" title="Recent">
      <NoteList
        notes={notes}
        actions={actions}
        loading={query.isPending}
        error={query.isError}
        empty="Notes you open appear here."
      />
    </Section>
  );
}

export function TagsSection({ actions }: { actions: TreeActions }) {
  const query = useQuery(tagTreeQuery);
  const [selected, setSelected] = useState<TagNode | null>(null);
  const tags = query.data?.items ?? [];
  return (
    <Section id="tags" title="Tags" count={tags.length} defaultCollapsed>
      {query.isPending ? (
        <Skeleton className="mx-1 h-6" />
      ) : query.isError ? (
        <p className="px-2 text-caption text-destructive">Could not load tags.</p>
      ) : tags.length === 0 ? (
        <p className="px-2 py-1 text-caption text-muted-foreground">
          Add #tags or a tags property to notes.
        </p>
      ) : selected ? (
        <TagNotes
          tag={selected}
          actions={actions}
          onClear={() => {
            setSelected(null);
          }}
        />
      ) : (
        <ul className="flex flex-col">
          {tags.map((tag) => (
            <TagRow key={tag.name} tag={tag} depth={0} onSelect={setSelected} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function TagRow({
  tag,
  depth,
  onSelect,
}: {
  tag: TagNode;
  depth: number;
  onSelect: (tag: TagNode) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          onSelect(tag);
        }}
        style={{ paddingInlineStart: `${String(0.25 + depth * 0.875)}rem` }}
        className="flex min-h-11 w-full items-center gap-1.5 rounded-md pr-2 text-left text-body-sm text-foreground hover:bg-accent md:min-h-8"
      >
        <Hash aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{tag.display}</span>
        <span className="ml-auto text-caption text-muted-foreground tabular-nums">
          {formatCount(tag.count)}
        </span>
      </button>
      {tag.children.length > 0 && (
        <ul className="flex flex-col">
          {tag.children.map((child) => (
            <TagRow key={child.name} tag={child} depth={depth + 1} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}

function TagNotes({
  tag,
  actions,
  onClear,
}: {
  tag: TagNode;
  actions: TreeActions;
  onClear: () => void;
}) {
  const query = useQuery(notesQuery({ tag: tag.name, sort: "title", limit: 100 }));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1 px-1">
        <span className="inline-flex min-w-0 items-center gap-1 rounded-sm bg-surface-muted px-1.5 py-0.5 text-caption text-foreground">
          <Hash aria-hidden="true" className="size-3" />
          <span className="truncate">{tag.name}</span>
        </span>
        <button
          type="button"
          onClick={onClear}
          aria-label="Show all tags"
          className="ml-auto inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent md:size-7"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      </div>
      <NoteList
        notes={query.data?.items ?? []}
        actions={actions}
        loading={query.isPending}
        error={query.isError}
        empty="No notes with this tag."
      />
    </div>
  );
}
