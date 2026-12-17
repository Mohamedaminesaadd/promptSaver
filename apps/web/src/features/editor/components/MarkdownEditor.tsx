import { EditorState } from "@codemirror/state";
import { EditorView, type Command } from "@codemirror/view";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

import { cn } from "@/lib/utils";

import {
  baseExtensions,
  createCompartments,
  cursorInfo,
  editableExtension,
  External,
  linkAt,
  lineNumbersExtension,
  wrapExtension,
  type CursorInfo,
  type LinkTarget,
} from "../lib/extensions";
import { applyFormat, insertText, type FormatAction } from "../lib/formatting";

export interface MarkdownEditorHandle {
  focus: () => void;
  getContent: () => string;
  /** Replace the document (a server version); not reported through `onChange`. */
  setContent: (content: string) => void;
  format: (action: FormatAction) => void;
  insert: (text: string) => void;
  /** Insert at a document position (where files were dropped). */
  insertAt: (position: number, text: string) => void;
  /** Run a CodeMirror command (undo, redo) and give the editor focus back. */
  run: (command: Command) => void;
}

export interface MarkdownEditorProps {
  initialValue: string;
  onChange: (content: string) => void;
  onSave: () => void;
  onToggleMode: () => void;
  onBlur?: () => void;
  onCursor?: (cursor: CursorInfo) => void;
  /** Files pasted or dropped; `position` is where they should be inserted. */
  onFiles?: (files: File[], position: number) => void;
  onFollowLink?: (link: LinkTarget) => void;
  lineNumbers?: boolean;
  wrap?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  ref?: Ref<MarkdownEditorHandle>;
}

/**
 * A thin wrapper around a CodeMirror 6 `EditorView` (ARCHITECTURE.md §5.5): Markdown (GFM)
 * highlighting with code-block languages loaded on demand, per-document undo history,
 * formatting shortcuts, Ctrl/Cmd+click on links, and file paste and drop. The view is
 * created once; settings change through compartments, and the parent remounts it (with
 * `key`) to open another document.
 */
export function MarkdownEditor({
  initialValue,
  onChange,
  onSave,
  onToggleMode,
  onBlur,
  onCursor,
  onFiles,
  onFollowLink,
  lineNumbers = false,
  wrap = true,
  readOnly = false,
  ariaLabel = "Note content",
  placeholder,
  className,
  ref,
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const compartmentsRef = useRef(createCompartments());
  // Latest callbacks, read by long-lived CodeMirror listeners.
  const callbacks = useRef({
    onChange,
    onSave,
    onToggleMode,
    onBlur,
    onCursor,
    onFiles,
    onFollowLink,
  });
  useEffect(() => {
    callbacks.current = { onChange, onSave, onToggleMode, onBlur, onCursor, onFiles, onFollowLink };
  });

  // Created once per mount; the initial settings come from the first render's props and
  // later changes go through the compartment effects below.
  const initial = useRef({ initialValue, lineNumbers, wrap, readOnly, ariaLabel, placeholder });
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const settings = initial.current;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: settings.initialValue,
        extensions: [
          baseExtensions({
            compartments: compartmentsRef.current,
            lineNumbers: settings.lineNumbers,
            wrap: settings.wrap,
            editable: !settings.readOnly,
            ariaLabel: settings.ariaLabel,
            placeholder: settings.placeholder,
            callbacks: {
              onSave: () => {
                callbacks.current.onSave();
              },
              onToggleMode: () => {
                callbacks.current.onToggleMode();
              },
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const external = update.transactions.some((tr) => tr.annotation(External));
              if (!external) callbacks.current.onChange(update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet) {
              callbacks.current.onCursor?.(cursorInfo(update.state));
            }
            if (update.focusChanged && !update.view.hasFocus) callbacks.current.onBlur?.();
          }),
          EditorView.domEventHandlers({
            paste: (event, editorView) => {
              const files = [...(event.clipboardData?.files ?? [])];
              if (files.length === 0 || !callbacks.current.onFiles) return false;
              event.preventDefault();
              callbacks.current.onFiles(files, editorView.state.selection.main.from);
              return true;
            },
            drop: (event, editorView) => {
              const files = [...(event.dataTransfer?.files ?? [])];
              if (files.length === 0 || !callbacks.current.onFiles) return false;
              event.preventDefault();
              const position =
                editorView.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                editorView.state.selection.main.from;
              callbacks.current.onFiles(files, position);
              return true;
            },
            mousedown: (event, editorView) => {
              if (!(event.metaKey || event.ctrlKey) || !callbacks.current.onFollowLink) {
                return false;
              }
              const position = editorView.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position === null) return false;
              const link = linkAt(editorView.state, position);
              if (!link) return false;
              event.preventDefault();
              callbacks.current.onFollowLink(link);
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    callbacks.current.onCursor?.(cursorInfo(view.state));
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartmentsRef.current.lineNumbers.reconfigure(lineNumbersExtension(lineNumbers)),
    });
  }, [lineNumbers]);
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartmentsRef.current.wrap.reconfigure(wrapExtension(wrap)),
    });
  }, [wrap]);
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartmentsRef.current.editable.reconfigure(editableExtension(!readOnly)),
    });
  }, [readOnly]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      getContent: () => viewRef.current?.state.doc.toString() ?? "",
      setContent: (content) => {
        const view = viewRef.current;
        if (!view || view.state.doc.toString() === content) return;
        const head = Math.min(view.state.selection.main.head, content.length);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: content },
          selection: { anchor: head },
          annotations: External.of(true),
        });
      },
      format: (action) => {
        if (viewRef.current) applyFormat(viewRef.current, action);
      },
      insert: (text) => {
        if (viewRef.current) insertText(viewRef.current, text);
      },
      insertAt: (position, text) => {
        const view = viewRef.current;
        if (!view) return;
        const at = Math.min(position, view.state.doc.length);
        view.dispatch({
          changes: { from: at, insert: text },
          selection: { anchor: at + text.length },
          scrollIntoView: true,
          userEvent: "input",
        });
      },
      run: (command) => {
        const view = viewRef.current;
        if (!view) return;
        command(view);
        view.focus();
      },
    }),
    [],
  );

  return (
    <div
      ref={hostRef}
      className={cn("h-full min-h-0 overflow-hidden", className)}
      data-testid="markdown-editor"
    />
  );
}
