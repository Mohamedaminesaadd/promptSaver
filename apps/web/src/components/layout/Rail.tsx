import { PanelLeftOpen } from "lucide-react";
import { Link } from "react-router";

import { PRIMARY_NAVIGATION, SECONDARY_NAVIGATION } from "@/app/navigation";
import { Logo } from "@/components/common/Logo";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useOverlayStore } from "@/stores/overlay-store";

import { NavItem } from "./NavItem";

/** Tablet navigation (640–1023 px): icons with tooltips; labels open in a sheet. */
export function Rail({ className }: { className?: string }) {
  const openOverlay = useOverlayStore((state) => state.open);
  const sheetOpen = useOverlayStore((state) => state.active === "navigation");

  return (
    <aside
      aria-label="Navigation rail"
      data-slot="rail"
      className={cn(
        "w-(--layout-rail-width) shrink-0 border-r border-sidebar-border bg-sidebar pl-[env(safe-area-inset-left)]",
        className,
      )}
    >
      <div className="sticky top-0 flex h-dvh w-full flex-col items-center">
        <div className="flex h-(--layout-topbar-height) shrink-0 items-center justify-center">
          <Link to="/" aria-label="PromptOS, go to dashboard" className="rounded-md">
            <Logo />
          </Link>
        </div>

        <nav
          aria-label="Main"
          className="flex min-h-0 w-full flex-1 flex-col items-center justify-between gap-4 overflow-y-auto py-3"
        >
          <ul className="flex flex-col items-center gap-1">
            {PRIMARY_NAVIGATION.map((destination) => (
              <li key={destination.id}>
                <NavItem destination={destination} variant="rail" />
              </li>
            ))}
          </ul>
          <ul className="flex flex-col items-center gap-1">
            {SECONDARY_NAVIGATION.map((destination) => (
              <li key={destination.id}>
                <NavItem destination={destination} variant="rail" />
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex shrink-0 justify-center border-t border-sidebar-border py-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Show navigation with labels"
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                onClick={() => {
                  openOverlay("navigation");
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <PanelLeftOpen aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Show labels</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </aside>
  );
}
