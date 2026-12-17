import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  DatabaseZap,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Paperclip,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { DESTINATIONS } from "@/app/navigation";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { StatCard } from "@/components/common/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth";
import { formatBytes, formatCount, formatDateTime, formatRelativeTime } from "@/lib/format";
import { ApiError } from "@/services/api";
import type { TreeNode, VaultInfo } from "@/types/api";

import { startReindex, vaultInfoQuery, vaultKeys, vaultTreeQuery } from "../api";

const ROLE_LABEL = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;
const TYPE_LABEL: Record<string, [string, string]> = {
  note: ["note", "notes"],
  prompt: ["prompt", "prompts"],
  project: ["project", "projects"],
  collection: ["collection", "collections"],
  template: ["template", "templates"],
};

function plural(count: number, one: string, many: string): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** "3 prompts · 2 templates": the notes that are not plain notes, largest first. */
function typeBreakdown(byType: Record<string, number>): string | undefined {
  const parts = Object.entries(byType)
    .filter(([type, count]) => type !== "note" && count > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([type, count]) => {
      const [one, many] = TYPE_LABEL[type] ?? [type, type];
      return plural(count, one, many);
    });
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Status of the vault: real counts, storage, index state and its top-level contents. */
export function VaultOverview() {
  const session = useSession();
  const queryClient = useQueryClient();
  const info = useQuery(vaultInfoQuery);
  const tree = useQuery(vaultTreeQuery());
  const isOwner = session.vault?.role === "owner";

  const reindex = useMutation({
    mutationFn: () => startReindex(),
    onSuccess: (job) => {
      toast.success(job.created ? "Reindex started" : "A reindex is already queued", {
        description: "The worker rebuilds the index from the Markdown files on disk.",
      });
      void queryClient.invalidateQueries({ queryKey: vaultKeys.all });
    },
    onError: (error) => {
      toast.error("Could not start the reindex", {
        description: error instanceof ApiError ? error.message : "Please try again.",
      });
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: vaultKeys.all });
  };
  const reindexState = info.data?.index.reindex ?? "idle";
  const busy = reindexState !== "idle" || reindex.isPending;

  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={DESTINATIONS.vault.label}
        description="Markdown notes, folders and attachments, stored as plain files on the server."
        icon={DESTINATIONS.vault.icon}
        meta={
          info.data && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-label text-foreground">{info.data.name}</span>
              <Badge variant="outline">{ROLE_LABEL[info.data.role]}</Badge>
              <IndexBadge info={info.data} />
            </div>
          )
        }
        actions={
          <>
            <Button variant="outline" onClick={refresh} disabled={info.isFetching}>
              <RefreshCw aria-hidden="true" />
              Refresh
            </Button>
            {isOwner && (
              <Button
                onClick={() => {
                  reindex.mutate();
                }}
                disabled={busy || !info.data}
              >
                <DatabaseZap aria-hidden="true" />
                {busy ? "Reindexing…" : "Rebuild index"}
              </Button>
            )}
          </>
        }
      />

      {info.isError ? (
        <ErrorState
          title="Cannot load the vault"
          error={info.error}
          onRetry={() => void info.refetch()}
        />
      ) : (
        <VaultStats info={info.data} />
      )}

      <div className="grid gap-(--space-section) @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <TopLevelPanel
          tree={tree.data}
          error={tree.isError ? tree.error : null}
          onRetry={() => void tree.refetch()}
        />
        <IndexPanel info={info.data} />
      </div>
    </div>
  );
}

function IndexBadge({ info }: { info: VaultInfo }) {
  if (info.index.reindex === "running") return <Badge variant="info">Reindexing</Badge>;
  if (info.index.reindex === "queued") return <Badge variant="info">Reindex queued</Badge>;
  if (info.counts.open_conflicts > 0) {
    return (
      <Badge variant="warning">{plural(info.counts.open_conflicts, "conflict", "conflicts")}</Badge>
    );
  }
  const indexed = info.index.last_indexed_at;
  return indexed ? <Badge variant="outline">Indexed {formatRelativeTime(indexed)}</Badge> : null;
}

