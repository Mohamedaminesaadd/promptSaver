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
      className="flex flex-col items-start gap-3 rounded-xl border border-red-600/20 bg-red-600/5 p-5"
    >
      <div className="flex items-center gap-2 font-medium text-red-700 dark:text-red-400">
        <CircleAlert className="size-5" aria-hidden="true" />
        {title}
      </div>
      <p className="text-sm text-muted-foreground">{message}</p>
      {apiError && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <dt>Status</dt>
          <dd className="font-mono">
            {apiError.isNetworkError ? "network error" : apiError.status} · {apiError.code}
          </dd>
          {apiError.requestId && (
            <>
              <dt>Request ID</dt>
              <dd className="font-mono break-all">{apiError.requestId}</dd>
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
