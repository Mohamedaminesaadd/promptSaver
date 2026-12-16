import { Check, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { Badge } from "@/components/ui/badge";

interface PlannedFeatureProps {
  /** Roadmap phase that delivers the feature. */
  phase: number;
  title: string;
  description: ReactNode;
  icon: LucideIcon;
  /** What the phase delivers, taken from the roadmap. Never sample records. */
  capabilities?: readonly string[];
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
}

/**
 * Designed empty state for a section whose feature ships in a later phase. States the
 * phase, says what is coming and offers only actions that already work.
 */
export function PlannedFeature({
  phase,
  title,
  description,
  icon,
  capabilities,
  primaryAction,
  secondaryAction,
}: PlannedFeatureProps) {
  return (
    <EmptyState
      icon={icon}
      badge={<Badge variant="outline">Arrives in Phase {phase}</Badge>}
      title={title}
      description={
        <>
          <p>{description}</p>
          {capabilities && capabilities.length > 0 && (
            <ul
              className="mt-5 grid gap-2 text-left text-body-sm text-foreground sm:grid-cols-2"
              aria-label={`Planned for Phase ${String(phase)}`}
            >
              {capabilities.map((capability) => (
                <li key={capability} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{capability}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      }
      primaryAction={primaryAction}
      secondaryAction={secondaryAction}
    />
  );
}
