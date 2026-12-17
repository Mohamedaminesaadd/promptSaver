import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Annotation, Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExtension,
  type KeyBinding,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

import { applyFormat } from "./formatting";

/** Marks changes the app makes itself (loading a server version), not the user's typing. */
export const External = Annotation.define<boolean>();

/** Markdown and code colors, all from theme tokens (no literal colors). */
export const markdownHighlight = HighlightStyle.define([
  { tag: t.heading1, fontWeight: "650", fontSize: "1.35em" },
  { tag: t.heading2, fontWeight: "650", fontSize: "1.2em" },
  { tag: t.heading3, fontWeight: "650", fontSize: "1.1em" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "650" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--primary)" },
  { tag: t.url, color: "var(--muted-foreground)", textDecoration: "underline" },
  { tag: t.monospace, color: "var(--ai-subtle-foreground)" },
  { tag: t.quote, color: "var(--muted-foreground)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--muted-foreground)" },
  { tag: t.list, color: "var(--primary)" },
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--ai-subtle-foreground)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--success-subtle-foreground)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--warning-subtle-foreground)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--muted-foreground)" },
  {
    tag: [t.function(t.variableName), t.definition(t.variableName), t.className, t.typeName],
    color: "var(--info-subtle-foreground)",
  },
  { tag: [t.propertyName, t.attributeName], color: "var(--info-subtle-foreground)" },
  { tag: t.invalid, color: "var(--destructive)" },
]);

export interface EditorCallbacks {
  onSave: () => void;
  onToggleMode: () => void;
}

export function editorKeymap(callbacks: EditorCallbacks): KeyBinding[] {
  return [
    {
      key: "Mod-s",
      preventDefault: true,
      run: () => {
        callbacks.onSave();
        return true;
      },
    },
    {
      key: "Mod-e",
      preventDefault: true,
      run: () => {
        callbacks.onToggleMode();
        return true;
      },
    },
    { key: "Mod-b", run: (view) => (applyFormat(view, "bold"), true) },
    { key: "Mod-i", run: (view) => (applyFormat(view, "italic"), true) },
    { key: "Mod-Shift-x", run: (view) => (applyFormat(view, "strike"), true) },
    { key: "Mod-Shift-c", run: (view) => (applyFormat(view, "code"), true) },
    { key: "Mod-Shift-8", run: (view) => (applyFormat(view, "bullet"), true) },
    { key: "Mod-Shift-7", run: (view) => (applyFormat(view, "ordered"), true) },
    { key: "Mod-Shift-9", run: (view) => (applyFormat(view, "task"), true) },
  ];
}

export interface EditorCompartments {
  lineNumbers: Compartment;
  wrap: Compartment;
  editable: Compartment;
}

export function createCompartments(): EditorCompartments {
  return { lineNumbers: new Compartment(), wrap: new Compartment(), editable: new Compartment() };
}

export function lineNumbersExtension(enabled: boolean): Extension {
  return enabled ? [lineNumbers(), highlightActiveLineGutter()] : [];
}

export function wrapExtension(enabled: boolean): Extension {
  return enabled ? EditorView.lineWrapping : [];
}

export function editableExtension(editable: boolean): Extension {
  return [EditorView.editable.of(editable), EditorState.readOnly.of(!editable)];
}

export interface BaseOptions {
  compartments: EditorCompartments;
  lineNumbers: boolean;
  wrap: boolean;
  editable: boolean;
  placeholder?: string;
  ariaLabel: string;
  callbacks: EditorCallbacks;
}

/** Everything but the app-specific listeners (change, cursor, files, links). */
export function baseExtensions(options: BaseOptions): Extension[] {
  const { compartments } = options;
  return [
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true }),
    syntaxHighlighting(markdownHighlight),
    keymap.of([
      ...editorKeymap(options.callbacks),
      indentWithTab,
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    compartments.lineNumbers.of(lineNumbersExtension(options.lineNumbers)),
    compartments.wrap.of(wrapExtension(options.wrap)),
    compartments.editable.of(editableExtension(options.editable)),
    EditorView.contentAttributes.of({
      "aria-label": options.ariaLabel,
      "aria-multiline": "true",
      spellcheck: "true",
      autocapitalize: "sentences",
    }),
    options.placeholder ? placeholderExtension(options.placeholder) : [],
  ];
}

export interface CursorInfo {
  line: number;
  column: number;
  selected: number;
}

export function cursorInfo(state: EditorState): CursorInfo {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const selected = state.selection.ranges.reduce((sum, range) => sum + range.to - range.from, 0);
  return { line: line.number, column: head - line.from + 1, selected };
}

const WIKILINK = /!?\[\[([^[\]\n]+?)\]\]/g;
const MD_LINK = /!?\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const BARE_URL = /https?:\/\/[^\s<>()]+/g;

export type LinkTarget = { kind: "wikilink"; target: string } | { kind: "url"; href: string };

/** The link under `pos`, for Ctrl/Cmd+click (spec §5.2). */
export function linkAt(state: EditorState, pos: number): LinkTarget | null {
  const line = state.doc.lineAt(pos);
  const offset = pos - line.from;
  const within = (regex: RegExp): RegExpExecArray | null => {
    regex.lastIndex = 0;
    for (let match = regex.exec(line.text); match; match = regex.exec(line.text)) {
      if (offset >= match.index && offset <= match.index + match[0].length) return match;
    }
    return null;
  };
  const wiki = within(WIKILINK);
  if (wiki?.[1]) return { kind: "wikilink", target: wiki[1] };
  const markdownLink = within(MD_LINK);
  if (markdownLink?.[1]) {
    const href = markdownLink[1];
    return /^https?:\/\//i.test(href) ? { kind: "url", href } : { kind: "wikilink", target: href };
  }
  const url = within(BARE_URL);
  if (url) return { kind: "url", href: url[0] };
  return null;
}
