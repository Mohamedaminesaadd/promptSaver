import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { redo, undo } from "@codemirror/commands";
import type { Command } from "@codemirror/view";

import { Button } from "@/components/ui/button";
import { getPlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";

import type { FormatAction } from "../lib/formatting";

interface ToolbarButton {
  action: FormatAction;
  label: string;
  icon: LucideIcon;
  /** Shown in the tooltip, e.g. "Mod+B". */
  keys?: string;
}

const GROUPS: readonly (readonly ToolbarButton[])[] = [
  [
    { action: "h1", label: "Heading 1", icon: Heading1 },
    { action: "h2", label: "Heading 2", icon: Heading2 },
    { action: "h3", label: "Heading 3", icon: Heading3 },
  ],
  [
    { action: "bold", label: "Bold", icon: Bold, keys: "Mod+B" },
    { action: "italic", label: "Italic", icon: Italic, keys: "Mod+I" },
    { action: "strike", label: "Strikethrough", icon: Strikethrough, keys: "Mod+Shift+X" },
    { action: "code", label: "Inline code", icon: Code, keys: "Mod+Shift+C" },
  ],
  [
    { action: "bullet", label: "Bulleted list", icon: List, keys: "Mod+Shift+8" },
    { action: "ordered", label: "Numbered list", icon: ListOrdered, keys: "Mod+Shift+7" },
    { action: "task", label: "Checklist", icon: ListChecks, keys: "Mod+Shift+9" },
    { action: "quote", label: "Quote", icon: Quote },
  ],
  [
    { action: "codeblock", label: "Code block", icon: SquareCode },
    { action: "link", label: "Link", icon: Link2 },
    { action: "table", label: "Table", icon: Table },
    { action: "hr", label: "Divider", icon: Minus },
  ],
];

interface EditorToolbarProps {
  onFormat: (action: FormatAction) => void;
  /** Undo and redo act on the editor view (per-document history). */
  onHistory: (command: Command) => void;
  onInsertAttachment: () => void;
  disabled?: boolean;
  className?: string;
}

function shortcutLabel(keys: string | undefined): string {
  if (!keys) return "";
  const mac = getPlatform() === "mac";
  const text = keys
    .replace("Mod", mac ? "⌘" : "Ctrl")
    .replace("Shift", mac ? "⇧" : "Shift")
    .replaceAll("+", mac ? "" : "+");
  return ` (${text})`;
}

/**
 * Formatting toolbar (spec §5.2). Buttons keep the editor's focus (`onMouseDown` default
 * prevented) so the selection they act on stays put. Scrolls sideways on narrow screens
 * and uses touch-sized targets there.
 */
export function EditorToolbar({
  onFormat,
  onHistory,
  onInsertAttachment,
  disabled = false,
  className,
}: EditorToolbarProps) {
  const button = (key: string, label: string, Icon: LucideIcon, onClick: () => void) => (
    <Button
      key={key}
      type="button"
      variant="ghost"
      size="icon-sm"
      className="size-11 shrink-0 sm:size-(--control-height-sm)"
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  );

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      aria-orientation="horizontal"
      className={cn(
        "flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {button("undo", `Undo${shortcutLabel("Mod+Z")}`, Undo2, () => {
        onHistory(undo);
      })}
      {button("redo", `Redo${shortcutLabel("Mod+Shift+Z")}`, Redo2, () => {
        onHistory(redo);
      })}
      {GROUPS.map((group, index) => (
        <div key={String(index)} className="flex shrink-0 items-center gap-0.5">
          <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />
          {group.map((item) =>
            button(item.action, `${item.label}${shortcutLabel(item.keys)}`, item.icon, () => {
              onFormat(item.action);
            }),
          )}
        </div>
      ))}
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />
      {button("attachment", "Insert image or file", ImagePlus, onInsertAttachment)}
    </div>
  );
}
