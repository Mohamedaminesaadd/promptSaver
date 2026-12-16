import { createContext } from "react";

import type { SearchProvider } from "./types";

/** The active search provider. `null` until full-text search ships (Phase 5). */
export const SearchProviderContext = createContext<SearchProvider | null>(null);
