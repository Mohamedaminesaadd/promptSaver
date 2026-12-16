import { useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

interface FloatingToolbarProps extends ComponentProps<"div"> {
  /** Required: describes what the actions apply to, e.g. "Selection formatting". */
  "aria-label": string;
  /** `bottom` pins the toolbar above the bottom edge (and the mobile tab bar). */
  placement?: "inline" | "bottom";
}

const FOCUSABLE = "button:not([disabled]), [role='button']:not([aria-disabled='true'])";

function toolbarItems(toolbar: HTMLElement) {
  return Array.from(toolbar.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/** Roving tabindex: only `current` is in the tab order. */
function setTabStop(items: HTMLElement[], current: HTMLElement | undefined) {
  for (const item of items) item.tabIndex = item === current ? 0 : -1;
}

/**
 * A translucent toolbar for contextual actions (selection formatting, bulk actions).
 * One tab stop; arrow keys, Home and End move between its buttons (WAI-ARIA toolbar).
 */
export function FloatingToolbar({
  placement = "inline",
  className,
  onKeyDown,
  onFocus,
  ref,
  ...props
}: FloatingToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  // Keep exactly one tab stop as buttons come and go.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const update = () => {
      const items = toolbarItems(toolbar);
      setTabStop(items, items.find((item) => item.tabIndex === 0) ?? items[0]);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(toolbar, { childList: true, subtree: true, attributeFilter: ["disabled"] });
    return () => {
      observer.disconnect();
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const items = toolbarItems(event.currentTarget);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index === -1) return;
    const target = {
      ArrowRight: items[(index + 1) % items.length],
      ArrowLeft: items[(index - 1 + items.length) % items.length],
      Home: items[0],
      End: items[items.length - 1],
    }[event.key];
    if (target) {
      event.preventDefault();
      setTabStop(items, target);
      target.focus();
    }
  };

  return (
    <div
      role="toolbar"
      aria-orientation="horizontal"
      data-slot="floating-toolbar"
      data-placement={placement}
      ref={(node) => {
        toolbarRef.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
      }}
      onKeyDown={handleKeyDown}
      onFocus={(event) => {
        onFocus?.(event);
        const items = toolbarItems(event.currentTarget);
        if (items.includes(event.target)) setTabStop(items, event.target);
      }}
      className={cn(
        "flex w-fit items-center gap-0.5 rounded-lg border p-1 shadow-floating glass-floating",
        placement === "bottom" &&
          "fixed bottom-[calc(var(--space-page-y)+env(safe-area-inset-bottom))] left-1/2 z-(--layer-nav) -translate-x-1/2 max-sm:bottom-[calc(var(--layout-bottomnav-height)+env(safe-area-inset-bottom)+--spacing(3))]",
        className,
      )}
      {...props}
    />
  );
}

export function FloatingToolbarSeparator({ className }: { className?: string }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className={cn("mx-1 h-5 w-px bg-border", className)}
    />
  );
}
