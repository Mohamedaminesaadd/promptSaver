import { getPlatform, type Platform } from "@/lib/platform";
import { shortcutKeys, type Shortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface KeyboardShortcutProps {
  shortcut: Shortcut;
  /** Defaults to the detected platform: ⌘K on macOS/iOS, Ctrl K elsewhere. */
  platform?: Platform;
  className?: string;
}

/**
 * Key caps for a shortcut. Screen readers hear the spelled-out keys ("Command K")
 * instead of the symbols.
 */
export function KeyboardShortcut({ shortcut, platform, className }: KeyboardShortcutProps) {
  const keys = shortcutKeys(shortcut, platform ?? getPlatform());
  return (
    <kbd
      data-slot="keyboard-shortcut"
      className={cn("inline-flex items-center gap-0.5 font-sans", className)}
    >
      {keys.map((key) => (
        <kbd
          key={key.spoken}
          aria-hidden="true"
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border bg-surface px-1 font-sans text-caption font-medium text-muted-foreground"
        >
          {key.label}
        </kbd>
      ))}
      <span className="sr-only">{keys.map((key) => key.spoken).join(" ")}</span>
    </kbd>
  );
}
