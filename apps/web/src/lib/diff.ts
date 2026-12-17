/**
 * Line diff (Myers, O((N+M)·D)) for comparing two versions of a note in the browser, for
 * example the local text and the server version in a conflict. Revision history uses the
 * server's diff endpoint instead.
 */

export type DiffLineKind = "equal" | "insert" | "delete";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  /** 1-based line number in the old text (equal and delete lines). */
  oldNumber: number | null;
  /** 1-based line number in the new text (equal and insert lines). */
  newNumber: number | null;
}

export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Past this many edits, the diff falls back to "everything changed". */
const MAX_EDITS = 4_000;

function myers(a: string[], b: string[]): DiffLineKind[] | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && (v[offset + k - 1] ?? 0) < (v[offset + k + 1] ?? 0))) {
        x = v[offset + k + 1] ?? 0;
      } else {
        x = (v[offset + k - 1] ?? 0) + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        // Walk back through the trace to recover the edit script.
        const ops: DiffLineKind[] = [];
        let cx = n;
        let cy = m;
        for (let step = d; step > 0; step -= 1) {
          const previous = trace[step] ?? v;
          const ck = cx - cy;
          const down =
            ck === -step ||
            (ck !== step && (previous[offset + ck - 1] ?? 0) < (previous[offset + ck + 1] ?? 0));
          const pk = down ? ck + 1 : ck - 1;
          const px = previous[offset + pk] ?? 0;
          const py = px - pk;
          while (cx > px && cy > py) {
            ops.push("equal");
            cx -= 1;
            cy -= 1;
          }
          ops.push(down ? "insert" : "delete");
          cx = px;
          cy = py;
        }
        while (cx > 0 && cy > 0) {
          ops.push("equal");
          cx -= 1;
          cy -= 1;
        }
        return ops.reverse();
      }
    }
  }
  return null;
}

export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  // Trim the common prefix and suffix: most edits are local.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const middleA = a.slice(start, endA);
  const middleB = b.slice(start, endB);
  const ops = myers(middleA, middleB) ?? [
    ...middleA.map((): DiffLineKind => "delete"),
    ...middleB.map((): DiffLineKind => "insert"),
  ];

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  const push = (kind: DiffLineKind, text: string) => {
    result.push({
      kind,
      text,
      oldNumber: kind === "insert" ? null : i + 1,
      newNumber: kind === "delete" ? null : j + 1,
    });
    if (kind !== "insert") i += 1;
    if (kind !== "delete") j += 1;
  };
  for (; i < start;) push("equal", a[i] ?? "");
  let ai = 0;
  let bi = 0;
  for (const op of ops) {
    if (op === "equal") {
      push("equal", middleA[ai] ?? "");
      ai += 1;
      bi += 1;
    } else if (op === "delete") {
      push("delete", middleA[ai] ?? "");
      ai += 1;
    } else {
      push("insert", middleB[bi] ?? "");
      bi += 1;
    }
  }
  for (let rest = endA; rest < a.length; rest += 1) push("equal", a[rest] ?? "");
  return result;
}

export interface DiffStats {
  added: number;
  removed: number;
}

export function diffStats(lines: DiffLine[]): DiffStats {
  return {
    added: lines.filter((line) => line.kind === "insert").length,
    removed: lines.filter((line) => line.kind === "delete").length,
  };
}
