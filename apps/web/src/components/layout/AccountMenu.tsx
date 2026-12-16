import { ChevronsUpDown, CircleUserRound } from "lucide-react";
import { Link } from "react-router";

import { DESTINATIONS } from "@/app/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { ThemeRadioItems } from "./ThemeMenu";

interface AccountMenuProps {
  /** `icon` for the TopBar, `row` for the sidebar footer. */
  variant?: "icon" | "row";
  /** Sidebar collapsed: the row shrinks to its icon. */
  collapsed?: boolean;
  className?: string;
}

/**
 * Account area. Sign-in arrives with auth in Phase 3, so the menu states that plainly and
 * offers only actions that work today: settings, system status and theme.
 */
export function AccountMenu({ variant = "icon", collapsed = false, className }: AccountMenuProps) {
  const trigger =
    variant === "row" && !collapsed ? (
      <button
        type="button"
        className={cn(
          "flex h-11 w-full min-w-0 cursor-pointer items-center gap-3 rounded-md px-2 text-left transition-colors duration-(--duration-fast) ease-standard hover:bg-sidebar-accent/70 data-[state=open]:bg-sidebar-accent",
          className,
        )}
      >
        <CircleUserRound className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-label text-foreground">Local workspace</span>
          <span className="truncate text-caption text-muted-foreground">Not signed in</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    ) : (
      <Button variant="ghost" size="icon" className={className} aria-label="Account">
        <CircleUserRound className="size-5" aria-hidden="true" />
      </Button>
    );

  return (
    <DropdownMenu>
      {collapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">Account</TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      )}
      <DropdownMenuContent
        className="w-60"
        side={variant === "row" ? "top" : "bottom"}
        align={variant === "row" ? "start" : "end"}
      >
        <div className="px-2 pt-2 pb-1.5">
          <p className="text-label text-foreground">Not signed in</p>
          <p className="text-caption text-muted-foreground">Accounts arrive in Phase 3.</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {[DESTINATIONS.settings, DESTINATIONS.system].map(({ id, path, label, icon: Icon }) => (
            <DropdownMenuItem key={id} asChild>
              <Link to={path}>
                <Icon aria-hidden="true" />
                {label}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <ThemeRadioItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
