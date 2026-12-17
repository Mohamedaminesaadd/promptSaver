import type { LucideIcon } from "lucide-react";
import type { NavigateFunction } from "react-router";

import type { Shortcut } from "@/lib/shortcuts";

/** Groups in display order. Features add theirs here when they register commands. */
export const COMMAND_GROUPS = [
  { id: "navigation", label: "Go to" },
  { id: "general", label: "General" },
  { id: "vault", label: "Vault" },
  { id: "appearance", label: "Appearance" },
] as const;

export type CommandGroupId = (typeof COMMAND_GROUPS)[number]["id"];

/** What a command receives when it runs. */
export interface CommandContext {
  navigate: NavigateFunction;
}

/**
 * A command in the palette. `run` must perform the real action; a feature that is not
 * implemented yet does not register a command.
 */
export interface AppCommand {
  /** Unique, stable id, e.g. "navigation.vault". Registering the same id replaces it. */
  id: string;
  title: string;
  group: CommandGroupId;
  icon?: LucideIcon;
  /** Extra words that should find this command. */
  keywords?: readonly string[];
  /** Shown next to the command; the shortcut itself is bound elsewhere. */
  shortcut?: Shortcut;
  run: (context: CommandContext) => void | Promise<void>;
}
