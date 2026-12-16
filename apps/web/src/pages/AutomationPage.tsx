import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";

export function AutomationPage() {
  const { automation } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={automation.label}
        description={automation.description}
        icon={automation.icon}
      />
      <PlannedFeature
        phase={automation.availableInPhase}
        icon={automation.icon}
        title="No workflows yet"
        description="Workflows are built from registered nodes with schemas. Nothing runs arbitrary code, and actions that write or delete ask for your approval."
        capabilities={[
          "Visual canvas with node palette",
          "Schedule, webhook and vault triggers",
          "Run history with per-node logs",
          "Retry from a failed node",
        ]}
      />
    </div>
  );
}
