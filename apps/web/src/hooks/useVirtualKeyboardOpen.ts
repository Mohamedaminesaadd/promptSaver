import { useSyncExternalStore } from "react";

/** The on-screen keyboard shrinks the visual viewport well below the layout viewport. */
const KEYBOARD_RATIO = 0.75;

function subscribe(onChange: () => void) {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  viewport.addEventListener("resize", onChange);
  return () => {
    viewport.removeEventListener("resize", onChange);
  };
}

function getSnapshot() {
  const viewport = window.visualViewport;
  if (!viewport) return false;
  // Pinch-zoom shrinks the visual viewport too; scaling back by `scale` ignores zoom.
  return viewport.height * viewport.scale < window.innerHeight * KEYBOARD_RATIO;
}

/**
 * True while a virtual keyboard is open (mobile), so fixed bottom UI can step aside
 * instead of covering the field being edited.
 */
export function useVirtualKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
