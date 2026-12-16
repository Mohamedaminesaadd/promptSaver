import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { CheckStatus } from "@/types/api";

const STATUS_STYLE: Record<
  CheckStatus,
  { label: string; icon: LucideIcon; variant: "success" | "warning" | "destructive" | "neutral" }
> = {
  ok: { label: "OK", icon: CircleCheck, variant: "success" },
  warn: { label: "Warning", icon: TriangleAlert, variant: "warning" },
  fail: { label: "Failed", icon: CircleX, variant: "destructive" },
  not_initialized: { label: "Not initialized", icon: CircleDashed, variant: "neutral" },
};

export function StatusBadge({ status }: { status: CheckStatus }) {
  const { label, icon: Icon, variant } = STATUS_STYLE[status];
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
