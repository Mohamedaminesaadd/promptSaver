import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CheckStatus } from "@/types/api";

const STATUS_STYLE: Record<CheckStatus, { label: string; icon: LucideIcon; className: string }> = {
  ok: {
    label: "OK",
    icon: CircleCheck,
    className: "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  },
  warn: {
    label: "Warning",
    icon: TriangleAlert,
    className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  fail: {
    label: "Failed",
    icon: CircleX,
    className: "border-red-600/30 bg-red-600/10 text-red-700 dark:text-red-400",
  },
  not_initialized: {
    label: "Not initialized",
    icon: CircleDashed,
    className: "border-border bg-muted text-muted-foreground",
  },
};

export function StatusBadge({ status }: { status: CheckStatus }) {
  const { label, icon: Icon, className } = STATUS_STYLE[status];
  return (
    <Badge variant="outline" className={cn("gap-1", className)}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
