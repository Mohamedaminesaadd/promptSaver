import { Outlet, type RouteObject } from "react-router";

import { DESTINATIONS, type Destination } from "@/app/navigation";
import type { RouteHandle } from "@/app/route-handle";
import { PageSkeleton } from "@/components/common/PageSkeleton";
import { AppShell } from "@/layouts/AppShell";
import { RouteErrorPage } from "@/pages/RouteErrorPage";

const handle = (...destinations: Destination[]): RouteHandle => ({
  crumbs: destinations.map((destination, index) => ({
    label: destination.label,
    to: index < destinations.length - 1 ? destination.path : undefined,
  })),
});

/**
 * Route table shared by the browser router (App) and memory routers (tests).
 *
 * The shell loads eagerly; every page is its own chunk (`lazy`). While a page's code
 * loads on first visit, the shell is already on screen and the page area shows
 * `PageSkeleton`. Page errors render inside the shell; a shell error replaces it.
 */
export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <Outlet />,
        hydrateFallbackElement: <PageSkeleton />,
        errorElement: <RouteErrorPage />,
        children: [
          {
            index: true,
            handle: handle(DESTINATIONS.dashboard),
            lazy: () =>
              import("@/pages/DashboardPage").then((m) => ({ Component: m.DashboardPage })),
          },
          {
            path: "vault",
            handle: handle(DESTINATIONS.vault),
            lazy: () => import("@/pages/VaultPage").then((m) => ({ Component: m.VaultPage })),
          },
          {
            path: "prompts",
            handle: handle(DESTINATIONS.prompts),
            lazy: () => import("@/pages/PromptsPage").then((m) => ({ Component: m.PromptsPage })),
          },
          {
            path: "graph",
            handle: handle(DESTINATIONS.graph),
            lazy: () => import("@/pages/GraphPage").then((m) => ({ Component: m.GraphPage })),
          },
          {
            path: "analytics",
            handle: handle(DESTINATIONS.analytics),
            lazy: () =>
              import("@/pages/AnalyticsPage").then((m) => ({ Component: m.AnalyticsPage })),
          },
          {
            path: "assistant",
            handle: handle(DESTINATIONS.assistant),
            lazy: () =>
              import("@/pages/AssistantPage").then((m) => ({ Component: m.AssistantPage })),
          },
          {
            path: "automation",
            handle: handle(DESTINATIONS.automation),
            lazy: () =>
              import("@/pages/AutomationPage").then((m) => ({ Component: m.AutomationPage })),
          },
          {
            path: "settings",
            handle: handle(DESTINATIONS.settings),
            lazy: () => import("@/pages/SettingsPage").then((m) => ({ Component: m.SettingsPage })),
          },
          {
            path: "system",
            handle: handle(DESTINATIONS.settings, DESTINATIONS.system),
            lazy: () =>
              import("@/pages/SystemStatusPage").then((m) => ({ Component: m.SystemStatusPage })),
          },
          {
            path: "*",
            handle: { crumbs: [{ label: "Page not found" }] } satisfies RouteHandle,
            lazy: () => import("@/pages/NotFoundPage").then((m) => ({ Component: m.NotFoundPage })),
          },
        ],
      },
    ],
  },
];
