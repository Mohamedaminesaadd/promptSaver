import {
  Bookmark,
  Eye,
  GitCompareArrows,
  History,
  MoreHorizontal,
  RotateCcw,
  Tag,
} from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { DiffView } from "@/components/common/DiffView";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { MarkdownView } from "@/components/common/MarkdownView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOptionalSession } from "@/features/auth";
import { formatBytes, formatDateTime, formatRelativeTime } from "@/lib/format";
import { splitFrontmatter } from "@/lib/markdown/frontmatter";
import { RevisionConflictError } from "@/services/vault/vaultRepository";
import type { Note, RevisionInfo } from "@/types/api";

import {
  useNameRevision,
  useRestoreRevision,
  useRevisionContent,
  useRevisionDiff,
  useRevisionList,
} from "../api";
import { parseUnifiedDiff } from "../lib/unified";

const ORIGIN_LABEL: Record<RevisionInfo["origin"], string> = {
  web: "Web app",
  sync: "Sync",
  external: "External edit",
  workflow: "Workflow",
  agent: "Agent",
  import: "Import",
  restore: "Restore",
  system: "System",
};

export interface RevisionHistoryProps {
  noteId: string;
  /** The note now: restores send its revision as `base_revision`. */
  current: Pick<Note, "revision" | "version">;
  canWrite: boolean;
  /** Save pending edits first; resolve false to cancel (unsaved or conflicted work). */
  beforeChange?: () => Promise<boolean>;
  onRestored?: (note: Note) => void;
}

interface Viewing {
  version: number;
  mode: "content" | "changes";
  against: "current" | "previous";
}

