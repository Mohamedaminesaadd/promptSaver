import { X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

interface ChipsFieldProps {
  label: string;
  values: readonly string[];
  /** Values that come from elsewhere (inline #tags) and cannot be removed here. */
  readOnlyValues?: readonly string[];
  disabled?: boolean;
  placeholder?: string;
  prefix?: string;
  /** Clean one entered value; null rejects it. */
  normalize?: (value: string) => string | null;
  onChange: (values: string[]) => void;
}

/** A list of short values (tags, aliases): Enter or comma adds, × removes. */
export function ChipsField({
  label,
  values,
  readOnlyValues = [],
  disabled = false,
  placeholder,
  prefix = "",
  normalize = (value) => value.trim() || null,
  onChange,
}: ChipsFieldProps) {
  const [draft, setDraft] = useState("");
  const id = useId();

  const add = () => {
    const additions = draft
      .split(",")
      .map((value) => normalize(value))
      .filter((value): value is string => value !== null);
    setDraft("");
    const known = new Set(values.map((value) => value.toLowerCase()));
    const fresh = additions.filter((value) => {
      const key = value.toLowerCase();
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    if (fresh.length > 0) onChange([...values, ...fresh]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    } else if (event.key === "Backspace" && draft === "" && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-caption font-medium text-muted-foreground">
        {label}
      </label>
      <div
        className={cn(
          "flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-input bg-surface px-1.5 py-1 focus-within:ring-2 focus-within:ring-ring",
          disabled && "opacity-60",
        )}
      >
        {values.map((value) => (
          <span
            key={value}
            className="inline-flex max-w-full items-center gap-0.5 rounded-sm bg-surface-muted py-0.5 pr-0.5 pl-1.5 text-caption text-foreground"
          >
            <span className="truncate">
              {prefix}
              {value}
            </span>
            {!disabled && (
              <button
                type="button"
                aria-label={`Remove ${prefix}${value}`}
                onClick={() => {
                  onChange(values.filter((item) => item !== value));
                }}
                className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground md:size-4"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            )}
          </span>
        ))}
        {readOnlyValues.map((value) => (
          <span
            key={`inline-${value}`}
            title="From the note's text"
            className="inline-flex items-center rounded-sm border border-dashed px-1.5 py-0.5 text-caption text-muted-foreground"
          >
            {prefix}
            {value}
          </span>
        ))}
        {!disabled && (
          <input
            id={id}
            value={draft}
            placeholder={values.length === 0 ? placeholder : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onBlur={add}
            className="min-w-20 flex-1 bg-transparent px-1 py-0.5 text-body-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        )}
      </div>
    </div>
  );
}
