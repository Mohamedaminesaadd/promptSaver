import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";

import { AppErrorBoundary } from "./AppErrorBoundary";
import { AppProviders } from "./AppProviders";
import { createQueryClient } from "./query-client";
import { routes } from "./routes";

export function App() {
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(() => createBrowserRouter(routes));

  return (
    <AppErrorBoundary>
      <AppProviders queryClient={queryClient}>
        <RouterProvider router={router} />
      </AppProviders>
    </AppErrorBoundary>
  );
}
