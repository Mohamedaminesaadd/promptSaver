import { CircleAlert, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api";

interface ErrorStateProps {
  title: string;
  error?: unknown;
  description?: ReactNode;
  onRetry?: () => void;
}

/** Explains a failure with whatever real diagnostics are available (status, request id). */
export function ErrorState({ title, error, description, onRetry }: ErrorStateProps) {
  const apiError = error instanceof ApiError ? error : null;
  const message = description ?? (error instanceof Error ? error.message : "Something went wrong.");

  return (
    <div
      role="alert"
      data-slot="error-state"
      className="flex flex-col items-start gap-3 rounded-lg border border-destructive/25 bg-destructive-subtle p-5"
    >
      <div className="flex items-center gap-2 text-h4 text-destructive-subtle-foreground">
        <CircleAlert className="size-5" aria-hidden="true" />
        {title}
      </div>
      <p className="text-body text-foreground">{message}</p>
      {apiError && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-sm text-foreground">
          <dt className="text-destructive-subtle-foreground">Status</dt>
          <dd className="font-mono text-code">
            {apiError.isNetworkError ? "network error" : apiError.status} · {apiError.code}
          </dd>
          {apiError.requestId && (
            <>
              <dt className="text-destructive-subtle-foreground">Request ID</dt>
              <dd className="font-mono text-code break-all">{apiError.requestId}</dd>
            </>
          )}
        </dl>
      )}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      )}
    </div>
  );
}
