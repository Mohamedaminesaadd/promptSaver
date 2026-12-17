import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

import { ErrorState } from "@/components/common/ErrorState";
import { Logo } from "@/components/common/Logo";
import { useSessionStore } from "@/stores/session-store";

import { authStatusQuery, isSignedOutError, sessionQuery } from "../api";
import { loginPath } from "../paths";
import { SessionContext } from "../session-context";
import { FullPageStatus } from "./FullPageStatus";

/**
 * Renders the app only for a signed-in browser. First run goes to /setup, a signed-out
 * browser to /login (and back here afterwards), an expired session to /login with a
 * notice.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const expired = useSessionStore((state) => state.expired);
  const status = useQuery(authStatusQuery);
  const signedIn = status.data?.authenticated === true && !expired;
  const session = useQuery({ ...sessionQuery, enabled: signedIn });
  const here = `${location.pathname}${location.search}${location.hash}`;

  if (expired) return <Navigate to={loginPath(here, "expired")} replace />;
  if (status.isPending) return <FullPageStatus label="Loading PromptOS" />;
  if (status.isError) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
        <Logo withWordmark />
        <ErrorState
          title="Cannot reach the PromptOS API"
          error={status.error}
          description="The app could not check whether you are signed in. Make sure the API is running, then try again."
          onRetry={() => void status.refetch()}
        />
      </main>
    );
  }
  if (status.data.setup_required) return <Navigate to="/setup" replace />;
  if (!status.data.authenticated) return <Navigate to={loginPath(here)} replace />;
  if (session.isError) {
    if (isSignedOutError(session.error)) {
      return <Navigate to={loginPath(here, "expired")} replace />;
    }
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
        <Logo withWordmark />
        <ErrorState
          title="Cannot load your account"
          error={session.error}
          onRetry={() => void session.refetch()}
        />
      </main>
    );
  }
  if (session.isPending) return <FullPageStatus label="Loading your account" />;
  return <SessionContext value={session.data}>{children}</SessionContext>;
}
