import { PRIMARY_NAVIGATION, SECONDARY_NAVIGATION } from "@/app/navigation";
import { Logo } from "@/components/common/Logo";
import { ThemeSelector } from "@/components/common/ThemeSelector";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MEDIA, useMediaQuery } from "@/hooks/useMediaQuery";
import { useOverlay, useOverlayStore } from "@/stores/overlay-store";

import { NavItem } from "./NavItem";

/**
 * Full navigation with labels: a bottom sheet on mobile ("More"), a side sheet on tablet
 * (from the rail). Closes when a destination is chosen.
 */
export function NavigationSheet() {
  const sheet = useOverlay("navigation");
  const close = useOverlayStore((state) => state.close);
  const isTablet = useMediaQuery(MEDIA.tablet);
  const onNavigate = () => {
    close("navigation");
  };

  return (
    <Sheet {...sheet}>
      <SheetContent side={isTablet ? "left" : "bottom"} data-slot="navigation-sheet">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2.5">
            <Logo />
            Navigation
          </SheetTitle>
          <SheetDescription className="sr-only">All PromptOS sections</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <nav aria-label="All sections">
            <ul className="flex flex-col gap-0.5">
              {[...PRIMARY_NAVIGATION, ...SECONDARY_NAVIGATION].map((destination) => (
                <li key={destination.id}>
                  <NavItem destination={destination} variant="sheet" onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </nav>
        </SheetBody>
        <SheetFooter>
          <p className="px-1 text-caption font-medium text-muted-foreground">Theme</p>
          <ThemeSelector />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
