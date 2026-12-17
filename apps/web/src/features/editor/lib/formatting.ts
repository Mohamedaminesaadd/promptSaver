import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * Markdown formatting commands (spec §5.2). Each one maps the current state to a
 * transaction, so they are pure and testable without a DOM, and a single undo step.
 */
export type FormatAction =
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "ordered"
  | "task"
  | "quote"
  | "codeblock"
  | "link"
  | "image"
  | "table"
  | "hr";

const INLINE: Partial<Record<FormatAction, string>> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

function toggleInline(state: EditorState, marker: string): TransactionSpec {
  const size = marker.length;
  return state.changeByRange((range) => {
    const before = state.sliceDoc(range.from - size, range.from);
    const after = state.sliceDoc(range.to, range.to + size);
    if (before === marker && after === marker) {
      return {
        changes: [
          { from: range.from - size, to: range.from },
          { from: range.to, to: range.to + size },
        ],
        range: EditorSelection.range(range.from - size, range.to - size),
      };
    }
    const text = state.sliceDoc(range.from, range.to);
    if (text.length >= size * 2 && text.startsWith(marker) && text.endsWith(marker)) {
      return {
        changes: { from: range.from, to: range.to, insert: text.slice(size, -size) },
        range: EditorSelection.range(range.from, range.to - size * 2),
      };
    }
    return {
      changes: [
        { from: range.from, insert: marker },
        { from: range.to, insert: marker },
      ],
      range: EditorSelection.range(range.from + size, range.to + size),
    };
  });
}

const HEADING = /^#{1,6}\s+/;
const BULLET = /^(\s*)[-*+]\s+(?!\[[ xX]\]\s)/;
const ORDERED = /^(\s*)\d+[.)]\s+/;
const TASK = /^(\s*)[-*+]\s+\[[ xX]\]\s+/;
const QUOTE = /^>\s?/;

interface LinePrefix {
  /** Matches the prefix this command adds (to detect and remove it). */
  present: RegExp;
  /** Other prefixes replaced when this one is added (a bullet becomes a task...). */
  replaces: RegExp[];
  prefix: (index: number) => string;
  /** List prefixes keep the line's indentation; headings and quotes start the line. */
  indented: boolean;
}

const LINE_PREFIXES: Partial<Record<FormatAction, LinePrefix>> = {
  h1: { present: /^#\s+/, replaces: [HEADING], prefix: () => "# ", indented: false },
  h2: { present: /^##\s+/, replaces: [HEADING], prefix: () => "## ", indented: false },
  h3: { present: /^###\s+/, replaces: [HEADING], prefix: () => "### ", indented: false },
  bullet: { present: BULLET, replaces: [TASK, ORDERED], prefix: () => "- ", indented: true },
  ordered: {
    present: ORDERED,
    replaces: [TASK, BULLET],
    prefix: (index) => `${String(index + 1)}. `,
    indented: true,
  },
  task: { present: TASK, replaces: [BULLET, ORDERED], prefix: () => "- [ ] ", indented: true },
  quote: { present: QUOTE, replaces: [], prefix: () => "> ", indented: false },
};

function selectedLines(state: EditorState, range: SelectionRange) {
  const first = state.doc.lineAt(range.from);
  // A selection ending at the start of a line does not include that line.
  const endsAtLineStart = range.to > range.from && state.doc.lineAt(range.to).from === range.to;
  const last = state.doc.lineAt(endsAtLineStart ? range.to - 1 : range.to);
  const lines = [];
  for (let number = first.number; number <= last.number; number += 1) {
    lines.push(state.doc.line(number));
  }
  return lines;
}

function toggleLinePrefix(state: EditorState, spec: LinePrefix): TransactionSpec {
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const lines = selectedLines(state, range).filter((line) => !seen.has(line.number));
    for (const line of lines) seen.add(line.number);
    const content = lines.filter((line) => line.text.trim() !== "" || lines.length === 1);
    const allPresent = content.length > 0 && content.every((line) => spec.present.test(line.text));
    content.forEach((line, index) => {
      const indent = spec.indented ? (/^\s*/.exec(line.text)?.[0] ?? "") : "";
      if (allPresent) {
        const match = spec.present.exec(line.text);
        if (match)
          changes.push({ from: line.from, to: line.from + match[0].length, insert: indent });
        return;
      }
      if (spec.present.test(line.text)) return;
      const existing = spec.replaces.map((pattern) => pattern.exec(line.text)).find(Boolean);
      if (existing) {
        changes.push({
          from: line.from,
          to: line.from + existing[0].length,
          insert: indent + spec.prefix(index),
        });
      } else {
        changes.push({ from: line.from + indent.length, insert: spec.prefix(index) });
      }
    });
  }
  return { changes };
}

function wrapBlock(state: EditorState): TransactionSpec {
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const line = state.doc.lineAt(range.from);
    const lead = range.from === line.from ? "" : "\n";
    const insert = `${lead}\`\`\`\n${text}\n\`\`\`\n`;
    const start = range.from + lead.length + 4;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(start, start + text.length),
    };
  });
}

function insertLink(state: EditorState, image: boolean): TransactionSpec {
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const isUrl = /^https?:\/\/\S+$/.test(text);
    const label = isUrl ? "" : text || (image ? "alt text" : "link text");
    const url = isUrl ? text : "https://";
    const insert = `${image ? "!" : ""}[${label}](${url})`;
    const bang = image ? 1 : 0;
    const selection = isUrl
      ? EditorSelection.range(range.from + 1 + bang, range.from + 1 + bang + label.length)
      : EditorSelection.range(
          range.from + bang + label.length + 3,
          range.from + bang + label.length + 3 + url.length,
        );
    return { changes: { from: range.from, to: range.to, insert }, range: selection };
  });
}

const TABLE = "| Column | Column |\n| --- | --- |\n| Cell | Cell |\n";

function insertBlock(state: EditorState, block: string, selectStart = 0, selectEnd = 0) {
  return state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from);
    const lead = line.text.trim() === "" ? "" : range.from === line.from ? "" : "\n\n";
    const atLineEnd = state.sliceDoc(range.to, range.to + 1) === "\n";
    const trail = atLineEnd || range.to === state.doc.length ? "" : "\n";
    const insert = `${lead}${block}${trail}`;
    const base = range.from + lead.length;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(base + selectStart, base + (selectEnd || selectStart)),
    };
  });
}

/** The transaction that applies `action` to the current selection. */
export function formatTransaction(state: EditorState, action: FormatAction): TransactionSpec {
  const marker = INLINE[action];
  if (marker) return toggleInline(state, marker);
  const prefix = LINE_PREFIXES[action];
  if (prefix) return toggleLinePrefix(state, prefix);
  switch (action) {
    case "codeblock":
      return wrapBlock(state);
    case "link":
      return insertLink(state, false);
    case "image":
      return insertLink(state, true);
    case "table":
      return insertBlock(state, TABLE, 2, 8);
    case "hr":
      return insertBlock(state, "---\n", 4);
    default:
      return {};
  }
}

export function applyFormat(view: EditorView, action: FormatAction): void {
  const spec = formatTransaction(view.state, action);
  view.dispatch(view.state.update(spec, { scrollIntoView: true, userEvent: "input.format" }));
  view.focus();
}

/** Insert text at the cursor (or replace the selection) as one undo step. */
export function insertText(view: EditorView, text: string): void {
  const range = view.state.selection.main;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: EditorSelection.cursor(range.from + text.length),
    scrollIntoView: true,
    userEvent: "input",
  });
}
