import {
  FileText,
  FolderKanban,
  LoaderCircle,
  Paperclip,
  SearchX,
  SquareTerminal,
  TextSearch,
  type LucideIcon,
} from "lucide-react";
import { use, useState } from "react";
import { useNavigate } from "react-router";

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
} from "@/components/ui/command";
import { Skeleton } from "@/components/ui/skeleton";
import { useOverlay, useOverlayStore } from "@/stores/overlay-store";

import { SearchProviderContext } from "../provider";
import type { SearchResult, SearchResultKind } from "../types";
import { useSearch, type SearchState } from "../useSearch";

const KIND_ICON: Record<SearchResultKind, LucideIcon> = {
  note: FileText,
  prompt: SquareTerminal,
  collection: FolderKanban,
  attachment: Paperclip,
};

/** Global search overlay ("/" or the TopBar). Results come only from the SearchProvider. */
export function SearchDialog() {
  const dialog = useOverlay("search");
  const close = useOverlayStore((state) => state.close);
  const provider = use(SearchProviderContext);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const search = useSearch(query, provider);

  const choose = (result: SearchResult) => {
    close("search");
    setQuery("");
    void navigate(result.href);
  };

  return (
    <CommandDialog
      open={dialog.open}
      onOpenChange={(open) => {
        if (!open) setQuery("");
        dialog.onOpenChange(open);
      }}
      title="Search"
      description="Search notes, prompts and collections in your vault."
    >
      <Command shouldFilter={false} loop label="Search">
        <CommandInput value={query} onValueChange={setQuery} placeholder="Search your workspace…" />
        {search.status === "results" ? null : <SearchStatus search={search} query={query.trim()} />}
        <CommandList label="Search results">
          {search.status === "results" && (
            <SearchResults results={search.results} onChoose={choose} />
          )}
        </CommandList>
        <p className="sr-only" aria-live="polite">
          {liveMessage(search)}
        </p>
        <CommandFooter className="hidden sm:flex">
          <span>
            <span aria-hidden="true">↑↓</span> navigate
          </span>
          <span>
            <span aria-hidden="true">↵</span> open
          </span>
          <span>esc close</span>
        </CommandFooter>
      </Command>
    </CommandDialog>
  );
}

/** Every state without results. Rendered beside the (hidden, empty) listbox. */
function SearchStatus({ search, query }: { search: SearchState; query: string }) {
  switch (search.status) {
    case "unavailable":
      return (
        <SearchMessage
          icon={TextSearch}
          title="Search isn't available yet"
          description="Full-text search across your notes, prompts and collections arrives in Phase 5, once the vault holds your files."
        />
      );
    case "idle":
      return (
        <SearchMessage
          icon={TextSearch}
          title="Search your workspace"
          description="Type to search titles, content, tags and aliases."
        />
      );
    case "loading":
      return (
        <CommandLoading label="Searching" className="p-2">
          <div className="flex flex-col gap-1 p-1">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 px-2.5 py-2.5">
                <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
                <Skeleton className="h-3.5 flex-1" />
              </div>
            ))}
          </div>
        </CommandLoading>
      );
    case "error":
      return (
        <SearchMessage
          icon={SearchX}
          title="Search failed"
          description={
            search.error instanceof Error ? search.error.message : "Try again in a moment."
          }
        />
      );
    case "empty":
      return (
        <SearchMessage
          icon={SearchX}
          title={`No results for “${query}”`}
          description="Check the spelling, or try fewer or different words."
        />
      );
    case "results":
      return null;
  }
}

function SearchResults({
  results,
  onChoose,
}: {
  results: readonly SearchResult[];
  onChoose: (result: SearchResult) => void;
}) {
  return (
    <CommandGroup heading="Results">
      {results.map((result) => {
        const Icon = KIND_ICON[result.kind];
        return (
          <CommandItem
            key={`${result.kind}:${result.id}`}
            value={`${result.kind}:${result.id}`}
            onSelect={() => {
              onChoose(result);
            }}
            className="items-start py-2"
          >
            <Icon className="mt-0.5" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{result.title}</span>
              {result.subtitle && (
                <span className="truncate text-body-sm text-muted-foreground">
                  {result.subtitle}
                </span>
              )}
              {result.highlight && (
                <span className="line-clamp-2 text-body-sm text-muted-foreground">
                  {result.highlight.snippet}
                </span>
              )}
            </span>
          </CommandItem>
        );
      })}
    </CommandGroup>
  );
}

function SearchMessage({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <CommandEmpty className="flex flex-col items-center gap-2 py-10">
      <Icon className="mb-1 size-6 text-muted-foreground" aria-hidden="true" />
      <span className="text-h4 text-foreground">{title}</span>
      <span className="max-w-sm text-body text-muted-foreground">{description}</span>
    </CommandEmpty>
  );
}

function liveMessage(search: SearchState): string {
  switch (search.status) {
    case "loading":
      return "Searching…";
    case "results":
      return `${String(search.results.length)} result${search.results.length === 1 ? "" : "s"}`;
    case "empty":
      return "No results";
    case "error":
      return "Search failed";
    default:
      return "";
  }
}
