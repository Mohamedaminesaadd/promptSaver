import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface MenuEntry {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  /** Draw a separator above this entry. */
  separated?: boolean;
}

/** Right-click menu around a row; the same entries as the row's “More” button. */
export function ItemContextMenu({
  entries,
  children,
}: {
  entries: readonly MenuEntry[];
  children: ReactNode;
}) {
  if (entries.length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry) => (
          <Fragment key={entry.label}>
            {entry.separated && <ContextMenuSeparator />}
            <ContextMenuItem
              variant={entry.destructive ? "destructive" : "default"}
              onSelect={entry.onSelect}
            >
              <entry.icon aria-hidden="true" />
              {entry.label}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The keyboard and touch way to the same actions. Shown on hover, focus and touch. */
export function ItemMenuButton({
  entries,
  label,
  className,
}: {
  entries: readonly MenuEntry[];
  label: string;
  className?: string;
}) {
  if (entries.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className={cn(
            "size-9 shrink-0 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 md:size-7 [@media(hover:none)]:opacity-100",
            className,
          )}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {entries.map((entry) => (
          <Fragment key={entry.label}>
            {entry.separated && <DropdownMenuSeparator />}
            <DropdownMenuItem
              variant={entry.destructive ? "destructive" : "default"}
              onSelect={entry.onSelect}
            >
              <entry.icon aria-hidden="true" />
              {entry.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
