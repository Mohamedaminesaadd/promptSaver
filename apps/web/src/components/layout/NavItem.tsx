import { NavLink, useLocation } from "react-router";

import { isDestinationActive, type Destination } from "@/app/navigation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface NavItemProps {
  destination: Destination;
  /** `sidebar` (icon + label), `rail` (icon, label in a tooltip), `sheet` (large rows). */
  variant: "sidebar" | "rail" | "sheet";
  /** Sidebar only: icon-only mode with a tooltip. */
  collapsed?: boolean;
  onNavigate?: () => void;
}

const BASE =
  "group/nav-item flex items-center rounded-md text-label transition-[background-color,color] duration-(--duration-fast) ease-standard";

const VARIANT_CLASS = {
  sidebar: "h-(--control-height-md) gap-3 px-2.5",
  rail: "size-(--touch-target) justify-center",
  sheet: "min-h-(--touch-target) gap-3.5 px-3 text-body-lg font-medium",
} as const;

/** The sheet sits on a popover surface, so it uses the general accent, not the sidebar's. */
const ACTIVE_CLASS = {
  sidebar: {
    active: "bg-sidebar-accent text-sidebar-accent-foreground",
    idle: "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-foreground",
  },
  sheet: {
    active: "bg-accent text-accent-foreground",
    idle: "text-muted-foreground hover:bg-accent hover:text-foreground",
  },
} as const;

/**
 * One navigation link. NavLink sets `aria-current="page"` on the active destination.
 * Classes are computed here as a string: under `TooltipTrigger asChild`, Radix's Slot
 * would turn a className *function* into text.
 */
export function NavItem({ destination, variant, collapsed = false, onNavigate }: NavItemProps) {
  const { path, label, icon: Icon } = destination;
  const { pathname } = useLocation();
  const isActive = isDestinationActive(destination, pathname);
  const iconOnly = variant === "rail" || collapsed;

  const link = (
    <NavLink
      to={path}
      end={path === "/"}
      onClick={onNavigate}
      data-slot="nav-item"
      data-active={isActive || undefined}
      className={cn(
        BASE,
        VARIANT_CLASS[variant],
        collapsed && variant === "sidebar" && "justify-center px-0",
        ACTIVE_CLASS[variant === "sheet" ? "sheet" : "sidebar"][isActive ? "active" : "idle"],
      )}
    >
      <Icon
        className={cn(
          "shrink-0",
          variant === "rail" ? "size-5" : "size-[1.125rem]",
          isActive ? "text-primary" : "text-muted-foreground group-hover/nav-item:text-foreground",
        )}
        aria-hidden="true"
      />
      <span className={cn("truncate", iconOnly && "sr-only")}>{label}</span>
    </NavLink>
  );

  if (!iconOnly) return link;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
