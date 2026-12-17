import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes, formatCount, formatDateTime, formatRelativeTime } from "@/lib/format";
import { notePath, promptPath } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { backlinksQuery, relatedQuery } from "@/services/vault/queries";
import type { Note, RelatedNote } from "@/types/api";

import { NoteIcon } from "../explorer/NoteIcon";
import { PropertiesPanel } from "./PropertiesPanel";

const REASON_LABEL: Record<RelatedNote["reasons"][number], string> = {
  shared_tags: "Shared tags",
  links_to: "Linked from this note",
  linked_from: "Links here",
  co_linked: "Linked together",
  similar_title: "Similar title",
};

function InspectorSection({
  title,
  count,
  children,
  defaultOpen = true,
}: {
  title: string;
  count?: number;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="flex flex-col border-b px-4 py-3 last:border-b-0">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
          className="flex min-h-9 w-full items-center gap-1 text-label font-semibold text-foreground"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 text-muted-foreground transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
          {title}
          {count !== undefined && (
            <span className="ml-auto text-caption font-normal text-muted-foreground tabular-nums">
              {formatCount(count)}
            </span>
          )}
        </button>
      </h3>
      {open && <div className="pt-2">{children}</div>}
    </section>
  );
}

interface NoteInspectorProps {
  note: Note;
  canWrite: boolean;
  onPatch: (patch: Record<string, unknown>) => Promise<boolean>;
  onNavigate?: () => void;
}

/** The right pane (spec §5.1): properties, file details, backlinks and related notes. */
export function NoteInspector({ note, canWrite, onPatch, onNavigate }: NoteInspectorProps) {
  const bytes = useMemo(() => new TextEncoder().encode(note.content).length, [note.content]);
  return (
    <div className="flex flex-col" data-testid="note-inspector">
      {note.type === "prompt" && (
        <div className="border-b px-4 py-3">
          <Button asChild variant="outline" size="sm" className="w-full">
            <Link to={promptPath(note.id)} onClick={onNavigate}>
              Open in prompt library
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      )}
      <InspectorSection title="Properties">
        <PropertiesPanel note={note} canWrite={canWrite} onPatch={onPatch} />
      </InspectorSection>
      <InspectorSection title="Details">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-body-sm">
          <Detail label="Created">
            <time dateTime={note.created_at} title={formatDateTime(note.created_at)}>
              {formatDateTime(note.created_at)}
            </time>
          </Detail>
          <Detail label="Updated">
            <time dateTime={note.updated_at} title={formatDateTime(note.updated_at)}>
              {formatRelativeTime(note.updated_at)}
            </time>
          </Detail>
          <Detail label="Path">
            <span className="font-mono text-caption break-all">{note.path}</span>
          </Detail>
          <Detail label="Size">{formatBytes(bytes)}</Detail>
          <Detail label="Words">{formatCount(note.word_count)}</Detail>
          <Detail label="Version">{formatCount(note.version)}</Detail>
          <Detail label="Revision">
            <span className="font-mono text-caption" title={note.revision}>
              {note.revision.slice(0, 12)}
            </span>
          </Detail>
        </dl>
      </InspectorSection>
      <BacklinksSection noteId={note.id} onNavigate={onNavigate} />
      <RelatedSection noteId={note.id} onNavigate={onNavigate} />
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </>
  );
}

function BacklinksSection({ noteId, onNavigate }: { noteId: string; onNavigate?: () => void }) {
  const query = useQuery(backlinksQuery(noteId));
  return (
    <InspectorSection title="Backlinks" count={query.data?.total}>
      {query.isPending ? (
        <Skeleton className="h-10" />
      ) : query.isError ? (
        <p className="text-caption text-destructive">Backlinks could not be loaded.</p>
      ) : query.data.items.length === 0 ? (
        <p className="text-caption text-muted-foreground">No other note links here yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {query.data.items.map((backlink) => (
            <li key={backlink.note.id} className="flex flex-col gap-1">
              <Link
                to={notePath(backlink.note.id)}
                onClick={onNavigate}
                className="flex min-h-9 items-center gap-1.5 rounded-sm text-body-sm font-medium text-foreground hover:text-primary md:min-h-0"
              >
                <NoteIcon type={backlink.note.type} />
                <span className="truncate">{backlink.note.title}</span>
              </Link>
              {backlink.references.slice(0, 2).map((reference) => (
                <p
                  key={`${String(reference.line)}-${reference.kind}`}
                  className="line-clamp-2 border-l-2 pl-2 text-caption text-muted-foreground"
                >
                  {reference.context}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </InspectorSection>
  );
}

function RelatedSection({ noteId, onNavigate }: { noteId: string; onNavigate?: () => void }) {
  const query = useQuery(relatedQuery(noteId));
  return (
    <InspectorSection title="Related" count={query.data?.items.length}>
      {query.isPending ? (
        <Skeleton className="h-10" />
      ) : query.isError ? (
        <p className="text-caption text-destructive">Related notes could not be loaded.</p>
      ) : query.data.items.length === 0 ? (
        <p className="text-caption text-muted-foreground">
          Notes that share tags or links with this one appear here.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {query.data.items.map((item) => (
            <li key={item.note.id}>
              <Link
                to={notePath(item.note.id)}
                onClick={onNavigate}
                className="flex min-h-9 flex-col justify-center rounded-sm hover:text-primary md:min-h-0"
              >
                <span className="flex items-center gap-1.5 text-body-sm text-foreground">
                  <NoteIcon type={item.note.type} />
                  <span className="truncate">{item.note.title}</span>
                </span>
                <span className="pl-5.5 text-caption text-muted-foreground">
                  {item.reasons.map((reason) => REASON_LABEL[reason]).join(" · ")}
                  {item.shared_tags.length > 0 &&
                    ` (${item.shared_tags.map((tag) => `#${tag}`).join(", ")})`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </InspectorSection>
  );
}
