import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";

export function GraphPage() {
  const { graph } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader title={graph.label} description={graph.description} icon={graph.icon} />
      <PlannedFeature
        phase={graph.availableInPhase}
        icon={graph.icon}
        title="Nothing to connect yet"
        description="The graph is drawn from the real links and tags in your notes, so it stays empty until the vault holds files."
        capabilities={[
          "Global and per-note graphs",
          "Filters by tag, folder and type",
          "Orphans and unresolved links",
          "Layout computed off the main thread",
        ]}
      />
    </div>
  );
}
