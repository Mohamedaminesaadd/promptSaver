import { PanelLeft, PanelRight } from "lucide-react";
import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  usePanelRef,
  type PanelImperativeHandle,
} from "react-resizable-panels";
import { Outlet, useLocation, useMatch } from "react-router";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useRegisterCommands, type AppCommand } from "@/features/command-palette";
import { useHotkey } from "@/hooks/useHotkey";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspace-store";

import {
  useWorkspace,
  WorkspaceContext,
  type WorkspaceContextValue,
  type WorkspaceLayout,
} from "../workspace-context";
import { Explorer } from "./explorer/Explorer";

const SEPARATOR =
  "relative w-px shrink-0 bg-border outline-none transition-colors duration-(--duration-fast) after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:bg-primary focus-visible:bg-primary data-[separator=active]:bg-primary";

/** Keep a collapsible panel in step with its open flag in the workspace store. */
function useSyncPanel(
  panel: RefObject<PanelImperativeHandle | null>,
  open: boolean,
  ready: unknown,
) {
  useEffect(() => {
    const handle = panel.current;
    if (!handle) return;
    if (open && handle.isCollapsed()) handle.expand();
    if (!open && !handle.isCollapsed()) handle.collapse();
  }, [panel, open, ready]);
}

/**
 * The vault's three panes (spec §5.1). Desktop (≥ 1280 px): explorer, note and
 * inspector side by side, resizable and collapsible. Tablet (768–1279 px): explorer and
 * note, with the inspector in a sheet. Phone: one pane, explorer and inspector in sheets.
 */
