import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="space-y-6">
      <PageHeader
        title="System status"
        description="Live connectivity between this app, the PromptOS API and its dependencies."
        actions={
          <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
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
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <ApiCard snapshot={health.data} updatedAt={health.dataUpdatedAt} />
          <ReadinessCard report={readiness.data} error={readiness.error} onRetry={refresh} />
        </div>
      )}
    </div>
  );
}

function ApiCard({ snapshot, updatedAt }: { snapshot?: HealthSnapshot; updatedAt: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>API</CardTitle>
        <CardDescription>Liveness of the FastAPI service</CardDescription>
      </CardHeader>
      <CardContent>
        {snapshot ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="font-medium text-emerald-700 dark:text-emerald-400">Online</dd>
            <dt className="text-muted-foreground">Version</dt>
            <dd className="font-mono">{snapshot.health.version}</dd>
            <dt className="text-muted-foreground">Environment</dt>
            <dd>{snapshot.health.environment}</dd>
            <dt className="text-muted-foreground">Response time</dt>
            <dd className="tabular-nums">{snapshot.latencyMs} ms</dd>
            <dt className="text-muted-foreground">Last checked</dt>
            <dd className="tabular-nums">{timeFormatter.format(updatedAt)}</dd>
          </dl>
        ) : (
          <div className="space-y-2" aria-label="Loading API status">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface ReadinessCardProps {
  report?: ReadinessReport;
  error: Error | null;
  onRetry: () => void;
}

function ReadinessCard({ report, error, onRetry }: ReadinessCardProps) {
  const failing = report?.checks.filter((check) => check.required && check.status === "fail");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Readiness
          {report && (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                report.status === "ready"
                  ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
                  : "bg-red-600/10 text-red-700 dark:text-red-400",
              )}
            >
              {report.status === "ready" ? "Ready" : "Not ready"}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          {report && failing && failing.length > 0
            ? `${String(failing.length)} required check${failing.length === 1 ? "" : "s"} failing`
            : "Database, migrations, vault and configuration"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {report ? (
          <ReadinessCheckList checks={report.checks} />
        ) : error ? (
          <ErrorState title="Readiness check failed" error={error} onRetry={onRetry} />
        ) : (
          <div className="space-y-3" aria-label="Loading readiness checks">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
