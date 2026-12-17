import type { DiffLine } from "@/lib/diff";

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Lines of a unified diff (as the server's revision diff returns it). */
export function parseUnifiedDiff(unified: string): DiffLine[] {
  const lines: DiffLine[] = [];
  let oldNumber = 0;
  let newNumber = 0;
  for (const raw of unified.split("\n")) {
    if (raw.startsWith("---") || raw.startsWith("+++")) continue;
    const hunk = HUNK.exec(raw);
    if (hunk) {
      oldNumber = Number(hunk[1]);
      newNumber = Number(hunk[2]);
      continue;
    }
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    const mark = raw.charAt(0);
    const text = raw.slice(1).replace(/\r$/, "");
    if (mark === "+") {
      lines.push({ kind: "insert", text, oldNumber: null, newNumber });
      newNumber += 1;
    } else if (mark === "-") {
      lines.push({ kind: "delete", text, oldNumber, newNumber: null });
      oldNumber += 1;
    } else if (mark === " ") {
      lines.push({ kind: "equal", text, oldNumber, newNumber });
      oldNumber += 1;
      newNumber += 1;
    }
  }
  return lines;
}
