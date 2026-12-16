import { Activity } from "lucide-react";
import { Link } from "react-router";

import { DESTINATIONS } from "@/app/navigation";
import { PageHeader } from "@/components/common/PageHeader";
import { PlannedFeature } from "@/components/common/PlannedFeature";
import { Button } from "@/components/ui/button";

export function VaultPage() {
  const { vault } = DESTINATIONS;
  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader title={vault.label} description={vault.description} icon={vault.icon} />
      <PlannedFeature
        phase={vault.availableInPhase}
        icon={vault.icon}
        title="Your vault is not connected yet"
        description="Notes are plain Markdown files on disk, editable here and in Obsidian. The storage and index arrive in Phase 3; the explorer and editor in Phase 4."
        capabilities={[
          "Folder explorer with drag and drop",
          "Markdown editor with live preview",
          "Autosave with conflict protection",
          "Properties, tags and backlinks",
        ]}
        primaryAction={
          <Button asChild variant="outline">
            <Link to={DESTINATIONS.system.path}>
              <Activity aria-hidden="true" />
              Check the vault directory
            </Link>
          </Button>
        }
      />
    </div>
  );
}
