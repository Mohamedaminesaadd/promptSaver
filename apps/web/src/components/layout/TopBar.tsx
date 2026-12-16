import { Command, Search } from "lucide-react";
import { Link } from "react-router";

import { useRouteCrumbs } from "@/app/route-handle";
import { Breadcrumbs } from "@/components/common/Breadcrumbs";
import { KeyboardShortcut } from "@/components/common/KeyboardShortcut";
import { Logo } from "@/components/common/Logo";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getPlatform } from "@/lib/platform";
import { ariaKeyShortcuts, SHORTCUTS } from "@/lib/shortcuts";
import { useOverlayStore } from "@/stores/overlay-store";

import { AccountMenu } from "./AccountMenu";
import { ThemeMenu } from "./ThemeMenu";

interface TopBarProps {
  /** Receives the element where pages render <TopBarActions>. */
  actionsSlotRef: (element: HTMLElement | null) => void;
}

/** Compact bar: location, global search, page actions, command palette, theme, account. */
export function TopBar({ actionsSlotRef }: TopBarProps) {
  const crumbs = useRouteCrumbs();
  const openOverlay = useOverlayStore((state) => state.open);
  const platform = getPlatform();

  return (
    <header
      data-slot="topbar"
      className="sticky top-0 z-(--layer-sticky) shrink-0 border-b bg-background pt-[env(safe-area-inset-top)]"
    >
      <div className="flex h-(--layout-topbar-height) items-center gap-3 px-(--space-page-x)">
        <Link
          to="/"
          aria-label="PromptOS, go to dashboard"
          className="flex shrink-0 rounded-md sm:hidden"
        >
          <Logo withWordmark />
        </Link>
        <Breadcrumbs items={crumbs} className="hidden sm:block" />

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            onClick={() => {
              openOverlay("search");
            }}
            aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.search, platform)}
            className="hidden w-56 justify-start gap-2 bg-surface px-2.5 font-normal text-muted-foreground hover:text-foreground md:inline-flex lg:w-64"
          >
            <Search aria-hidden="true" />
            <span className="flex-1 text-left">Search…</span>
            <KeyboardShortcut shortcut={SHORTCUTS.search} platform={platform} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Search"
            aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.search, platform)}
            onClick={() => {
              openOverlay("search");
            }}
            className="md:hidden"
          >
            <Search className="size-5" aria-hidden="true" />
          </Button>

          <div
            ref={actionsSlotRef}
            data-slot="topbar-actions"
            className="flex items-center gap-1"
          />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Command palette"
                aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.commandPalette, platform)}
                onClick={() => {
                  openOverlay("command-palette");
                }}
                className="hidden sm:inline-flex"
              >
                <Command aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent className="pr-1">
              Command palette
              <KeyboardShortcut
                shortcut={SHORTCUTS.commandPalette}
                platform={platform}
                className="[&_kbd]:border-background/20 [&_kbd]:bg-transparent [&_kbd]:text-background"
              />
            </TooltipContent>
          </Tooltip>
          <ThemeMenu className="hidden sm:inline-flex" />
          <AccountMenu className="lg:hidden" />
        </div>
      </div>
    </header>
  );
}
