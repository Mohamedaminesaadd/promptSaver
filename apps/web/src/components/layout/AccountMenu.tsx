import { ChevronsUpDown, CircleUserRound, LogOut } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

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
import { describeAuthError, useOptionalSession, useSignOut } from "@/features/auth";
import { cn } from "@/lib/utils";

import { ThemeRadioItems } from "./ThemeMenu";

interface AccountMenuProps {
  /** `icon` for the TopBar, `row` for the sidebar footer. */
  variant?: "icon" | "row";
  /** Sidebar collapsed: the row shrinks to its icon. */
  collapsed?: boolean;
  className?: string;
}

const ROLE_LABEL = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

/** Account area: who is signed in, to which vault, links, theme and sign-out. */
export function AccountMenu({ variant = "icon", collapsed = false, className }: AccountMenuProps) {
  const session = useOptionalSession();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState(false);
  const name = session?.user.display_name ?? "Not signed in";
  const detail = session
    ? session.vault
      ? `${session.vault.name} · ${ROLE_LABEL[session.vault.role]}`
      : session.user.email
    : "Local workspace";

  const handleSignOut = () => {
    setSigningOut(true);
    signOut().catch((error: unknown) => {
      setSigningOut(false);
      const problem = describeAuthError(error);
      toast.error(problem.title, { description: problem.description });
    });
  };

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
          <span className="truncate text-label text-foreground">{name}</span>
          <span className="truncate text-caption text-muted-foreground">{detail}</span>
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
        <div className="flex flex-col gap-0.5 px-2 pt-2 pb-1.5">
          <p className="truncate text-label text-foreground">{name}</p>
          {session && (
            <p className="truncate text-caption text-muted-foreground">{session.user.email}</p>
          )}
          {session?.vault && (
            <p className="truncate text-caption text-muted-foreground">
              {session.vault.name} · {ROLE_LABEL[session.vault.role]}
            </p>
          )}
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
        {session && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={signingOut} onSelect={handleSignOut}>
              <LogOut aria-hidden="true" />
              {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
