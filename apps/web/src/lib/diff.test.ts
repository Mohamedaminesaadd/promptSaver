import { describe, expect, it } from "vitest";

import { diffLines, diffStats, splitLines, type DiffLine } from "./diff";

/** The old and new texts a diff describes (both must come back unchanged). */
function sides(lines: DiffLine[]) {
  return {
    old: lines.filter((line) => line.kind !== "insert").map((line) => line.text),
    new: lines.filter((line) => line.kind !== "delete").map((line) => line.text),
  };
}

describe("splitLines", () => {
  it("splits on LF and CRLF and ignores the final newline", () => {
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\nb\n")).toEqual(["a", "b"]);
    expect(splitLines("a\r\nb")).toEqual(["a", "b"]);
    expect(splitLines("a\n\n")).toEqual(["a", ""]);
  });
});

describe("diffLines", () => {
  it("marks identical texts as equal, with both line numbers", () => {
    const lines = diffLines("a\nb\n", "a\nb\n");
    expect(lines.map((line) => line.kind)).toEqual(["equal", "equal"]);
    expect(lines[1]).toEqual({ kind: "equal", text: "b", oldNumber: 2, newNumber: 2 });
  });

  it("finds an insertion in the middle", () => {
    const lines = diffLines("a\nc\n", "a\nb\nc\n");
    expect(lines).toEqual([
      { kind: "equal", text: "a", oldNumber: 1, newNumber: 1 },
      { kind: "insert", text: "b", oldNumber: null, newNumber: 2 },
      { kind: "equal", text: "c", oldNumber: 2, newNumber: 3 },
    ]);
  });

  it("finds a deletion and a replacement", () => {
    const lines = diffLines("one\ntwo\nthree\nfour\n", "one\n2\nfour\n");
    expect(lines.map((line) => `${line.kind}:${line.text}`)).toEqual([
      "equal:one",
      "delete:two",
      "delete:three",
      "insert:2",
      "equal:four",
    ]);
    expect(diffStats(lines)).toEqual({ added: 1, removed: 2 });
  });

  it("handles an empty side", () => {
    expect(diffLines("", "x\ny\n").map((line) => line.kind)).toEqual(["insert", "insert"]);
    expect(diffLines("x\n", "").map((line) => line.kind)).toEqual(["delete"]);
  });

  it("ignores line-ending differences", () => {
    expect(diffStats(diffLines("a\r\nb\r\n", "a\nb\n"))).toEqual({ added: 0, removed: 0 });
  });

  it("always describes both texts exactly", () => {
    const pairs: [string, string][] = [
      ["a\nb\nc\nd\ne\n", "a\nx\nc\ny\ne\nz\n"],
      ["# Title\n\nText\n", "Intro\n# Title\n\nText changed\n\nMore\n"],
      ["same\nsame\nsame\n", "same\nother\nsame\n"],
    ];
    for (const [before, after] of pairs) {
      const result = sides(diffLines(before, after));
      expect(result.old).toEqual(splitLines(before));
      expect(result.new).toEqual(splitLines(after));
    }
  });

  it("falls back to replacing everything when the texts share nothing and are huge", () => {
    const before = Array.from({ length: 2_500 }, (_, i) => `old ${String(i)}`).join("\n");
    const after = Array.from({ length: 2_500 }, (_, i) => `new ${String(i)}`).join("\n");
    const lines = diffLines(before, after);
    expect(diffStats(lines)).toEqual({ added: 2_500, removed: 2_500 });
    const result = sides(lines);
    expect(result.old).toEqual(splitLines(before));
    expect(result.new).toEqual(splitLines(after));
  });
});
