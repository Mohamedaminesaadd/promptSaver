import { useEffect } from "react";
import { create } from "zustand";

import { COMMAND_GROUPS, type AppCommand, type CommandGroupId } from "./types";

interface CommandRegistryState {
  commands: readonly AppCommand[];
  /** Adds (or replaces, by id) commands and returns a function that removes them. */
  register: (commands: readonly AppCommand[]) => () => void;
}

export const useCommandRegistry = create<CommandRegistryState>()((set) => ({
  commands: [],
  register: (incoming) => {
    const ids = new Set(incoming.map((command) => command.id));
    set((state) => ({
      commands: [...state.commands.filter((command) => !ids.has(command.id)), ...incoming],
    }));
    return () => {
      set((state) => ({
        commands: state.commands.filter(
          (command) => !(ids.has(command.id) && incoming.includes(command)),
        ),
      }));
    };
  },
}));

/**
 * Registers `commands` while the calling component is mounted. Pass a memoized array:
 * a new array re-registers.
 */
export function useRegisterCommands(commands: readonly AppCommand[]): void {
  const register = useCommandRegistry((state) => state.register);
  useEffect(() => register(commands), [register, commands]);
}

export interface CommandGroupView {
  id: CommandGroupId;
  label: string;
  commands: AppCommand[];
}

/** Commands grouped in COMMAND_GROUPS order, keeping registration order inside a group. */
export function groupCommands(commands: readonly AppCommand[]): CommandGroupView[] {
  return COMMAND_GROUPS.map(({ id, label }) => ({
    id,
    label,
    commands: commands.filter((command) => command.group === id),
  })).filter((group) => group.commands.length > 0);
}
