import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ARTIFACTS_DIR } from "./app";

interface ScanLine {
  width: number;
  theme: string;
  screen: string;
  passes: number;
  violations: { id: string; impact: string | null; help: string; nodes: string[] }[];
}

/** Turns the per-viewport axe logs into accessibility/summary.md. */
export default function globalTeardown() {
  const directory = path.join(ARTIFACTS_DIR, "accessibility");
  if (!existsSync(directory)) return;
  const scans = readdirSync(directory)
    .filter((file) => file.endsWith(".jsonl"))
    .flatMap((file) =>
      readFileSync(path.join(directory, file), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ScanLine),
    )
    .sort(
      (a, b) =>
        a.width - b.width || a.theme.localeCompare(b.theme) || a.screen.localeCompare(b.screen),
    );
  if (scans.length === 0) return;

  const count = (impact: string) =>
    scans.flatMap((scan) => scan.violations).filter((violation) => violation.impact === impact)
      .length;
  const rows = scans.map((scan) => {
    const findings = scan.violations.map(
      (violation) => `${violation.id} (${violation.impact ?? "?"})`,
    );
    return `| ${String(scan.width)} | ${scan.theme} | ${scan.screen} | ${String(scan.passes)} | ${findings.join(", ") || "none"} |`;
  });

  const markdown = [
    "# Accessibility report (axe-core)",
    "",
    `Generated ${new Date().toISOString()} by \`npm run e2e\`.`,
    "Rules: WCAG 2.0, 2.1 and 2.2, levels A and AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`).",
    "",
    `Scans: ${String(scans.length)}. Violations by impact: critical ${String(count("critical"))}, serious ${String(count("serious"))}, moderate ${String(count("moderate"))}, minor ${String(count("minor"))}.`,
    "",
    "| Width | Theme | Screen | Rules passed | Violations |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
  writeFileSync(path.join(directory, "summary.md"), markdown);
}
