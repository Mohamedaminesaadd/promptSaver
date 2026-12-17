import { createContext, useContext } from "react";

/** How the vault workspace is laid out at the current width (spec §5.1). */
export type WorkspaceLayout = "desktop" | "tablet" | "mobile";

export interface WorkspaceContextValue {
  layout: WorkspaceLayout;
  /** Where the open note renders its inspector (a pane, or a sheet on small screens). */
  inspectorSlot: HTMLElement | null;
  /** Show the explorer (a drawer on tablets and phones) or the inspector. */
  openExplorer: () => void;
  openInspector: () => void;
  toggleInspector: () => void;
  inspectorVisible: boolean;
  /** Close drawers after choosing something in them (phones and tablets). */
  closeDrawers: () => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** The workspace around a vault page; null outside it (tests render pages alone). */
export function useWorkspace(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}
