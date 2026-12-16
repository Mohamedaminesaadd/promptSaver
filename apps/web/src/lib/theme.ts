/**
 * Theme primitives shared by the theme store and the pre-paint script (public/theme-init.js).
 * The storage key, the accepted values and the `.dark` class must stay in sync with that
 * script; src/lib/theme.test.ts runs it to make sure they do.
 */

export const THEME_STORAGE_KEY = "promptos-theme";
export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const SWITCHING_CLASS = "theme-switching";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

/** The saved preference, or "system" when none is saved or storage is unavailable. */
export function readStoredPreference(): ThemePreference {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : "system";
  } catch {
    return "system";
  }
}

export function storePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Private mode or blocked storage: the preference lasts for this session only.
  }
}

function darkQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;
}

export function getSystemTheme(): ResolvedTheme {
  return darkQuery()?.matches ? "dark" : "light";
}

/** Calls `listener` whenever the operating-system color scheme changes. */
export function subscribeToSystemTheme(listener: (theme: ResolvedTheme) => void): () => void {
  const query = darkQuery();
  if (!query) return () => undefined;
  const onChange = (event: MediaQueryListEvent) => {
    listener(event.matches ? "dark" : "light");
  };
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

export function resolveTheme(preference: ThemePreference, system: ResolvedTheme): ResolvedTheme {
  return preference === "system" ? system : preference;
}

/**
 * Applies a theme to <html>: the `.dark` class, `color-scheme` and `data-theme`.
 * Transitions are suspended for one frame so every color swaps at once.
 */
export function applyTheme(theme: ResolvedTheme, root: HTMLElement = document.documentElement) {
  const isDark = theme === "dark";
  const changing = root.classList.contains("dark") !== isDark;
  if (changing) root.classList.add(SWITCHING_CLASS);
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = theme;
  root.dataset.theme = theme;
  if (changing) {
    // Reading a computed style flushes the new colors before transitions come back.
    void window.getComputedStyle(root).getPropertyValue("color");
    window.setTimeout(() => {
      root.classList.remove(SWITCHING_CLASS);
    }, 0);
  }
}
