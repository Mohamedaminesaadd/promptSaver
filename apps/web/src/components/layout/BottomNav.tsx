import { Ellipsis } from "lucide-react";
import { NavLink, useLocation } from "react-router";

import { isDestinationActive, MOBILE_TABS } from "@/app/navigation";
import { cn } from "@/lib/utils";
import { useOverlayStore } from "@/stores/overlay-store";

const TAB_CLASS =
  "flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-md text-caption font-medium transition-colors duration-(--duration-fast) ease-standard";

/**
 * Mobile tab bar (< 640 px). Fixed above the safe area; steps aside while the on-screen
 * keyboard is open so it never covers the field being edited.
 */
export function BottomNav({ className, hidden = false }: { className?: string; hidden?: boolean }) {
  const { pathname } = useLocation();
  const openOverlay = useOverlayStore((state) => state.open);
  const moreOpen = useOverlayStore((state) => state.active === "navigation");
  const inTab = MOBILE_TABS.some((tab) => isDestinationActive(tab, pathname));
  const moreActive = moreOpen || !inTab;

  return (
    <nav
      aria-label="Main"
      data-slot="bottom-nav"
      data-hidden={hidden || undefined}
      inert={hidden || undefined}
      className={cn(
        "fixed inset-x-0 bottom-0 z-(--layer-nav) border-t glass-nav px-[max(--spacing(2),env(safe-area-inset-left))] pb-[env(safe-area-inset-bottom)] transition-transform duration-(--duration-normal) ease-standard data-hidden:translate-y-full",
        className,
      )}
    >
      <ul className="grid h-(--layout-bottomnav-height) grid-cols-5 gap-1 py-1.5">
        {MOBILE_TABS.map(({ id, path, shortLabel, icon: Icon }) => (
          <li key={id} className="min-w-0">
            <NavLink
              to={path}
              end={path === "/"}
              className={({ isActive }) =>
                cn(
                  TAB_CLASS,
                  isActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              <Icon className="size-[1.375rem]" aria-hidden="true" />
              <span className="max-w-full truncate">{shortLabel}</span>
            </NavLink>
          </li>
        ))}
        <li className="min-w-0">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            onClick={() => {
              openOverlay("navigation");
            }}
            className={cn(
              TAB_CLASS,
              "w-full cursor-pointer",
              moreActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Ellipsis className="size-[1.375rem]" aria-hidden="true" />
            <span>More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
