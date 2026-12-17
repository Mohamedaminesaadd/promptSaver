import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { handleSignedOutError } from "@/features/auth";
import { ApiError } from "@/services/api";

const MAX_RETRIES = 2;

export function createQueryClient(): QueryClient {
  // Any request answered "signed out" (expired or revoked session) sends the user to the
  // sign-in page, wherever it was made.
  const onError = (error: unknown) => {
    handleSignedOutError(error, queryClient);
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        // Client errors (4xx) will not succeed on retry; network and 5xx errors might.
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
            return false;
          }
          return failureCount < MAX_RETRIES;
        },
      },
    },
  });
  return queryClient;
}
