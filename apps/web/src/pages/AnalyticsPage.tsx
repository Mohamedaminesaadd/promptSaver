import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";

export function AnalyticsPage() {
  const { analytics } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={analytics.label}
        description={analytics.description}
        icon={analytics.icon}
      />
      <PlannedFeature
        phase={analytics.availableInPhase}
        icon={analytics.icon}
        title="No data to analyze yet"
        description="Charts are computed from your notes, prompts, AI usage and automations. With no records yet, there is nothing to show, and PromptOS never fills the gap with sample numbers."
        capabilities={[
          "Notes and prompts over time",
          "Top prompts, tags and collections",
          "AI tokens and cost, when priced",
          "Date ranges and drill-down",
        ]}
      />
    </div>
  );
}
