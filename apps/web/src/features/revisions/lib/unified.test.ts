import { describe, expect, it } from "vitest";

import { parseUnifiedDiff } from "./unified";

describe("parseUnifiedDiff", () => {
  it("reads hunks with their line numbers and skips headers", () => {
    const unified = [
      "--- v1",
      "+++ current",
      "@@ -3,3 +3,4 @@",
      " kept",
      "-removed",
      "+added",
      "+another",
      " end",
      "\\ No newline at end of file",
    ].join("\n");
    expect(parseUnifiedDiff(unified)).toEqual([
      { kind: "equal", text: "kept", oldNumber: 3, newNumber: 3 },
      { kind: "delete", text: "removed", oldNumber: 4, newNumber: null },
      { kind: "insert", text: "added", oldNumber: null, newNumber: 4 },
      { kind: "insert", text: "another", oldNumber: null, newNumber: 5 },
      { kind: "equal", text: "end", oldNumber: 5, newNumber: 6 },
    ]);
  });

  it("returns nothing for identical versions", () => {
    expect(parseUnifiedDiff("")).toEqual([]);
  });
});
