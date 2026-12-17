import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, List, Plus, Search, Star, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { DESTINATIONS } from "@/app/navigation";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { formatCount, formatRelativeTime } from "@/lib/format";
import { promptPath } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { PromptSort, PromptSummary } from "@/types/api";

import { invalidatePrompts, promptFacetsQuery, promptListQuery, type PromptFilters } from "../api";

const SORTS: readonly { value: PromptSort; label: string }[] = [
  { value: "-last_used", label: "Recently used" },
  { value: "-uses", label: "Most used" },
  { value: "title", label: "Title" },
  { value: "-updated_at", label: "Recently edited" },
];
const ALL = "__all__";

function isSort(value: string | null): value is PromptSort {
  return SORTS.some((sort) => sort.value === value);
}

/** Prompt library (spec §5.4): search, filters, sort, cards or list. Filters live in the URL. */
export function PromptLibrary() {
  const session = useSession();
  const canWrite = session.vault !== null && session.vault.role !== "viewer";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const q = useDebouncedValue(search.trim(), 250);

  const sortParam = params.get("sort");
  const filters: PromptFilters = {
    q: q || undefined,
    category: params.get("category") ?? undefined,
    tag: params.get("tag") ?? undefined,
    favorite: params.get("favorite") === "1" || undefined,
    sort: isSort(sortParam) ? sortParam : "-last_used",
  };
  const view = params.get("view") === "list" ? "list" : "cards";
  const list = useQuery(promptListQuery(filters));
  const facets = useQuery(promptFacetsQuery);

  const setParam = (key: string, value: string | null) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };
  const urlQuery = params.get("q") ?? "";
  useEffect(() => {
    if (q !== urlQuery) {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (q) next.set("q", q);
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
    }
    // Only the debounced search text drives the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const filtered = Boolean(filters.q ?? filters.category ?? filters.tag ?? filters.favorite);
  const clearFilters = () => {
    setSearch("");
    setParams(new URLSearchParams(view === "list" ? { view } : {}), { replace: true });
  };

  const createPrompt = async () => {
    try {
      const note = await vaultRepository.createNote(
        {
          folder: "Prompts",
          title: "Untitled prompt",
          frontmatter: {
            type: "prompt",
            description: "",
            variables: [
              { name: "topic", required: true, description: "What to write about" },
              {
                name: "tone",
                type: "select",
                options: ["friendly", "formal"],
                default: "friendly",
              },
            ],
          },
          content:
            "Notes about this prompt go here. Only the prompt block below is copied.\n\n```prompt\nWrite about {{topic}} in a {{tone}} tone.\n```\n",
        },
        { rename: true },
      );
      await invalidatePrompts(queryClient);
      void navigate(`/vault/notes/${encodeURIComponent(note.id)}`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "The prompt could not be created.");
    }
  };

  const toggleFavorite = async (prompt: PromptSummary) => {
    try {
      await vaultRepository.patchMetadata(
        prompt.note.id,
        { favorite: !prompt.note.favorite },
        prompt.note.revision,
      );
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "The prompt changed in the meantime. Try again."
          : "The favorite could not be saved.",
      );
    } finally {
      void invalidatePrompts(queryClient);
    }
  };

  const { prompts } = DESTINATIONS;
  const items = list.data?.items ?? [];
  const total = facets.data?.total;

  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={prompts.label}
        description={prompts.description}
        icon={prompts.icon}
        meta={
          total !== undefined && (
            <span className="text-body-sm text-muted-foreground">
              {formatCount(total)} {total === 1 ? "prompt" : "prompts"} in the vault
            </span>
          )
        }
        actions={
          canWrite && (
            <Button onClick={() => void createPrompt()}>
              <Plus aria-hidden="true" />
              New prompt
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <div className="relative md:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            placeholder="Search prompts"
            aria-label="Search prompts"
            className="pl-9"
          />
        </div>
        <FacetSelect
          label="Category"
          value={filters.category}
          options={facets.data?.categories ?? []}
          onChange={(value) => {
            setParam("category", value);
          }}
        />
        <FacetSelect
          label="Tag"
          value={filters.tag}
          options={facets.data?.tags ?? []}
          prefix="#"
          onChange={(value) => {
            setParam("tag", value);
          }}
        />
        <Button
          variant={filters.favorite ? "secondary" : "outline"}
          aria-pressed={filters.favorite === true}
          onClick={() => {
            setParam("favorite", filters.favorite ? null : "1");
          }}
        >
          <Star aria-hidden="true" className={cn(filters.favorite && "fill-current")} />
          Favorites
        </Button>
        <div className="flex items-center gap-2 md:ml-auto">
          <Select
            value={filters.sort}
            onValueChange={(value) => {
              setParam("sort", value === "-last_used" ? null : value);
            }}
          >
            <SelectTrigger aria-label="Sort prompts" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((sort) => (
                <SelectItem key={sort.value} value={sort.value}>
                  {sort.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div role="group" aria-label="Layout" className="flex rounded-md border p-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Cards"
              aria-pressed={view === "cards"}
              className={cn(view === "cards" && "bg-accent")}
              onClick={() => {
                setParam("view", null);
              }}
            >
              <LayoutGrid aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="List"
              aria-pressed={view === "list"}
              className={cn(view === "list" && "bg-accent")}
              onClick={() => {
                setParam("view", "list");
              }}
            >
              <List aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {filtered && (
        <div className="-mt-2 flex items-center gap-2 text-body-sm text-muted-foreground">
          <span role="status">
            {list.isFetching && !list.data
              ? "Searching…"
              : `${formatCount(items.length)} ${items.length === 1 ? "match" : "matches"}`}
          </span>
          <Button variant="link" size="sm" onClick={clearFilters}>
            <X aria-hidden="true" />
            Clear filters
          </Button>
        </div>
      )}

      {list.isPending ? (
        <div
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          aria-busy="true"
          aria-label="Loading prompts"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-36" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState
          title="The prompts could not be loaded"
          error={list.error}
          onRetry={() => void list.refetch()}
        />
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={Search}
            title="No prompts match"
            description="Try other words, or clear the filters."
            primaryAction={
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={prompts.icon}
            title="No prompts yet"
            description="A prompt is a Markdown note with type: prompt. Write {{variables}} in it, fill them in here and copy the result."
            primaryAction={
              canWrite && (
                <Button onClick={() => void createPrompt()}>
                  <Plus aria-hidden="true" />
                  New prompt
                </Button>
              )
            }
          />
        )
      ) : view === "cards" ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Prompts">
          {items.map((prompt) => (
            <PromptCard
              key={prompt.note.id}
              prompt={prompt}
              canWrite={canWrite}
              onToggleFavorite={() => void toggleFavorite(prompt)}
            />
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-surface" aria-label="Prompts">
          {items.map((prompt) => (
            <PromptRow
              key={prompt.note.id}
              prompt={prompt}
              canWrite={canWrite}
              onToggleFavorite={() => void toggleFavorite(prompt)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function FacetSelect({
  label,
  value,
  options,
  prefix = "",
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: readonly { name: string; count: number }[];
  prefix?: string;
  onChange: (value: string | null) => void;
}) {
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => {
        onChange(next === ALL ? null : next);
      }}
    >
      <SelectTrigger aria-label={label} className="md:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All {label === "Category" ? "categories" : "tags"}</SelectItem>
        {value && !options.some((option) => option.name === value) && (
          <SelectItem value={value}>
            {prefix}
            {value}
          </SelectItem>
        )}
        {options.map((option) => (
          <SelectItem key={option.name} value={option.name}>
            {prefix}
            {option.name} ({formatCount(option.count)})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FavoriteButton({
  prompt,
  canWrite,
  onToggle,
}: {
  prompt: PromptSummary;
  canWrite: boolean;
  onToggle: () => void;
}) {
  const favorite = prompt.note.favorite;
  if (!canWrite) {
    return favorite ? (
      <Star aria-label="Favorite" className="size-4 shrink-0 fill-current text-warning" />
    ) : null;
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="relative z-10 shrink-0"
      aria-label={
        favorite
          ? `Remove ${prompt.note.title} from favorites`
          : `Add ${prompt.note.title} to favorites`
      }
      aria-pressed={favorite}
      onClick={onToggle}
    >
      <Star
        aria-hidden="true"
        className={cn(favorite ? "fill-current text-warning" : "text-muted-foreground")}
      />
    </Button>
  );
}

function Usage({ prompt }: { prompt: PromptSummary }) {
  const { stats } = prompt;
  if (stats.uses === 0) return <span>Not used yet</span>;
  return (
    <span>
      {formatCount(stats.uses)} {stats.uses === 1 ? "use" : "uses"}
      {stats.last_used_at && ` · last ${formatRelativeTime(stats.last_used_at)}`}
    </span>
  );
}

function PromptCard({
  prompt,
  canWrite,
  onToggleFavorite,
}: {
  prompt: PromptSummary;
  canWrite: boolean;
  onToggleFavorite: () => void;
}) {
  return (
    <li className="relative flex flex-col gap-3 rounded-lg border bg-surface p-4 shadow-raised transition-shadow focus-within:shadow-floating hover:shadow-floating">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-h4 text-foreground">
          <Link
            to={promptPath(prompt.note.id)}
            className="line-clamp-2 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring"
          >
            {prompt.note.title}
          </Link>
        </h2>
        <FavoriteButton prompt={prompt} canWrite={canWrite} onToggle={onToggleFavorite} />
      </div>
      {prompt.description ? (
        <p className="line-clamp-2 text-body-sm text-muted-foreground">{prompt.description}</p>
      ) : (
        <p className="line-clamp-2 text-body-sm text-muted-foreground">
          {prompt.note.excerpt ?? "No description"}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {prompt.category && <Badge variant="primary">{prompt.category}</Badge>}
        {prompt.model && <Badge variant="outline">{prompt.model}</Badge>}
        {prompt.note.tags.slice(0, 4).map((tag) => (
          <Badge key={tag} variant="neutral">
            #{tag}
          </Badge>
        ))}
      </div>
      <p className="mt-auto text-caption text-muted-foreground">
        <Usage prompt={prompt} />
      </p>
    </li>
  );
}

function PromptRow({
  prompt,
  canWrite,
  onToggleFavorite,
}: {
  prompt: PromptSummary;
  canWrite: boolean;
  onToggleFavorite: () => void;
}) {
  return (
    <li className="relative flex flex-col gap-1 px-4 py-3 focus-within:bg-accent/50 hover:bg-accent/50 md:flex-row md:items-center md:gap-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <h2 className="text-label text-foreground">
          <Link
            to={promptPath(prompt.note.id)}
            className="truncate outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-ring"
          >
            {prompt.note.title}
          </Link>
        </h2>
        {prompt.description && (
          <p className="truncate text-body-sm text-muted-foreground">{prompt.description}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {prompt.category && <Badge variant="primary">{prompt.category}</Badge>}
        {prompt.model && <Badge variant="outline">{prompt.model}</Badge>}
      </div>
      <span className="text-caption text-muted-foreground md:w-44 md:text-right">
        <Usage prompt={prompt} />
      </span>
      <div className="absolute top-2 right-2 md:static">
        <FavoriteButton prompt={prompt} canWrite={canWrite} onToggle={onToggleFavorite} />
      </div>
    </li>
  );
}
