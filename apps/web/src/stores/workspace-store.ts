import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { EditorMode } from "@/types/api";

/** Which pane is in front on phones, where only one fits. */
export type MobilePane = "explorer" | "note" | "inspector";

/** Vault workspace layout (per browser). Server data never goes here. */
interface WorkspaceState {
  explorerOpen: boolean;
  inspectorOpen: boolean;
  /** Edit, preview or split, chosen in the editor. `null` follows Settings. */
  editorMode: EditorMode | null;
  /** Folder paths expanded in the explorer tree. */
  expandedFolders: string[];
  /** Explorer sections that are collapsed. */
  collapsedSections: string[];
  mobilePane: MobilePane;
  setExplorerOpen: (open: boolean) => void;
  toggleExplorer: () => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setEditorMode: (mode: EditorMode) => void;
  setFolderExpanded: (path: string, expanded: boolean) => void;
  expandFolders: (paths: string[]) => void;
  toggleSection: (section: string) => void;
  setMobilePane: (pane: MobilePane) => void;
}

export const WORKSPACE_STORAGE_KEY = "promptos-workspace";

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      explorerOpen: true,
      inspectorOpen: true,
      editorMode: null,
      expandedFolders: [],
      collapsedSections: [],
      mobilePane: "note",
      setExplorerOpen: (explorerOpen) => {
        set({ explorerOpen });
      },
      toggleExplorer: () => {
        set((state) => ({ explorerOpen: !state.explorerOpen }));
      },
      setInspectorOpen: (inspectorOpen) => {
        set({ inspectorOpen });
      },
      toggleInspector: () => {
        set((state) => ({ inspectorOpen: !state.inspectorOpen }));
      },
      setEditorMode: (editorMode) => {
        set({ editorMode });
      },
      setFolderExpanded: (path, expanded) => {
        set((state) => {
          const others = state.expandedFolders.filter((item) => item !== path);
          return { expandedFolders: expanded ? [...others, path] : others };
        });
      },
      expandFolders: (paths) => {
        set((state) => ({
          expandedFolders: [...new Set([...state.expandedFolders, ...paths])],
        }));
      },
      toggleSection: (section) => {
        set((state) => ({
          collapsedSections: state.collapsedSections.includes(section)
            ? state.collapsedSections.filter((item) => item !== section)
            : [...state.collapsedSections, section],
        }));
      },
      setMobilePane: (mobilePane) => {
        set({ mobilePane });
      },
    }),
    {
      name: WORKSPACE_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => window.localStorage),
      partialize: (state) => ({
        explorerOpen: state.explorerOpen,
        inspectorOpen: state.inspectorOpen,
        editorMode: state.editorMode,
        expandedFolders: state.expandedFolders.slice(-500),
        collapsedSections: state.collapsedSections,
      }),
    },
  ),
);
