import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Breadcrumbs, type Crumb } from "@/components/common/Breadcrumbs";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  /** In-page trail, for pages nested deeper than the top bar shows. */
  breadcrumbs?: readonly Crumb[];
  /** Buttons for page-level actions. They wrap below the title on small screens. */
  actions?: ReactNode;
  /** Small facts about the page (badges, counts, dates), shown under the description. */
  meta?: ReactNode;
  className?: string;
}

/** The page's single <h1>, with its description, actions and optional metadata. */
export function PageHeader({
  title,
  description,
  icon: Icon,
  breadcrumbs,
  actions,
  meta,
  className,
}: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cn("flex flex-col gap-4", className)}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {Icon && (
            <div
              className="hidden size-11 shrink-0 items-center justify-center rounded-md border bg-surface text-muted-foreground sm:flex"
              aria-hidden="true"
            >
              <Icon className="size-5" />
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-h1 text-balance text-foreground">{title}</h1>
            {description && (
              <p className="max-w-(--layout-reading-max) text-body-lg text-pretty text-muted-foreground">
                {description}
              </p>
            )}
            {meta && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
                {meta}
              </div>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
