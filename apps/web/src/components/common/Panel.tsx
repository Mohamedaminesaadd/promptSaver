import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PanelProps {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Heading level of the title (h2 for a page section, h3 when nested). */
  headingLevel?: 2 | 3;
  /** Remove the body padding, for lists that run edge to edge. */
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A titled section surface: header (title, description, actions), body and footer. */
export function Panel({
  title,
  description,
  actions,
  footer,
  headingLevel = 2,
  flush = false,
  className,
  children,
}: PanelProps) {
  const headingId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const hasHeader = Boolean(title ?? description ?? actions);

  return (
    <section
      data-slot="panel"
      aria-labelledby={title ? headingId : undefined}
      className={cn("flex flex-col rounded-lg border bg-card text-card-foreground", className)}
    >
      {hasHeader && (
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && (
              <Heading id={headingId} className="text-h4 text-foreground">
                {title}
              </Heading>
            )}
            {description && <p className="text-body-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {children !== undefined && (
        <div className={cn(flush ? "pb-2" : "px-5 pb-5", !hasHeader && !flush && "pt-5")}>
          {children}
        </div>
      )}
      {footer && (
        <div className="flex items-center gap-2 border-t px-5 py-3 text-body-sm text-muted-foreground">
          {footer}
        </div>
      )}
    </section>
  );
}
