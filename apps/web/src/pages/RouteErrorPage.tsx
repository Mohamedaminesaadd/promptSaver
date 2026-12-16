import { isRouteErrorResponse, useRouteError } from "react-router";

import { ErrorState } from "@/components/common/ErrorState";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

/**
 * Rendered by React Router when a route throws while loading or rendering. Inside the
 * shell for page errors; on its own when the shell itself fails.
 */
export function RouteErrorPage() {
  const error = useRouteError();
  useDocumentTitle("Error");

  const description = isRouteErrorResponse(error)
    ? `${String(error.status)} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "An unexpected error occurred.";

  return (
    <div className="mx-auto w-full max-w-(--layout-reading-max) px-(--space-page-x) py-(--space-page-y)">
      <ErrorState
        title="This page failed to load"
        error={error}
        description={description}
        onRetry={() => {
          window.location.reload();
        }}
      />
    </div>
  );
}
