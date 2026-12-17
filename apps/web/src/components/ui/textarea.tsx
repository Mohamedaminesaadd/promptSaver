import type * as React from "react";

import { cn } from "@/lib/utils";

/** Multi-line text field, styled like `Input`. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-20 w-full min-w-0 rounded-md border border-input bg-surface px-3 py-2 text-body-lg text-foreground transition-[border-color,box-shadow] duration-(--duration-fast) ease-standard placeholder:text-muted-foreground focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive sm:text-body",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
