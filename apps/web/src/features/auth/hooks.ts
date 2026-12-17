import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useNavigate } from "react-router";

import { useSessionStore } from "@/stores/session-store";
import type { AuthStatus } from "@/types/api";

import { authKeys, logout } from "./api";

/**
 * Record a successful sign-in or setup. The auth pages then continue into the app; data
 * cached for a previous account is dropped first.
 */
export function useApplySignIn() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    queryClient.removeQueries({
      predicate: (query) => query.queryKey.join("/") !== authKeys.status().join("/"),
    });
    useSessionStore.getState().reset();
    queryClient.setQueryData<AuthStatus>(authKeys.status(), {
      setup_required: false,
      authenticated: true,
    });
  }, [queryClient]);
}

/** Sign out on the server, show the sign-in page and forget the account's cached data. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useCallback(async () => {
    await logout();
    useSessionStore.getState().reset();
    queryClient.setQueryData<AuthStatus>(authKeys.status(), {
      setup_required: false,
      authenticated: false,
    });
    await navigate("/login", { replace: true });
    // The shell is gone now, so nothing refetches what is removed here.
    queryClient.removeQueries({
      predicate: (query) => query.queryKey.join("/") !== authKeys.status().join("/"),
    });
  }, [navigate, queryClient]);
}