function VaultStats({ info }: { info: VaultInfo | undefined }) {
  if (!info) {
    return (
      <div
        className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @5xl:grid-cols-6"
        aria-busy="true"
        aria-label="Loading vault statistics"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-26 rounded-lg" />
        ))}
      </div>
    );
  }
  const { counts, storage } = info;
  const total = storage.notes_bytes + storage.attachments_bytes;
  return (
    <section
      aria-label="Vault statistics"
      className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @5xl:grid-cols-6"
    >
      <StatCard
        label="Notes"
        value={formatCount(counts.notes)}
        icon={FileText}
        description={typeBreakdown(counts.notes_by_type)}
      />
      <StatCard label="Folders" value={formatCount(counts.folders)} icon={Folder} />
      <StatCard label="Attachments" value={formatCount(counts.attachments)} icon={Paperclip} />
      <StatCard
        label="In trash"
        value={formatCount(counts.trash)}
        icon={Trash2}
        description={
          counts.trash > 0 ? "Purged automatically after the retention period" : undefined
        }
      />
      <StatCard
        label="Storage"
        value={formatBytes(total)}
        icon={HardDrive}
        description={`Notes ${formatBytes(storage.notes_bytes)} · Files ${formatBytes(storage.attachments_bytes)}`}
      />
      <StatCard
        label="Conflicts"
        value={formatCount(counts.open_conflicts)}
        icon={AlertTriangle}
        description={
          counts.open_conflicts > 0
            ? "Both versions are kept; resolve them in the editor"
            : undefined
        }
      />
    </section>
  );
}

function TopLevelPanel({
  tree,
  error,
  onRetry,
}: {
  tree: TreeNode | undefined;
  error: unknown;
  onRetry: () => void;
}) {
  const description = "Folders and notes at the root of the vault.";
  if (error) {
    return (
      <Panel title="Top level" description={description}>
        <ErrorState title="Cannot load the folders" error={error} onRetry={onRetry} />
      </Panel>
    );
  }
  if (!tree) {
    return (
      <Panel title="Top level" description={description}>
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading folders">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-9" />
          ))}
        </div>
      </Panel>
    );
  }
  if (tree.folders.length === 0 && tree.notes.length === 0) {
    return (
      <Panel title="Top level" description={description}>
        <EmptyState
          variant="inline"
          headingLevel={3}
          icon={FolderOpen}
          title="The vault is empty"
          description="Add Markdown files to the vault directory, for example with Obsidian: PromptOS indexes them within seconds. The explorer and editor arrive in Phase 4."
        />
      </Panel>
    );
  }
  return (
    <Panel
      title="Top level"
      description={description}
      flush
      footer="Browsing and editing notes arrive with the explorer and editor in Phase 4."
    >
      <ul className="flex flex-col px-2" aria-label="Top-level folders and notes">
        {tree.folders.map((folder) => (
          <li key={folder.path} className="flex min-h-11 items-center gap-3 rounded-md px-3 py-2">
            <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-body text-foreground">{folder.name}</span>
            <span className="shrink-0 text-caption text-muted-foreground">
              {folderSummary(folder)}
            </span>
          </li>
        ))}
        {tree.notes.map((note) => (
          <li key={note.id} className="flex min-h-11 items-center gap-3 rounded-md px-3 py-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-body text-foreground">{note.title}</span>
            <span className="shrink-0 text-caption text-muted-foreground">
              {plural(note.word_count, "word", "words")}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function folderSummary(folder: TreeNode): string {
  const parts: string[] = [];
  if (folder.notes.length > 0) parts.push(plural(folder.notes.length, "note", "notes"));
  if (folder.truncated) parts.push("subfolders");
  return parts.length > 0 ? parts.join(" · ") : "Empty";
}

function IndexPanel({ info }: { info: VaultInfo | undefined }) {
  const indexed = info?.index.last_indexed_at;
  return (
    <Panel
      title="Index"
      description="Rebuilt from the files at any time. Files edited outside PromptOS are picked up by the worker."
    >
      {info ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-sm">
          <dt className="text-muted-foreground">State</dt>
          <dd className="text-foreground">
            {info.index.reindex === "idle"
              ? "Idle"
              : info.index.reindex === "queued"
                ? "Reindex queued"
                : "Reindexing"}
          </dd>
          <dt className="text-muted-foreground">Last indexed</dt>
          <dd className="text-foreground">
            {indexed ? (
              <time dateTime={indexed} title={formatDateTime(indexed)}>
                {formatRelativeTime(indexed)}
              </time>
            ) : (
              "Not yet"
            )}
          </dd>
          <dt className="text-muted-foreground">Changes recorded</dt>
          <dd className="text-foreground tabular-nums">
            {formatCount(info.index.last_change_seq)}
          </dd>
          <dt className="text-muted-foreground">Created</dt>
          <dd className="text-foreground">
            <time dateTime={info.created_at}>{formatDateTime(info.created_at)}</time>
          </dd>
        </dl>
      ) : (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading index state">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-5" />
          ))}
        </div>
      )}
    </Panel>
  );
}
