import type { ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router";

import { ErrorState } from "@/components/common/ErrorState";
import { useSessionStore } from "@/stores/session-store";

import { useAuthStatus } from "../api";
import { safeNextPath } from "../paths";
import { AuthLayout } from "./AuthLayout";
import { FullPageStatus } from "./FullPageStatus";

interface AuthGateProps {
  /** The screen this gate guards. */
  screen: "login" | "setup";
  children: ReactNode;
}

/**
 * Shows the sign-in or setup screen only when it applies: setup until an owner exists,
 * sign-in while signed out. Anyone else continues to the app (or to the right screen).
 */
export function AuthGate({ screen, children }: AuthGateProps) {
  const [params] = useSearchParams();
  const expired = useSessionStore((state) => state.expired);
  const status = useAuthStatus();

  if (status.isPending) return <FullPageStatus label="Loading PromptOS" />;
  if (status.isError) {
    return (
      <AuthLayout title="Cannot reach PromptOS">
        <ErrorState
          title="The API did not answer"
          error={status.error}
          description="Make sure the PromptOS API is running, then try again."
          onRetry={() => void status.refetch()}
        />
      </AuthLayout>
    );
  }

  const { setup_required: setupRequired, authenticated } = status.data;
  if (screen === "login" && setupRequired) return <Navigate to="/setup" replace />;
  if (screen === "setup" && !setupRequired) {
    return <Navigate to={authenticated && !expired ? "/" : "/login"} replace />;
  }
  if (authenticated && !expired) {
    return <Navigate to={safeNextPath(params.get("next"))} replace />;
  }
  return children;
}
