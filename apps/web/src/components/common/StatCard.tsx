import { ArrowDownRight, ArrowRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface StatTrend {
  direction: "up" | "down" | "flat";
  /** Pre-formatted change, e.g. "12%" or "3 notes". */
  value: string;
  /** Whether the change is good news. Decides the color, not the arrow. */
  sentiment?: "positive" | "negative" | "neutral";
  /** Comparison period, e.g. "vs last week". */
  label?: string;
}

interface StatCardProps {
  label: string;
  /** The real value to show. StatCard never computes or invents numbers. */
  value: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  trend?: StatTrend;
  className?: string;
}

const TREND_ICON = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight } as const;
const TREND_WORD = { up: "Up", down: "Down", flat: "Unchanged" } as const;
const SENTIMENT_CLASS = {
  positive: "text-success-subtle-foreground bg-success-subtle",
  negative: "text-destructive-subtle-foreground bg-destructive-subtle",
  neutral: "text-secondary-foreground bg-secondary",
} as const;

/** One labelled figure with optional context and trend. Data comes in through props. */
export function StatCard({
  label,
  value,
  description,
  icon: Icon,
  trend,
  className,
}: StatCardProps) {
  const TrendIcon = trend ? TREND_ICON[trend.direction] : null;
  return (
    <Card size="compact" className={cn("gap-2", className)} data-slot="stat-card">
      <div className="flex items-center justify-between gap-3 px-(--card-padding)">
        <p className="text-label text-muted-foreground">{label}</p>
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden="true" />}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-(--card-padding)">
        <p className="text-h2 text-foreground tabular-nums">{value}</p>
        {trend && TrendIcon && (
          <p
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 text-caption font-medium",
              SENTIMENT_CLASS[trend.sentiment ?? "neutral"],
            )}
          >
            <TrendIcon className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{TREND_WORD[trend.direction]} </span>
            {trend.value}
            {trend.label && <span className="sr-only"> {trend.label}</span>}
          </p>
        )}
      </div>
      {(description ?? trend?.label) && (
        <p className="px-(--card-padding) text-body-sm text-muted-foreground">
          {description ?? trend?.label}
        </p>
      )}
    </Card>
  );
}
