import { useMatches } from "react-router";

import type { Crumb } from "@/components/common/Breadcrumbs";

/** Route `handle` read by the shell: breadcrumbs (TopBar), title and page layout. */
export interface RouteHandle {
  crumbs: readonly Crumb[];
  /**
   * `workspace`: the page fills the area below the TopBar edge to edge (the vault's
   * panes); otherwise it sits in the centered, padded content column.
   */
  layout?: "workspace";
  /** The page sets `document.title` itself (a note's title). */
  ownTitle?: boolean;
}

function isRouteHandle(handle: unknown): handle is RouteHandle {
  return typeof handle === "object" && handle !== null && "crumbs" in handle;
}

function useDeepestHandle(): RouteHandle | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const handle = matches[index]?.handle;
    if (isRouteHandle(handle)) return handle;
  }
  return undefined;
}

/** The crumbs of the deepest matched route that declares them. */
export function useRouteCrumbs(): readonly Crumb[] {
  return useDeepestHandle()?.crumbs ?? [];
}

/** Layout and title options of the deepest matched route with a handle. */
export function useRouteOptions(): { layout: "workspace" | "page"; ownTitle: boolean } {
  const handle = useDeepestHandle();
  return { layout: handle?.layout ?? "page", ownTitle: handle?.ownTitle ?? false };
}
