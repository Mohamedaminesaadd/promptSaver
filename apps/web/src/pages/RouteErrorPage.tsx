import { isRouteErrorResponse, useRouteError } from "react-router";

import { ErrorState } from "@/components/common/ErrorState";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

/** Rendered by React Router when a route throws while rendering or loading. */
export function RouteErrorPage() {
  const error = useRouteError();
  useDocumentTitle("Error");

  const description = isRouteErrorResponse(error)
    ? `${String(error.status)} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "An unexpected error occurred.";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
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
