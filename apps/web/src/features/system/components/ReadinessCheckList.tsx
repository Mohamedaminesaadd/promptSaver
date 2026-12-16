import type { ReadinessCheck } from "@/types/api";

import { StatusBadge } from "./StatusBadge";

const CHECK_LABELS: Record<ReadinessCheck["name"], string> = {
  database: "Database",
  extensions: "PostgreSQL extensions",
  migrations: "Migrations",
  vault: "Vault directory",
  configuration: "Configuration",
  worker: "Background worker",
};

export function ReadinessCheckList({ checks }: { checks: ReadinessCheck[] }) {
  return (
    <ul className="divide-y" aria-label="Readiness checks">
      {checks.map((check) => (
        <li
          key={check.name}
          className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
        >
          <div className="min-w-0">
            <p className="text-label text-foreground">
              {CHECK_LABELS[check.name]}
              {!check.required && (
                <span className="ml-2 text-caption font-normal text-muted-foreground">
                  optional
                </span>
              )}
            </p>
            <p className="text-body-sm text-muted-foreground">{check.detail}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="font-mono text-caption text-muted-foreground tabular-nums">
              {check.duration_ms.toFixed(1)} ms
            </span>
            <StatusBadge status={check.status} />
          </div>
        </li>
      ))}
    </ul>
  );
}
