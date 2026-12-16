import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  title: string;
  /** What this place is for and what the user can do next. */
  description: ReactNode;
  icon?: LucideIcon;
  /** Custom artwork instead of the icon. Keep it decorative. */
  illustration?: ReactNode;
  /** A small label above the title, such as "Arrives in Phase 4". */
  badge?: ReactNode;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  /** Heading level of the title; match the page outline (h2 under the page h1). */
  headingLevel?: 2 | 3;
  /** `inline` drops the frame, for use inside a Panel or dialog. */
  variant?: "framed" | "inline";
  className?: string;
}

/**
 * Explains an empty place and the next step. Never fills the gap with sample records or
 * invented numbers.
 */
export function EmptyState({
  title,
  description,
  icon: Icon,
  illustration,
  badge,
  primaryAction,
  secondaryAction,
  headingLevel = 2,
  variant = "framed",
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center px-6 text-center",
        variant === "framed" ? "rounded-xl border border-dashed py-14 sm:py-20" : "py-10",
        className,
      )}
    >
      {illustration ??
        (Icon && (
          <div
            className="mb-5 flex size-12 items-center justify-center rounded-full bg-surface-muted text-muted-foreground"
            aria-hidden="true"
          >
            <Icon className="size-6" />
          </div>
        ))}
      {badge && <div className="mb-3">{badge}</div>}
      <Heading className="text-h3 text-balance text-foreground">{title}</Heading>
      <div className="mt-2 max-w-md text-body text-pretty text-muted-foreground">{description}</div>
      {(primaryAction ?? secondaryAction) && (
        <div className="mt-6 flex flex-col items-center gap-2 sm:flex-row">
          {primaryAction}
          {secondaryAction}
        </div>
      )}
    </section>
  );
}