/** Version history of a note: view, compare, restore and name versions (spec §5.3, §6.9). */
export function RevisionHistory({
  noteId,
  current,
  canWrite,
  beforeChange,
  onRestored,
}: RevisionHistoryProps) {
  const list = useRevisionList(noteId);
  const session = useOptionalSession();
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [naming, setNaming] = useState<RevisionInfo | "current" | null>(null);
  const [restoring, setRestoring] = useState<RevisionInfo | null>(null);
  const restore = useRestoreRevision(noteId);

  const revisions = list.data?.pages.flatMap((page) => page.items) ?? [];

  const author = (revision: RevisionInfo): string => {
    if (revision.author_id && revision.author_id === session?.user.id) return "You";
    if (revision.author_id) return "Another member";
    return ORIGIN_LABEL[revision.origin];
  };

  const confirmRestore = async () => {
    if (!restoring) return;
    if (beforeChange && !(await beforeChange())) {
      toast.error("Save or resolve your changes before restoring a version.");
      return;
    }
    restore.mutate(
      { version: restoring.version, baseRevision: current.revision },
      {
        onSuccess: (note) => {
          toast.success(
            `Version ${String(restoring.version)} restored as version ${String(note.version)}`,
          );
          setRestoring(null);
          onRestored?.(note);
        },
        onError: (error) => {
          toast.error(
            error instanceof RevisionConflictError
              ? "The note changed in the meantime. Review the latest version, then try again."
              : "The version could not be restored.",
          );
        },
      },
    );
  };

  return (
    <section aria-labelledby={`${noteId}-history`} className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${noteId}-history`} className="text-h4 text-foreground">
          Version history
        </h2>
        {canWrite && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setNaming("current");
            }}
          >
            <Bookmark aria-hidden="true" />
            Save version
          </Button>
        )}
      </div>

      {list.isPending ? (
        <div className="flex flex-col gap-2" aria-label="Loading versions">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : list.isError ? (
        <ErrorState
          title="Versions could not be loaded"
          error={list.error}
          onRetry={() => void list.refetch()}
        />
      ) : revisions.length === 0 ? (
        <EmptyState
          variant="inline"
          headingLevel={3}
          icon={History}
          title="No versions yet"
          description="Every save creates a version you can view, compare and restore."
        />
      ) : (
        <ol
          className="flex flex-col divide-y rounded-md border"
          aria-label="Versions, newest first"
        >
          {revisions.map((revision, index) => {
            const isCurrent = revision.version === current.version;
            const previous = revisions[index + 1];
            return (
              <li key={revision.version} className="flex items-start gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-code text-foreground">v{revision.version}</span>
                    {revision.name && (
                      <Badge variant="info">
                        <Tag aria-hidden="true" className="size-3" />
                        {revision.name}
                      </Badge>
                    )}
                    {isCurrent && <Badge variant="success">Current</Badge>}
                  </div>
                  <p className="text-caption text-muted-foreground">
                    <time
                      dateTime={revision.created_at}
                      title={formatDateTime(revision.created_at)}
                    >
                      {formatRelativeTime(revision.created_at)}
                    </time>{" "}
                    · {author(revision)} · {ORIGIN_LABEL[revision.origin]}
                    {revision.device_id ? ` · device ${revision.device_id.slice(0, 8)}` : ""} ·{" "}
                    {formatBytes(revision.size)}
                  </p>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Actions for version ${String(revision.version)}`}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem
                      onSelect={() => {
                        setViewing({
                          version: revision.version,
                          mode: "content",
                          against: "current",
                        });
                      }}
                    >
                      <Eye aria-hidden="true" />
                      View
                    </DropdownMenuItem>
                    {!isCurrent && (
                      <DropdownMenuItem
                        onSelect={() => {
                          setViewing({
                            version: revision.version,
                            mode: "changes",
                            against: "current",
                          });
                        }}
                      >
                        <GitCompareArrows aria-hidden="true" />
                        Compare with current
                      </DropdownMenuItem>
                    )}
                    {previous && (
                      <DropdownMenuItem
                        onSelect={() => {
                          setViewing({
                            version: revision.version,
                            mode: "changes",
                            against: "previous",
                          });
                        }}
                      >
                        <GitCompareArrows aria-hidden="true" />
                        Compare with v{previous.version}
                      </DropdownMenuItem>
                    )}
                    {canWrite && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => {
                            setNaming(revision);
                          }}
                        >
                          <Bookmark aria-hidden="true" />
                          {revision.name ? "Rename version" : "Name version"}
                        </DropdownMenuItem>
                        {!isCurrent && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setRestoring(revision);
                            }}
                          >
                            <RotateCcw aria-hidden="true" />
                            Restore this version
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ol>
      )}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "Loading…" : "Show older versions"}
        </Button>
      )}

      {viewing && (
        <RevisionDialog
          noteId={noteId}
          viewing={viewing}
          previousVersion={
            revisions[revisions.findIndex((item) => item.version === viewing.version) + 1]
              ?.version ?? null
          }
          onClose={() => {
            setViewing(null);
          }}
        />
      )}
      {naming && (
        <NameVersionDialog
          noteId={noteId}
          revision={naming === "current" ? null : naming}
          currentVersion={current.version}
          beforeChange={beforeChange}
          onClose={() => {
            setNaming(null);
          }}
        />
      )}
      <Dialog
        open={restoring !== null}
        onOpenChange={(open) => {
          if (!open) setRestoring(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore version {restoring?.version}?</DialogTitle>
            <DialogDescription>
              Its content becomes a new version. The current text stays in the history, so you can
              come back to it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                setRestoring(null);
              }}
            >
              Cancel
            </Button>
            <Button disabled={restore.isPending} onClick={() => void confirmRestore()}>
              <RotateCcw aria-hidden="true" />
              {restore.isPending ? "Restoring…" : "Restore"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function RevisionDialog({
  noteId,
  viewing,
  previousVersion,
  onClose,
}: {
  noteId: string;
  viewing: Viewing;
  previousVersion: number | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"content" | "changes">(viewing.mode);
  const [rendered, setRendered] = useState(false);
  const content = useRevisionContent(noteId, viewing.version);
  const comparePrevious = viewing.against === "previous" && previousVersion !== null;
  const diff = useRevisionDiff(
    noteId,
    comparePrevious ? previousVersion : viewing.version,
    comparePrevious ? viewing.version : null,
  );
  const oldLabel = comparePrevious ? `v${String(previousVersion)}` : `v${String(viewing.version)}`;
  const newLabel = comparePrevious ? `v${String(viewing.version)}` : "Current";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Version {viewing.version}</DialogTitle>
          <DialogDescription>
            {content.data
              ? `${content.data.path} · ${formatDateTime(content.data.created_at)}`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value === "changes" ? "changes" : "content");
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList aria-label="Version view">
            <TabsTrigger value="content">Content</TabsTrigger>
            <TabsTrigger value="changes">
              Changes ({oldLabel} → {newLabel})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="content" className="flex min-h-0 flex-1 flex-col gap-2">
            {content.isPending ? (
              <Skeleton className="h-40" />
            ) : content.isError ? (
              <ErrorState title="This version could not be loaded" error={content.error} />
            ) : (
              <>
                <div className="flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-pressed={rendered}
                    onClick={() => {
                      setRendered((value) => !value);
                    }}
                  >
                    {rendered ? "Show Markdown source" : "Show rendered"}
                  </Button>
                </div>
                {/* Scrollable regions must be reachable from the keyboard. */}
                <div className="min-h-0 flex-1 overflow-auto rounded-md border p-4" tabIndex={0}>
                  {rendered ? (
                    <MarkdownView source={splitFrontmatter(content.data.content).body} />
                  ) : (
                    <pre className="font-mono text-code break-all whitespace-pre-wrap text-foreground">
                      {content.data.content}
                    </pre>
                  )}
                </div>
              </>
            )}
          </TabsContent>
          <TabsContent value="changes" className="flex min-h-0 flex-1 flex-col">
            {diff.isPending ? (
              <Skeleton className="h-40" />
            ) : diff.isError ? (
              <ErrorState title="The comparison could not be loaded" error={diff.error} />
            ) : (
              <DiffView
                lines={parseUnifiedDiff(diff.data.unified)}
                oldLabel={oldLabel}
                newLabel={newLabel}
              />
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function NameVersionDialog({
  noteId,
  revision,
  currentVersion,
  beforeChange,
  onClose,
}: {
  noteId: string;
  /** null names the current version (after saving pending edits). */
  revision: RevisionInfo | null;
  currentVersion: number;
  beforeChange?: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(revision?.name ?? "");
  const mutation = useNameRevision(noteId);
  const inputId = useId();

  const submit = async () => {
    if (revision === null && beforeChange && !(await beforeChange())) {
      toast.error("Save or resolve your changes before naming a version.");
      return;
    }
    const version = revision?.version ?? currentVersion;
    mutation.mutate(
      { version, name: name.trim() || null },
      {
        onSuccess: () => {
          toast.success(name.trim() ? `Version ${String(version)} named` : "Name removed");
          onClose();
        },
        onError: () => toast.error("The version name could not be saved."),
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {revision ? `Name version ${String(revision.version)}` : "Save a named version"}
            </DialogTitle>
            <DialogDescription>
              Named versions are never thinned out of the history.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>Name</Label>
            <Input
              id={inputId}
              value={name}
              maxLength={200}
              autoFocus
              placeholder="e.g. Sent to the team"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={mutation.isPending || (revision === null && !name.trim())}
            >
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
