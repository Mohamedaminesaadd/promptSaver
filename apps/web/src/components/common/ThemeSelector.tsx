import { THEME_OPTIONS } from "@/components/common/theme-options";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/theme-store";

/** Light / Dark / System as a native radio group (arrow keys move between options). */
export function ThemeSelector({ className }: { className?: string }) {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="sr-only">Theme</legend>
      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className={cn(
              "flex min-h-(--touch-target) cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border bg-surface px-3 py-3 text-label text-muted-foreground transition-[border-color,color,background-color] duration-(--duration-fast) ease-standard hover:text-foreground has-checked:border-primary has-checked:bg-accent has-checked:text-foreground has-focus-visible:outline-(length:--focus-ring-width) has-focus-visible:outline-offset-(length:--focus-ring-offset) has-focus-visible:outline-ring",
            )}
          >
            <input
              type="radio"
              name="theme-preference"
              value={value}
              checked={preference === value}
              onChange={() => {
                setPreference(value);
              }}
              className="sr-only"
            />
            <Icon className="size-5" aria-hidden="true" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
