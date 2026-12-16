/**
 * Contract between the global search UI and whatever answers it. Phase 5 plugs in a
 * provider backed by `GET /api/v1/search` (API_DESIGN §5); until then there is none and
 * the UI says so instead of showing anything made up.
 */
export type SearchResultKind = "note" | "prompt" | "collection" | "attachment";

export interface SearchHighlight {
  field: "title" | "content" | "tags" | "aliases" | "path";
  /** Plain-text excerpt; matches are wrapped by the UI, never injected as HTML. */
  snippet: string;
}

export interface SearchResult {
  id: string;
  kind: SearchResultKind;
  title: string;
  /** Vault-relative path or another short locator. */
  subtitle?: string;
  highlight?: SearchHighlight;
  /** Where choosing the result navigates (an in-app path). */
  href: string;
}

export interface SearchOptions {
  signal: AbortSignal;
  limit: number;
}

export interface SearchProvider {
  /** Stable id, part of the query cache key. */
  id: string;
  search: (query: string, options: SearchOptions) => Promise<SearchResult[]>;
}
