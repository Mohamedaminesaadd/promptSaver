import { Monitor, Moon, PanelLeft, Search, Sun } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";

import { PRIMARY_NAVIGATION, SECONDARY_NAVIGATION } from "@/app/navigation";
import { useRegisterCommands, type AppCommand } from "@/features/command-palette";
import { SHORTCUTS } from "@/lib/shortcuts";
import type { ThemePreference } from "@/lib/theme";
import { useLayoutStore } from "@/stores/layout-store";
import { useOverlayStore } from "@/stores/overlay-store";
import { useThemeStore } from "@/stores/theme-store";

const THEME_COMMANDS: readonly { preference: ThemePreference; title: string; icon: typeof Sun }[] =
  [
    { preference: "light", title: "Use light theme", icon: Sun },
    { preference: "dark", title: "Use dark theme", icon: Moon },
    { preference: "system", title: "Match system theme", icon: Monitor },
  ];

const THEME_TOAST: Record<ThemePreference, string> = {
  light: "Light theme on",
  dark: "Dark theme on",
  system: "Theme follows your system",
};

/**
 * Commands that work in every phase: navigation, search, sidebar and theme. Features
 * register their own commands (with real actions) as they ship.
 */
export function buildCoreCommands(): AppCommand[] {
  const navigation = [...PRIMARY_NAVIGATION, ...SECONDARY_NAVIGATION].map(
    (destination): AppCommand => ({
      id: `navigation.${destination.id}`,
      title: destination.label,
      group: "navigation",
      icon: destination.icon,
      keywords: [destination.shortLabel, "go", "open"],
      run: ({ navigate }) => navigate(destination.path),
    }),
  );

  const general: AppCommand[] = [
    {
      id: "general.search",
      title: "Search workspace",
      group: "general",
      icon: Search,
      keywords: ["find", "notes"],
      shortcut: SHORTCUTS.search,
      run: () => {
        useOverlayStore.getState().open("search");
      },
    },
    {
      id: "general.toggle-sidebar",
      title: "Toggle sidebar",
      group: "general",
      icon: PanelLeft,
      keywords: ["collapse", "expand", "navigation"],
      run: () => {
        useLayoutStore.getState().toggleSidebar();
      },
    },
  ];

  const appearance = THEME_COMMANDS.map(({ preference, title, icon }): AppCommand => ({
    id: `appearance.theme.${preference}`,
    title,
    group: "appearance",
    icon,
    keywords: ["theme", "appearance", "mode", preference],
    run: () => {
      useThemeStore.getState().setPreference(preference);
      toast(THEME_TOAST[preference]);
    },
  }));

  return [...navigation, ...general, ...appearance];
}

/** Registers the core commands for as long as the shell is mounted. */
export function useCoreCommands(): void {
  const commands = useMemo(() => buildCoreCommands(), []);
  useRegisterCommands(commands);
}
