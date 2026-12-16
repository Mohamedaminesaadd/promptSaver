import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A loading placeholder. Decorative (hidden from assistive technology): give the loading
 * region itself an accessible label or `aria-busy`. Never stand in for real data.
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("animate-pulse rounded-sm bg-surface-muted", className)}
      {...props}
    />
  );
}

export { Skeleton };
