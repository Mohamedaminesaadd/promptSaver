import { Outlet, type RouteObject } from "react-router";

import { DESTINATIONS, type Destination } from "@/app/navigation";
import type { RouteHandle } from "@/app/route-handle";
import { PageSkeleton } from "@/components/common/PageSkeleton";
import { FullPageStatus, RequireAuth } from "@/features/auth";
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
 *
 * Setup and sign-in live outside the shell. Everything in the shell needs a signed-in
 * session (`RequireAuth`).
 */
export const routes: RouteObject[] = [
  {
    path: "/setup",
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageStatus label="Loading PromptOS" />,
    lazy: () => import("@/pages/SetupPage").then((m) => ({ Component: m.SetupPage })),
  },
  {
    path: "/login",
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageStatus label="Loading PromptOS" />,
    lazy: () => import("@/pages/LoginPage").then((m) => ({ Component: m.LoginPage })),
  },
  {
    path: "/",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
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
            handle: { ...handle(DESTINATIONS.vault), layout: "workspace" } satisfies RouteHandle,
            lazy: () => import("@/pages/VaultPage").then((m) => ({ Component: m.VaultPage })),
            children: [
              {
                index: true,
                lazy: () =>
                  import("@/pages/VaultHomePage").then((m) => ({ Component: m.VaultHomePage })),
              },
              {
                path: "notes/:noteId",
                handle: {
                  crumbs: [
                    { label: DESTINATIONS.vault.label, to: DESTINATIONS.vault.path },
                    { label: "Note" },
                  ],
                  layout: "workspace",
                  ownTitle: true,
                } satisfies RouteHandle,
                lazy: () => import("@/pages/NotePage").then((m) => ({ Component: m.NotePage })),
              },
              {
                path: "open",
                handle: {
                  crumbs: [
                    { label: DESTINATIONS.vault.label, to: DESTINATIONS.vault.path },
                    { label: "Open link" },
                  ],
                  layout: "workspace",
                } satisfies RouteHandle,
                lazy: () =>
                  import("@/pages/OpenLinkPage").then((m) => ({ Component: m.OpenLinkPage })),
              },
            ],
          },
          {
            path: "prompts",
            handle: handle(DESTINATIONS.prompts),
            lazy: () => import("@/pages/PromptsPage").then((m) => ({ Component: m.PromptsPage })),
          },
          {
            path: "prompts/:noteId",
            handle: {
              crumbs: [
                { label: DESTINATIONS.prompts.label, to: DESTINATIONS.prompts.path },
                { label: "Prompt" },
              ],
              ownTitle: true,
            } satisfies RouteHandle,
            lazy: () => import("@/pages/PromptPage").then((m) => ({ Component: m.PromptPage })),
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
