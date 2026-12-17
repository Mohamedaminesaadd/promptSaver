import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { formatTransaction, type FormatAction } from "./formatting";

/** Apply an action to `doc` with the selection [from, to) and return the new text. */
function format(doc: string, action: FormatAction, from = 0, to = from) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  const next = state.update(formatTransaction(state, action)).state;
  const range = next.selection.main;
  return { text: next.doc.toString(), selected: next.sliceDoc(range.from, range.to) };
}

describe("formatting commands", () => {
  it("wraps and unwraps inline markers", () => {
    expect(format("word", "bold", 0, 4)).toEqual({ text: "**word**", selected: "word" });
    expect(format("**word**", "bold", 2, 6).text).toBe("word");
    expect(format("word", "italic", 0, 4).text).toBe("*word*");
    expect(format("word", "strike", 0, 4).text).toBe("~~word~~");
    expect(format("word", "code", 0, 4).text).toBe("`word`");
    // An empty selection inserts the markers around the cursor.
    expect(format("", "bold")).toEqual({ text: "****", selected: "" });
  });

  it("sets, changes and removes headings", () => {
    expect(format("Title", "h1").text).toBe("# Title");
    expect(format("# Title", "h2").text).toBe("## Title");
    expect(format("## Title", "h2").text).toBe("Title");
  });

  it("turns lines into lists and checklists, and back", () => {
    expect(format("a\nb", "bullet", 0, 3).text).toBe("- a\n- b");
    expect(format("a\nb", "ordered", 0, 3).text).toBe("1. a\n2. b");
    expect(format("- a", "task").text).toBe("- [ ] a");
    expect(format("- [ ] a", "task").text).toBe("a");
    expect(format("  - a", "ordered").text).toBe("  1. a");
    expect(format("text", "quote").text).toBe("> text");
  });

  it("inserts links, images, code blocks, tables and dividers", () => {
    expect(format("PromptOS", "link", 0, 8)).toEqual({
      text: "[PromptOS](https://)",
      selected: "https://",
    });
    expect(format("https://example.com", "link", 0, 19)).toEqual({
      text: "[](https://example.com)",
      selected: "",
    });
    expect(format("", "image").text).toBe("![alt text](https://)");
    expect(format("x = 1", "codeblock", 0, 5)).toEqual({
      text: "```\nx = 1\n```\n",
      selected: "x = 1",
    });
    expect(format("", "table").text).toBe("| Column | Column |\n| --- | --- |\n| Cell | Cell |\n");
    expect(format("", "hr").text).toBe("---\n");
  });
});
