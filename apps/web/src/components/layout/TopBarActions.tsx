import { use, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { TopBarActionsContext } from "./top-bar-actions-context";

/**
 * Renders contextual actions for the current page into the TopBar (for example editor
 * actions in Phase 4). They unmount with the page.
 */
export function TopBarActions({ children }: { children: ReactNode }) {
  const slot = use(TopBarActionsContext);
  return slot ? createPortal(children, slot) : null;
}
