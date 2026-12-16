import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Link } from "react-router";

import { PRIMARY_NAVIGATION, SECONDARY_NAVIGATION } from "@/app/navigation";
import { Logo } from "@/components/common/Logo";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useLayoutStore } from "@/stores/layout-store";

import { AccountMenu } from "./AccountMenu";
import { NavItem } from "./NavItem";

/** Desktop navigation (≥ 1024 px). Collapses to icons; the choice is remembered. */
export function Sidebar({ className }: { className?: string }) {
  const collapsed = useLayoutStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useLayoutStore((state) => state.toggleSidebar);
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";

  const toggle = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
          aria-controls="app-sidebar"
          onClick={toggleSidebar}
          // aria-expanded describes the sidebar here, not an open menu: no pressed look.
          className="text-muted-foreground hover:text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-accent"
        >
          <ToggleIcon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side={collapsed ? "right" : "bottom"}>{toggleLabel}</TooltipContent>
    </Tooltip>
  );

  return (
    <aside
      id="app-sidebar"
      aria-label="Sidebar"
      data-slot="sidebar"
      data-collapsed={collapsed}
      className={cn(
        "shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-(--duration-normal) ease-standard",
        collapsed ? "w-(--layout-sidebar-collapsed-width)" : "w-(--layout-sidebar-width)",
        className,
      )}
    >
      {/* The column spans the page; its content stays in view while the page scrolls. */}
      <div className="sticky top-0 flex h-dvh w-full flex-col overflow-hidden">
        {/* Toolbar row: the toggle keeps its place (top) in both states. */}
        <div
          className={cn(
            "flex h-(--layout-topbar-height) shrink-0 items-center",
            collapsed ? "justify-center" : "justify-between pr-3 pl-5",
          )}
        >
          {!collapsed && (
            <Link to="/" aria-label="PromptOS, go to dashboard" className="rounded-md">
              <Logo withWordmark />
            </Link>
          )}
          {toggle}
        </div>

        <nav
          aria-label="Main"
          className="flex min-h-0 flex-1 flex-col justify-between gap-6 overflow-x-hidden overflow-y-auto px-3 py-3"
        >
          <ul className="flex flex-col gap-0.5">
            {PRIMARY_NAVIGATION.map((destination) => (
              <li key={destination.id}>
                <NavItem destination={destination} variant="sidebar" collapsed={collapsed} />
              </li>
            ))}
          </ul>
          <ul className="flex flex-col gap-0.5">
            {SECONDARY_NAVIGATION.map((destination) => (
              <li key={destination.id}>
                <NavItem destination={destination} variant="sidebar" collapsed={collapsed} />
              </li>
            ))}
          </ul>
        </nav>

        <div
          className={cn(
            "flex shrink-0 border-t border-sidebar-border p-3",
            collapsed && "justify-center",
          )}
        >
          <AccountMenu
            variant="row"
            collapsed={collapsed}
            className={collapsed ? undefined : "w-full"}
          />
        </div>
      </div>
    </aside>
  );
}
