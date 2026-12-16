import { useQueryClient } from "@tanstack/react-query";
import { Activity, Gauge, RefreshCw, Server, Tag } from "lucide-react";

import { DESTINATIONS } from "@/app/navigation";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { StatCard } from "@/components/common/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ReadinessReport } from "@/types/api";

import { systemKeys, useHealthQuery, useReadinessQuery, type HealthSnapshot } from "../api";
import { ReadinessCheckList } from "./ReadinessCheckList";

const timeFormatter = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

export function SystemStatus() {
  const queryClient = useQueryClient();
  const health = useHealthQuery();
  const readiness = useReadinessQuery();
  const refreshing = health.isFetching || readiness.isFetching;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: systemKeys.all });
  };

  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader
        title={DESTINATIONS.system.label}
        description={DESTINATIONS.system.description}
        icon={Activity}
        actions={
          <Button variant="outline" onClick={refresh} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {health.isError ? (
        <ErrorState
          title="Cannot reach the PromptOS API"
          error={health.error}
          description="The backend did not answer the liveness check. Make sure the API is running (`make dev`)."
          onRetry={refresh}
        />
      ) : (
        <>
          <ApiStats snapshot={health.data} updatedAt={health.dataUpdatedAt} />
          <ReadinessPanel report={readiness.data} error={readiness.error} onRetry={refresh} />
        </>
      )}
    </div>
  );
}

function ApiStats({ snapshot, updatedAt }: { snapshot?: HealthSnapshot; updatedAt: number }) {
  if (!snapshot) {
    return (
      <div
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        role="status"
        aria-label="Loading API status"
      >
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-26 rounded-lg" />
        ))}
      </div>
    );
  }
  return (
    <section aria-label="API" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="API"
        icon={Server}
        value={<span className="text-success-subtle-foreground">Online</span>}
        description="FastAPI liveness check"
      />
      <StatCard
        label="Version"
        icon={Tag}
        value={<span className="font-mono">{snapshot.health.version}</span>}
        description={`Environment: ${snapshot.health.environment}`}
      />
      <StatCard
        label="Response time"
        icon={Gauge}
        value={`${String(snapshot.latencyMs)} ms`}
        description="Round trip from this browser"
      />
      <StatCard
        label="Last checked"
        icon={RefreshCw}
        value={timeFormatter.format(updatedAt)}
        description="Refreshes every 15 seconds"
      />
    </section>
  );
}

interface ReadinessPanelProps {
  report?: ReadinessReport;
  error: Error | null;
  onRetry: () => void;
}

function ReadinessPanel({ report, error, onRetry }: ReadinessPanelProps) {
  const failing = report?.checks.filter((check) => check.required && check.status === "fail");

  return (
    <Panel
      title="Readiness"
      description={
        report && failing && failing.length > 0
          ? `${String(failing.length)} required check${failing.length === 1 ? "" : "s"} failing`
          : "Database, extensions, migrations, vault, configuration and worker"
      }
      actions={
        report && (
          <Badge variant={report.status === "ready" ? "success" : "destructive"}>
            {report.status === "ready" ? "Ready" : "Not ready"}
          </Badge>
        )
      }
    >
      {report ? (
        <ReadinessCheckList checks={report.checks} />
      ) : error ? (
        <ErrorState title="Readiness check failed" error={error} onRetry={onRetry} />
      ) : (
        <div className="flex flex-col gap-3" role="status" aria-label="Loading readiness checks">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-11 w-full" />
          ))}
        </div>
      )}
    </Panel>
  );
}
