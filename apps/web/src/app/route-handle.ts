import { useMatches } from "react-router";

import type { Crumb } from "@/components/common/Breadcrumbs";

/** Route `handle` read by the shell: breadcrumbs (TopBar) and the document title. */
export interface RouteHandle {
  crumbs: readonly Crumb[];
}

function isRouteHandle(handle: unknown): handle is RouteHandle {
  return typeof handle === "object" && handle !== null && "crumbs" in handle;
}

/** The crumbs of the deepest matched route that declares them. */
export function useRouteCrumbs(): readonly Crumb[] {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const handle = matches[index]?.handle;
    if (isRouteHandle(handle)) return handle.crumbs;
  }
  return [];
}
