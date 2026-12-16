import { useEffect, useRef } from "react";

import { getPlatform } from "@/lib/platform";
import { isEditableTarget, matchesShortcut, type Shortcut } from "@/lib/shortcuts";

interface HotkeyOptions {
  enabled?: boolean;
  /** Fire while the user types in a field. Defaults to true for ⌘/Ctrl shortcuts only. */
  allowInEditable?: boolean;
}

/** Runs `handler` when `shortcut` is pressed anywhere in the window. */
export function useHotkey(
  shortcut: Shortcut,
  handler: (event: KeyboardEvent) => void,
  { enabled = true, allowInEditable = shortcut.mod ?? false }: HotkeyOptions = {},
): void {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  const { key, mod, shift, alt } = shortcut;
  useEffect(() => {
    if (!enabled) return;
    const platform = getPlatform();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (!matchesShortcut(event, { key, mod, shift, alt }, platform)) return;
      if (!allowInEditable && isEditableTarget(event.target)) return;
      event.preventDefault();
      handlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [key, mod, shift, alt, enabled, allowInEditable]);
}
