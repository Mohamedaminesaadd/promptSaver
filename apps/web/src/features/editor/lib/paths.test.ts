import { describe, expect, it } from "vitest";

import { conflictCopyPath, renamedPath, safeFileName, withoutId } from "./paths";

describe("note paths", () => {
  it("makes file names from titles", () => {
    expect(safeFileName("  Meeting: notes / 2026?  ")).toBe("Meeting- notes - 2026-");
    expect(safeFileName("...hidden.")).toBe("hidden");
    expect(safeFileName("???")).toBeNull();
    expect(renamedPath("Projects/Old.md", "New name")).toBe("Projects/New name.md");
    expect(renamedPath("Root.md", "Other")).toBe("Other.md");
  });

  it("names conflict copies next to the note", () => {
    const date = new Date(2026, 11, 16, 14, 5);
    expect(conflictCopyPath("Projects/Plan.md", date)).toBe(
      "Projects/Plan (conflict 2026-12-16 1405).md",
    );
  });

  it("drops only the frontmatter id from a copy", () => {
    const text = "---\nid: 0193\ntitle: Plan\n---\nid: stays in the body\n";
    expect(withoutId(text)).toBe("---\ntitle: Plan\n---\nid: stays in the body\n");
    expect(withoutId("No frontmatter\nid: x\n")).toBe("No frontmatter\nid: x\n");
  });
});
