import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import type { PromptVariableSpec } from "../lib/variables";

const CLEAR = "__clear__";

interface VariableFormProps {
  variables: readonly PromptVariableSpec[];
  values: Readonly<Record<string, string>>;
  /** Field errors (missing required, wrong kind), shown after a copy attempt or live. */
  errors: Readonly<Record<string, string>>;
  onChange: (name: string, value: string) => void;
}

/** One field per variable, typed by its metadata (spec §6.7). */
export function VariableForm({ variables, values, errors, onChange }: VariableFormProps) {
  if (variables.length === 0) {
    return (
      <p className="text-body-sm text-muted-foreground">
        This prompt has no variables. Write <code className="font-mono">{"{{name}}"}</code> in it to
        add one.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {variables.map((variable) => (
        <VariableField
          key={variable.name}
          variable={variable}
          value={values[variable.name] ?? ""}
          error={errors[variable.name]}
          onChange={(value) => {
            onChange(variable.name, value);
          }}
        />
      ))}
    </div>
  );
}

function VariableField({
  variable,
  value,
  error,
  onChange,
}: {
  variable: PromptVariableSpec;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const hasHint = Boolean(variable.description) || variable.default !== null;
  const describedBy = [hasHint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");
  const common = {
    id,
    "aria-invalid": error !== undefined,
    "aria-required": variable.required,
    "aria-describedby": describedBy || undefined,
  };
  const placeholder = variable.default ?? undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="flex items-center gap-1">
        <span className="font-mono text-body-sm">{variable.name}</span>
        {variable.required && (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        )}
        {variable.required && <span className="sr-only">(required)</span>}
      </Label>
      {variable.type === "multiline" ? (
        <Textarea
          {...common}
          value={value}
          rows={4}
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      ) : variable.type === "select" ? (
        <Select
          value={value || CLEAR}
          onValueChange={(next) => {
            onChange(next === CLEAR ? "" : next);
          }}
        >
          <SelectTrigger {...common} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={CLEAR}>
              {variable.default !== null ? `Default (${variable.default})` : "Choose…"}
            </SelectItem>
            {variable.options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          {...common}
          value={value}
          inputMode={variable.type === "number" ? "decimal" : undefined}
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      )}
      {hasHint && (
        <p id={hintId} className="text-caption text-muted-foreground">
          {variable.description}
          {variable.description && variable.default !== null && " · "}
          {variable.default !== null && `Default: ${variable.default}`}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
