import { create } from "zustand";

import {
  applyTheme,
  getSystemTheme,
  isThemePreference,
  readStoredPreference,
  resolveTheme,
  storePreference,
  subscribeToSystemTheme,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

/**
 * The single owner of the theme. Components read it through `useThemeStore` and
 * `useResolvedTheme`; nothing else touches the `.dark` class or the stored preference.
 */
interface ThemeState {
  preference: ThemePreference;
  systemTheme: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
}

export const useThemeStore = create<ThemeState>()((set) => ({
  preference: readStoredPreference(),
  systemTheme: getSystemTheme(),
  setPreference: (preference) => {
    storePreference(preference);
    set({ preference });
  },
}));

export function selectResolvedTheme(state: Pick<ThemeState, "preference" | "systemTheme">) {
  return resolveTheme(state.preference, state.systemTheme);
}

export function useResolvedTheme(): ResolvedTheme {
  return useThemeStore(selectResolvedTheme);
}

/**
 * Keeps <html> in sync with the store, follows operating-system changes while the
 * preference is "system", and picks up changes made in other tabs. Call once at startup.
 */
export function startThemeSync(): () => void {
  applyTheme(selectResolvedTheme(useThemeStore.getState()));

  const unsubscribeStore = useThemeStore.subscribe((state, previous) => {
    const next = selectResolvedTheme(state);
    if (next !== selectResolvedTheme(previous)) applyTheme(next);
  });

  const unsubscribeSystem = subscribeToSystemTheme((systemTheme) => {
    useThemeStore.setState({ systemTheme });
  });

  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    useThemeStore.setState({
      preference: isThemePreference(event.newValue) ? event.newValue : "system",
    });
  };
  window.addEventListener("storage", onStorage);

  return () => {
    unsubscribeStore();
    unsubscribeSystem();
    window.removeEventListener("storage", onStorage);
  };
}
