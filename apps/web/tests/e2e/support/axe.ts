import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { ARTIFACTS_DIR, expect } from "./app";

/*
 * axe-core (WCAG 2.0/2.1/2.2 A and AA rules). Serious and critical violations fail the
 * test; every finding, whatever its impact, is written to test-artifacts/accessibility/.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const BLOCKING = new Set(["serious", "critical"]);

const REPORT_DIR = path.join(ARTIFACTS_DIR, "accessibility");

/** Scans the page and appends every finding to accessibility/axe-<width>.jsonl. */
export async function scan(page: Page, width: number, theme: string, screen: string) {
  // Let finite transitions settle (a button fading in after a refresh, a hover fill), so
  // colors are measured in their resting state. Endless animations (skeletons) are skipped.
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  });
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact ?? null,
    help: violation.help,
    nodes: violation.nodes.map((node) => node.target.join(" ")),
  }));
  mkdirSync(REPORT_DIR, { recursive: true });
  appendFileSync(
    path.join(REPORT_DIR, `axe-${String(width)}.jsonl`),
    `${JSON.stringify({ width, theme, screen, passes: results.passes.length, violations })}\n`,
  );
  const blocking = violations.filter((violation) => BLOCKING.has(violation.impact ?? ""));
  expect(blocking, `serious or critical axe violations on ${screen}`).toEqual([]);
}
