import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const cardVariants = cva(
  "group/card flex flex-col gap-(--card-gap) rounded-lg border bg-card py-(--card-padding) text-card-foreground [--card-gap:--spacing(4)] [--card-padding:--spacing(5)]",
  {
    variants: {
      variant: {
        default: "",
        elevated: "border-transparent bg-surface-elevated shadow-floating",
        interactive:
          "cursor-pointer transition-[background-color,border-color,box-shadow] duration-(--duration-fast) ease-standard hover:border-input hover:shadow-raised active:bg-accent/40",
      },
      size: {
        default: "",
        compact: "[--card-gap:--spacing(3)] [--card-padding:--spacing(3.5)]",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type CardProps = React.ComponentProps<"div"> &
  VariantProps<typeof cardVariants> & {
    /** Render the single child (for example a link, for interactive cards) as the card. */
    asChild?: boolean;
  };

function Card({ className, variant, size, asChild = false, ...props }: CardProps) {
  const Comp = asChild ? Slot.Root : "div";
  return (
    <Comp
      data-slot="card"
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      className={cn(cardVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "grid auto-rows-min items-start gap-1 px-(--card-padding) has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        className,
      )}
      {...props}
    />
  );
}

type HeadingTag = "h2" | "h3" | "h4" | "div";

function CardTitle({
  className,
  as: Tag = "div",
  ...props
}: React.ComponentProps<"div"> & { as?: HeadingTag }) {
  return (
    <Tag
      data-slot="card-title"
      className={cn("text-h4 text-foreground group-data-[size=compact]/card:text-label", className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-body-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="card-content" className={cn("px-(--card-padding)", className)} {...props} />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center gap-2 border-t px-(--card-padding) pt-(--card-padding)",
        className,
      )}
      {...props}
    />
  );
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
  cardVariants,
};