export function VaultWorkspace() {
  const desktop = useMediaQuery("(min-width: 1280px)");
  const tablet = useMediaQuery("(min-width: 768px)");
  const layout: WorkspaceLayout = desktop ? "desktop" : tablet ? "tablet" : "mobile";
  const noteOpen = useMatch("/vault/notes/:noteId") !== null;
  const { pathname } = useLocation();

  const explorerOpen = useWorkspaceStore((state) => state.explorerOpen);
  const inspectorOpen = useWorkspaceStore((state) => state.inspectorOpen);
  const setExplorerOpen = useWorkspaceStore((state) => state.setExplorerOpen);
  const setInspectorOpen = useWorkspaceStore((state) => state.setInspectorOpen);
  const [explorerDrawer, setExplorerDrawer] = useState(false);
  const [inspectorDrawer, setInspectorDrawer] = useState(false);
  const [inspectorSlot, setInspectorSlot] = useState<HTMLElement | null>(null);

  // Drawers close when the page changes (a note was chosen in them).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setExplorerDrawer(false);
    setInspectorDrawer(false);
  }

  const explorerPanel = usePanelRef();
  const inspectorPanel = usePanelRef();
  const showInspectorPane = layout === "desktop" && noteOpen;
  const panelIds = useMemo(
    () => (showInspectorPane ? ["explorer", "note", "inspector"] : ["explorer", "note"]),
    [showInspectorPane],
  );
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "promptos-vault-workspace",
    panelIds,
    storage: typeof window === "undefined" ? undefined : window.localStorage,
  });
  useSyncPanel(explorerPanel, explorerOpen, layout);
  useSyncPanel(inspectorPanel, inspectorOpen, showInspectorPane);

  const toggleExplorer = () => {
    if (layout === "mobile") setExplorerDrawer((open) => !open);
    else setExplorerOpen(!explorerOpen);
  };
  const toggleInspector = () => {
    if (!noteOpen) return;
    if (layout === "desktop") setInspectorOpen(!inspectorOpen);
    else setInspectorDrawer((open) => !open);
  };
  useHotkey(SHORTCUTS.toggleLeftPanel, toggleExplorer);
  useHotkey(SHORTCUTS.toggleRightPanel, toggleInspector);

  const commands = useMemo<AppCommand[]>(
    () => [
      {
        id: "vault.toggle-explorer",
        title: "Toggle explorer",
        group: "vault",
        icon: PanelLeft,
        keywords: ["files", "tree", "sidebar", "panel"],
        shortcut: SHORTCUTS.toggleLeftPanel,
        run: () => {
          const state = useWorkspaceStore.getState();
          state.setExplorerOpen(!state.explorerOpen);
        },
      },
      {
        id: "vault.toggle-inspector",
        title: "Toggle inspector",
        group: "vault",
        icon: PanelRight,
        keywords: ["properties", "backlinks", "panel", "details"],
        shortcut: SHORTCUTS.toggleRightPanel,
        run: () => {
          const state = useWorkspaceStore.getState();
          state.setInspectorOpen(!state.inspectorOpen);
        },
      },
    ],
    [],
  );
  useRegisterCommands(commands);

  const context = useMemo<WorkspaceContextValue>(
    () => ({
      layout,
      inspectorSlot,
      inspectorVisible: layout === "desktop" ? inspectorOpen : inspectorDrawer,
      openExplorer: () => {
        if (layout === "mobile") setExplorerDrawer(true);
        else setExplorerOpen(true);
      },
      openInspector: () => {
        if (layout === "desktop") setInspectorOpen(true);
        else setInspectorDrawer(true);
      },
      toggleInspector: () => {
        if (layout === "desktop") setInspectorOpen(!inspectorOpen);
        else setInspectorDrawer((open) => !open);
      },
      closeDrawers: () => {
        setExplorerDrawer(false);
        setInspectorDrawer(false);
      },
    }),
    [inspectorDrawer, inspectorOpen, inspectorSlot, layout, setExplorerOpen, setInspectorOpen],
  );

  const center = (
    <div className="h-full min-w-0" data-testid="workspace-center">
      <Outlet />
    </div>
  );

  return (
    <WorkspaceContext value={context}>
      <div
        className="flex h-full min-h-0 flex-col"
        data-testid="vault-workspace"
        data-layout={layout}
      >
        {layout === "mobile" ? (
          center
        ) : (
          <Group
            key={panelIds.join("|")}
            orientation="horizontal"
            defaultLayout={defaultLayout}
            onLayoutChanged={onLayoutChanged}
            className="h-full min-h-0"
          >
            <Panel
              id="explorer"
              panelRef={explorerPanel}
              collapsible
              collapsedSize={0}
              defaultSize={layout === "desktop" ? 272 : 248}
              minSize={200}
              maxSize={420}
              onResize={(size) => {
                const open = size.inPixels > 0;
                if (open !== useWorkspaceStore.getState().explorerOpen) setExplorerOpen(open);
              }}
              className="min-h-0"
            >
              <aside aria-label="Explorer" className="h-full border-r-0">
                <Explorer />
              </aside>
            </Panel>
            <Separator className={SEPARATOR} aria-label="Resize explorer" />
            <Panel id="note" minSize={360} className="min-h-0">
              {center}
            </Panel>
            {showInspectorPane && (
              <>
                <Separator className={SEPARATOR} aria-label="Resize inspector" />
                <Panel
                  id="inspector"
                  panelRef={inspectorPanel}
                  collapsible
                  collapsedSize={0}
                  defaultSize={300}
                  minSize={240}
                  maxSize={480}
                  onResize={(size) => {
                    const open = size.inPixels > 0;
                    if (open !== useWorkspaceStore.getState().inspectorOpen) {
                      setInspectorOpen(open);
                    }
                  }}
                  className="min-h-0"
                >
                  <aside
                    aria-label="Inspector"
                    ref={setInspectorSlot}
                    className="h-full overflow-y-auto overscroll-contain bg-surface"
                  />
                </Panel>
              </>
            )}
          </Group>
        )}
      </div>

      {layout === "mobile" && (
        <Sheet open={explorerDrawer} onOpenChange={setExplorerDrawer}>
          <SheetContent side="left" className="w-[min(22rem,88vw)] p-0" showCloseButton={false}>
            <SheetHeader className="sr-only">
              <SheetTitle>Explorer</SheetTitle>
              <SheetDescription>Folders, notes, tags and favorites.</SheetDescription>
            </SheetHeader>
            <Explorer
              onNavigate={() => {
                setExplorerDrawer(false);
              }}
            />
          </SheetContent>
        </Sheet>
      )}

      {layout !== "desktop" && noteOpen && (
        <Sheet open={inspectorDrawer} onOpenChange={setInspectorDrawer}>
          <SheetContent side="right" className="w-[min(24rem,90vw)] p-0">
            <SheetHeader>
              <SheetTitle>Inspector</SheetTitle>
              <SheetDescription>Properties, details and links of this note.</SheetDescription>
            </SheetHeader>
            <div
              ref={setInspectorSlot}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            />
          </SheetContent>
        </Sheet>
      )}
    </WorkspaceContext>
  );
}

/** Buttons the note pane shows to reach the explorer and inspector. */
export function WorkspaceToggles({ side }: { side: "leading" | "trailing" }) {
  const context = useWorkspace();
  const explorerOpen = useWorkspaceStore((state) => state.explorerOpen);
  if (!context) return null;
  if (side === "leading") {
    const hidden = context.layout !== "mobile" && explorerOpen;
    if (hidden) return null;
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-11 shrink-0 sm:size-(--control-height-sm)"
        aria-label="Show explorer"
        title="Show explorer"
        onClick={context.openExplorer}
      >
        <PanelLeft aria-hidden="true" />
      </Button>
    );
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn("size-11 shrink-0 sm:size-(--control-height-sm)")}
      aria-label={context.inspectorVisible ? "Hide inspector" : "Show inspector"}
      aria-pressed={context.inspectorVisible}
      title="Inspector"
      onClick={context.toggleInspector}
    >
      <PanelRight aria-hidden="true" />
    </Button>
  );
}
