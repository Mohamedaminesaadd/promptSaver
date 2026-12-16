import type { Platform } from "@/lib/platform";

/**
 * A keyboard shortcut. `mod` is ⌘ on Apple platforms and Ctrl elsewhere (spec §5.11).
 * `key` is compared with `KeyboardEvent.key`, case-insensitively.
 */
export interface Shortcut {
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

/** Shortcuts that work in Phase 2. Feature shortcuts (spec §5.11) are added with them. */
export const SHORTCUTS = {
  commandPalette: { key: "k", mod: true },
  search: { key: "/" },
} as const satisfies Record<string, Shortcut>;

const isLetter = (key: string) => /^[a-z]$/i.test(key);

export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut, platform: Platform) {
  if (event.key.toLowerCase() !== shortcut.key.toLowerCase()) return false;
  const modPressed = platform === "mac" ? event.metaKey : event.ctrlKey;
  const otherModPressed = platform === "mac" ? event.ctrlKey : event.metaKey;
  if (modPressed !== (shortcut.mod ?? false) || otherModPressed) return false;
  if (event.altKey !== (shortcut.alt ?? false)) return false;
  // Symbols such as "/" need Shift on some layouts (AZERTY), so Shift only counts for letters.
  if (isLetter(shortcut.key) && event.shiftKey !== (shortcut.shift ?? false)) return false;
  return true;
}

/** True when the event comes from a place where typing text is expected. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export interface ShortcutKey {
  /** What is printed on the key cap. */
  label: string;
  /** What a screen reader announces. */
  spoken: string;
}

const NAMED_KEYS: Record<string, { mac: string; other: string; spoken: string }> = {
  enter: { mac: "↩", other: "Enter", spoken: "Enter" },
  escape: { mac: "esc", other: "Esc", spoken: "Escape" },
  arrowup: { mac: "↑", other: "↑", spoken: "Up arrow" },
  arrowdown: { mac: "↓", other: "↓", spoken: "Down arrow" },
  "/": { mac: "/", other: "/", spoken: "Slash" },
  "\\": { mac: "\\", other: "\\", spoken: "Backslash" },
};

/** The keys of a shortcut, in platform order (⌃⌥⇧⌘K on macOS, Ctrl+Alt+Shift+K elsewhere). */
export function shortcutKeys(shortcut: Shortcut, platform: Platform): ShortcutKey[] {
  const mac = platform === "mac";
  const keys: ShortcutKey[] = [];
  if (mac) {
    if (shortcut.alt) keys.push({ label: "⌥", spoken: "Option" });
    if (shortcut.shift) keys.push({ label: "⇧", spoken: "Shift" });
    if (shortcut.mod) keys.push({ label: "⌘", spoken: "Command" });
  } else {
    if (shortcut.mod) keys.push({ label: "Ctrl", spoken: "Control" });
    if (shortcut.alt) keys.push({ label: "Alt", spoken: "Alt" });
    if (shortcut.shift) keys.push({ label: "Shift", spoken: "Shift" });
  }
  const named = NAMED_KEYS[shortcut.key.toLowerCase()];
  if (named) {
    keys.push({ label: mac ? named.mac : named.other, spoken: named.spoken });
  } else {
    const label = shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key;
    keys.push({ label, spoken: label });
  }
  return keys;
}

/** The shortcut as an `aria-keyshortcuts` value, e.g. "Meta+K" or "Control+K". */
export function ariaKeyShortcuts(shortcut: Shortcut, platform: Platform): string {
  const parts: string[] = [];
  if (shortcut.mod) parts.push(platform === "mac" ? "Meta" : "Control");
  if (shortcut.alt) parts.push("Alt");
  if (shortcut.shift) parts.push("Shift");
  parts.push(shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key);
  return parts.join("+");
}
