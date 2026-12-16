import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

import type { ThemePreference } from "@/lib/theme";

/** The three theme choices, shared by the theme menu, selector and commands. */
export const THEME_OPTIONS: readonly {
  value: ThemePreference;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];
