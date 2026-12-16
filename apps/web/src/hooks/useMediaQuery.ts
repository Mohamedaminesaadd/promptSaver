import { useCallback, useSyncExternalStore } from "react";

/** Breakpoints from spec §7, as media queries (kept in step with the Tailwind ones). */
export const MEDIA = {
  tablet: "(min-width: 40rem)",
  desktop: "(min-width: 64rem)",
} as const;

/** Whether `query` matches, updated live. False where matchMedia is unavailable. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => {
        list.removeEventListener("change", onChange);
      };
    },
    [query],
  );
  const getSnapshot = () =>
    typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false;
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
