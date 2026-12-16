import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { KeyboardShortcut } from "@/components/common/KeyboardShortcut";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { useOverlay, useOverlayStore } from "@/stores/overlay-store";

import { groupCommands, useCommandRegistry } from "../registry";
import type { AppCommand } from "../types";

/** Ctrl/⌘ K. Lists every registered command, grouped; Enter runs the highlighted one. */
export function CommandPalette() {
  const dialog = useOverlay("command-palette");
  const close = useOverlayStore((state) => state.close);
  const commands = useCommandRegistry((state) => state.commands);
  const groups = useMemo(() => groupCommands(commands), [commands]);
  const navigate = useNavigate();
  const [search, setSearch] = useState("");

  const run = (command: AppCommand) => {
    close("command-palette");
    setSearch("");
    Promise.resolve(command.run({ navigate })).catch((error: unknown) => {
      toast.error(`“${command.title}” failed`, {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  return (
    <CommandDialog
      open={dialog.open}
      onOpenChange={(open) => {
        if (!open) setSearch("");
        dialog.onOpenChange(open);
      }}
      title="Command palette"
      description="Type to filter commands. Use the arrow keys to choose and Enter to run."
    >
      <Command loop label="Search commands">
        <CommandInput
          value={search}
          onValueChange={setSearch}
          placeholder="Type a command or search…"
        />
        <div aria-live="polite">
          <CommandEmpty>
            No commands match “<span className="text-foreground">{search}</span>”.
          </CommandEmpty>
        </div>
        <CommandList label="Commands">
          {groups.map((group) => (
            <CommandGroup key={group.id} heading={group.label}>
              {group.commands.map((command) => {
                const Icon = command.icon;
                return (
                  <CommandItem
                    key={command.id}
                    value={command.title}
                    keywords={command.keywords ? [...command.keywords] : undefined}
                    onSelect={() => {
                      run(command);
                    }}
                  >
                    {Icon && <Icon aria-hidden="true" />}
                    <span className="truncate">{command.title}</span>
                    {command.shortcut && (
                      <CommandShortcut>
                        <KeyboardShortcut shortcut={command.shortcut} />
                      </CommandShortcut>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ))}
        </CommandList>
        <CommandFooter className="hidden sm:flex">
          <span>
            <span aria-hidden="true">↑↓</span> navigate
          </span>
          <span>
            <span aria-hidden="true">↵</span> run
          </span>
          <span>esc close</span>
        </CommandFooter>
      </Command>
    </CommandDialog>
  );
}
