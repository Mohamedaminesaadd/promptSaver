import { Link } from "react-router";

import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";
import { Button } from "@/components/ui/button";

export function AssistantPage() {
  const { assistant } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={assistant.label}
        description={assistant.description}
        icon={assistant.icon}
      />
      <PlannedFeature
        phase={assistant.availableInPhase}
        icon={assistant.icon}
        title="No AI provider configured"
        description="You will connect Anthropic, OpenAI, Google or a local Ollama model. Keys stay on the server, and notes are only sent when you choose them as context."
        capabilities={[
          "Streaming chat with history",
          "Context from notes you pick",
          "Prompt analysis and improvement",
          "Agent tools with approval",
        ]}
        primaryAction={
          <Button asChild variant="outline">
            <Link to={`${DESTINATIONS.settings.path}?tab=about`}>View upcoming settings</Link>
          </Button>
        }
      />
    </div>
  );
}
