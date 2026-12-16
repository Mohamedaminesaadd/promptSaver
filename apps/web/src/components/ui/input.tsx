import type * as React from "react";

import { cn } from "@/lib/utils";

/** Text field. 16 px text on small screens so mobile browsers do not zoom on focus. */
function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-(--control-height-md) w-full min-w-0 rounded-md border border-input bg-surface px-3 text-body-lg text-foreground transition-[border-color,box-shadow] duration-(--duration-fast) ease-standard placeholder:text-muted-foreground focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive sm:text-body",
        "file:mr-3 file:border-0 file:bg-transparent file:text-label file:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
