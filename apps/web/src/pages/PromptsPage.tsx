import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";

export function PromptsPage() {
  const { prompts } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader title={prompts.label} description={prompts.description} icon={prompts.icon} />
      <PlannedFeature
        phase={prompts.availableInPhase}
        icon={prompts.icon}
        title="No prompts yet"
        description="Prompts are Markdown notes with variables. You will write them, fill in their variables and copy the result."
        capabilities={[
          "Variables from {{placeholders}}",
          "Live rendered preview",
          "Versions with diff and restore",
          "Favorites and usage history",
        ]}
      />
    </div>
  );
}
