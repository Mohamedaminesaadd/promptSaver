import { useEffect, useRef, useState } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";

import { useCoreCommands } from "@/app/commands";
import { useRouteCrumbs, useRouteOptions } from "@/app/route-handle";
import { BottomNav } from "@/components/layout/BottomNav";
import { NavigationSheet } from "@/components/layout/NavigationSheet";
import { Rail } from "@/components/layout/Rail";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { TopBarActionsContext } from "@/components/layout/top-bar-actions-context";
import { Toaster } from "@/components/ui/sonner";
import { CommandPalette } from "@/features/command-palette";
import { SearchDialog } from "@/features/search";
import { useNewNoteShortcut } from "@/features/vault";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useHotkey } from "@/hooks/useHotkey";
import { useVirtualKeyboardOpen } from "@/hooks/useVirtualKeyboardOpen";
import { SHORTCUTS } from "@/lib/shortcuts";
import { useOverlayStore } from "@/stores/overlay-store";

/**
 * Application chrome. Desktop (≥ 1024 px): Sidebar. Tablet (640–1023 px): Rail.
 * Mobile (< 640 px): BottomNav. The TopBar, overlays and toasts are shared.
 */
export function AppShell() {
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const toggleOverlay = useOverlayStore((state) => state.toggle);
  const openOverlay = useOverlayStore((state) => state.open);
  const keyboardOpen = useVirtualKeyboardOpen();
  const crumbs = useRouteCrumbs();
  const { layout, ownTitle } = useRouteOptions();

  useCoreCommands();
  useNewNoteShortcut();
  useDocumentTitle(crumbs.at(-1)?.label, !ownTitle);
  useHotkey(SHORTCUTS.commandPalette, () => {
    toggleOverlay("command-palette");
  });
  useHotkey(SHORTCUTS.search, () => {
    openOverlay("search");
  });
  const mainRef = useFocusMainOnNavigation();

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--layer-toast) focus:rounded-md focus:bg-surface-elevated focus:px-3 focus:py-2 focus:text-label focus:shadow-floating"
      >
        Skip to content
      </a>

      <Sidebar className="hidden lg:flex" />
      <Rail className="hidden sm:flex lg:hidden" />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar actionsSlotRef={setActionsSlot} />
        <TopBarActionsContext value={actionsSlot}>
          <main
            id="main"
            ref={mainRef}
            tabIndex={-1}
            className="flex-1 pb-[calc(var(--layout-bottomnav-height)+env(safe-area-inset-bottom))] outline-none sm:pb-0"
          >
            {layout === "workspace" ? (
              // Full-bleed panes that fill the viewport below the TopBar (and above the
              // BottomNav on phones); the panes scroll on their own. The 1px terms are the
              // TopBar's bottom border and the BottomNav's top border.
              <div className="h-[calc(100dvh-var(--layout-topbar-height)-1px-env(safe-area-inset-top)-var(--layout-bottomnav-height)-1px-env(safe-area-inset-bottom))] sm:h-[calc(100dvh-var(--layout-topbar-height)-1px-env(safe-area-inset-top))]">
                <Outlet />
              </div>
            ) : (
              <div className="mx-auto w-full max-w-(--layout-content-max) px-(--space-page-x) py-(--space-page-y)">
                <Outlet />
              </div>
            )}
          </main>
        </TopBarActionsContext>
      </div>

      <BottomNav className="sm:hidden" hidden={keyboardOpen} />
      <NavigationSheet />
      <CommandPalette />
      <SearchDialog />
      <Toaster
        mobileOffset={{
          bottom: "calc(var(--layout-bottomnav-height) + env(safe-area-inset-bottom) + 0.75rem)",
        }}
      />
      <ScrollRestoration />
    </div>
  );
}

/**
 * After client-side navigation, move focus to <main> so keyboard and screen-reader users
 * start at the new page (not on the link they activated). Skipped on first load.
 */
function useFocusMainOnNavigation() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);
  return mainRef;
}
