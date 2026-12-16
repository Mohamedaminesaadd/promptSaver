import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { SearchProviderContext, type SearchProvider } from "@/features/search";

interface AppProvidersProps {
  queryClient: QueryClient;
  /** Full-text search backend. `null` until it ships (Phase 5); tests pass their own. */
  searchProvider?: SearchProvider | null;
  children: ReactNode;
}

/** Context shared by the app and the tests: server state, tooltips and search. */
export function AppProviders({ queryClient, searchProvider = null, children }: AppProvidersProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <SearchProviderContext value={searchProvider}>{children}</SearchProviderContext>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
