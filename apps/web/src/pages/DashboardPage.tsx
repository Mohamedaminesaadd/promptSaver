import { Activity, ArrowRight, Command, History, Palette, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { DESTINATIONS } from "@/app/navigation";
import { EmptyState } from "@/components/common/EmptyState";
import { KeyboardShortcut } from "@/components/common/KeyboardShortcut";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SHORTCUTS } from "@/lib/shortcuts";
import { useOverlayStore } from "@/stores/overlay-store";

export function DashboardPage() {
  const openOverlay = useOverlayStore((state) => state.open);
  const { dashboard } = DESTINATIONS;

  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={dashboard.label}
        description={dashboard.description}
        icon={dashboard.icon}
      />

      <Panel title="Getting started" description="Everything here works today.">
        <ol className="flex flex-col divide-y">
          <GettingStartedStep
            icon={Activity}
            title="Check the backend"
            description="See the API, database, migrations and vault directory, live."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to={DESTINATIONS.system.path}>
                  Open status
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            }
          />
          <GettingStartedStep
            icon={Palette}
            title="Choose an appearance"
            description="Light, dark, or follow your system."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to={DESTINATIONS.settings.path}>
                  Open settings
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            }
          />
          <GettingStartedStep
            icon={Command}
            title="Move around with the keyboard"
            description={
              <>
                Press <KeyboardShortcut shortcut={SHORTCUTS.commandPalette} /> for the command
                palette.
              </>
            }
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  openOverlay("command-palette");
                }}
              >
                Open palette
              </Button>
            }
          />
        </ol>
      </Panel>

      <EmptyState
        icon={History}
        badge={<Badge variant="outline">Arrives in Phase 8</Badge>}
        title="No activity yet"
        description="Recent notes, favorites and activity will appear here once the vault holds your files. Every figure will be computed from your own records."
      />
    </div>
  );
}

interface GettingStartedStepProps {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  action: ReactNode;
}

function GettingStartedStep({ icon: Icon, title, description, action }: GettingStartedStepProps) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-1 last:pb-0 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-muted text-muted-foreground"
          aria-hidden="true"
        >
          <Icon className="size-4.5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-label text-foreground">{title}</h3>
          <p className="text-body-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="shrink-0 pl-12 sm:pl-0">{action}</div>
    </li>
  );
}
