import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent whitespace-nowrap transition-[background-color,border-color,color,box-shadow,opacity] duration-(--duration-fast) ease-standard select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground shadow-raised hover:bg-primary-hover active:bg-primary-active",
        secondary: "bg-secondary text-secondary-foreground hover:bg-accent active:bg-accent/80",
        outline:
          "border-input bg-surface text-foreground hover:bg-accent aria-expanded:bg-accent active:bg-accent/80",
        ghost:
          "text-foreground hover:bg-accent aria-expanded:bg-accent data-[state=open]:bg-accent active:bg-accent/80",
        destructive:
          "bg-destructive text-destructive-foreground shadow-raised hover:bg-destructive-hover active:bg-destructive-active",
        link: "h-auto! rounded-sm px-0! text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-(--control-height-sm) px-3 text-label",
        md: "h-(--control-height-md) px-3.5 text-label",
        lg: "h-(--control-height-lg) px-5 text-label",
        "icon-sm": "size-(--control-height-sm) text-label",
        icon: "size-(--control-height-md) text-label",
        "icon-lg": "size-(--control-height-lg) text-label [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** Render the single child element (a link, for example) with button styling. */
    asChild?: boolean;
    /** Shows a spinner, sets `aria-busy` and blocks clicks. Ignored with `asChild`. */
    loading?: boolean;
  };

/**
 * Buttons. Icon-only sizes (`icon-sm`, `icon`, `icon-lg`) need an `aria-label`.
 */
function Button({
  className,
  variant = "primary",
  size = "md",
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);

  if (asChild) {
    return (
      <Slot.Root data-slot="button" data-variant={variant} className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-loading={loading || undefined}
      type="button"
      className={classes}
      disabled={disabled ?? loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export { Button, buttonVariants, type ButtonProps };
