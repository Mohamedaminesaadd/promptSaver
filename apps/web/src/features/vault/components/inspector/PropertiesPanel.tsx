import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { useId, useState, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cleanTag, tagKey } from "@/lib/markdown/syntax";
import type { Note, NoteType } from "@/types/api";

import { NOTE_TYPES } from "../../lib/note-types";
import { ChipsField } from "./ChipsField";

/** Keys with their own controls, or managed by the server (spec §6.2). */
const STANDARD_KEYS = new Set([
  "id",
  "title",
  "tags",
  "aliases",
  "type",
  "favorite",
  "created",
  "updated",
]);
const KEY_PATTERN = /^[A-Za-z_][\w-]{0,63}$/;

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter(
        (item): item is string | number => typeof item === "string" || typeof item === "number",
      )
      .map(String);
  }
  if (typeof value === "string") {
    return value
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

type Scalar = string | number | boolean | null;

function isScalar(value: unknown): value is Scalar {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

/** Show a value that is not a scalar: lists of scalars inline, anything else as YAML-ish JSON. */
function describe(value: unknown): string {
  if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(", ");
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

interface PropertiesPanelProps {
  note: Note;
  canWrite: boolean;
  /** JSON Merge Patch through the metadata endpoint; resolves false when it failed. */
  onPatch: (patch: Record<string, unknown>) => Promise<boolean>;
}

/**
 * Frontmatter properties (spec §5.2, §6.2). Each change sends only the keys it changes
 * (JSON Merge Patch); the server edits the YAML in round-trip mode and keeps everything
 * else as written. Invalid YAML is shown, never rewritten.
 */
export function PropertiesPanel({ note, canWrite, onPatch }: PropertiesPanelProps) {
  const ids = { type: useId(), favorite: useId(), title: useId() };
  const invalid = note.frontmatter_error !== null;
  const editable = canWrite && !invalid;
  const frontmatter = note.frontmatter;

  const fmTags = stringList(frontmatter.tags);
  const fmTagKeys = new Set(fmTags.map(tagKey));
  const inlineTags = note.tags.filter((tag) => !fmTagKeys.has(tagKey(tag)));
  const aliases = stringList(frontmatter.aliases);
  const custom = Object.entries(frontmatter).filter(([key]) => !STANDARD_KEYS.has(key));

  if (invalid) {
    return (
      <div
        role="alert"
        className="flex gap-2 rounded-md border border-warning/30 bg-warning-subtle p-3 text-body-sm text-warning-subtle-foreground"
      >
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">The frontmatter is not valid YAML.</p>
          <p>
            Properties cannot be edited until it is fixed in the text. PromptOS never rewrites it
            for you.
          </p>
          <p className="font-mono text-caption break-words">{note.frontmatter_error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <TitleProperty
        id={ids.title}
        note={note}
        disabled={!editable}
        onCommit={(title) => onPatch({ title: title || null })}
      />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.type} className="text-caption text-muted-foreground">
          Type
        </Label>
        <Select
          value={note.type}
          disabled={!editable}
          onValueChange={(value) => {
            if (value !== note.type) void onPatch({ type: value });
          }}
        >
          <SelectTrigger id={ids.type} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(NOTE_TYPES) as NoteType[]).map((type) => (
              <SelectItem key={type} value={type}>
                {NOTE_TYPES[type].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={ids.favorite} className="text-body-sm text-foreground">
          Favorite
        </Label>
        <Switch
          id={ids.favorite}
          checked={note.favorite}
          disabled={!editable}
          onCheckedChange={(favorite) => void onPatch({ favorite })}
        />
      </div>

      <ChipsField
        label="Tags"
        prefix="#"
        values={fmTags}
        readOnlyValues={inlineTags}
        disabled={!editable}
        placeholder="Add a tag"
        normalize={cleanTag}
        onChange={(tags) => void onPatch({ tags })}
      />

      <ChipsField
        label="Aliases"
        values={aliases}
        disabled={!editable}
        placeholder="Another name for links"
        onChange={(next) => void onPatch({ aliases: next })}
      />

      <div className="flex flex-col gap-2">
        <h4 className="text-caption font-medium text-muted-foreground">Other properties</h4>
        {custom.length === 0 && (
          <p className="text-caption text-muted-foreground">No other properties.</p>
        )}
        <dl className="flex flex-col gap-2">
          {custom.map(([key, value]) => (
            <CustomProperty
              key={key}
              name={key}
              value={value}
              disabled={!editable}
              onSave={(next) => onPatch({ [key]: next })}
              onRemove={() => onPatch({ [key]: null })}
            />
          ))}
        </dl>
        {editable && (
          <AddProperty
            existing={new Set(Object.keys(frontmatter))}
            onAdd={(key, value) => onPatch({ [key]: value })}
          />
        )}
      </div>
    </div>
  );
}

function TitleProperty({
  id,
  note,
  disabled,
  onCommit,
}: {
  id: string;
  note: Note;
  disabled: boolean;
  onCommit: (title: string) => Promise<boolean>;
}) {
  const stored = typeof note.frontmatter.title === "string" ? note.frontmatter.title : "";
  const [value, setValue] = useState(stored);
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    setValue(stored);
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-caption text-muted-foreground">
        Title property
      </Label>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        placeholder={`${note.title} (from the file name)`}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setValue(stored);
        }}
        onBlur={() => {
          const next = value.trim();
          if (next === stored) return;
          void onCommit(next).then((ok) => {
            if (!ok) setValue(stored);
          });
        }}
      />
    </div>
  );
}

function parseValue(text: string): Scalar {
  const trimmed = text.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed) && trimmed.length < 16) return Number(trimmed);
  return text;
}

function CustomProperty({
  name,
  value,
  disabled,
  onSave,
  onRemove,
}: {
  name: string;
  value: unknown;
  disabled: boolean;
  onSave: (value: Scalar) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const scalar = isScalar(value);
  const shown = scalar ? (value === null ? "" : String(value)) : describe(value);
  const [draft, setDraft] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setDraft(shown);
  }
  const id = useId();

  return (
    <div className="flex flex-col gap-1">
      <dt>
        <label htmlFor={id} className="font-mono text-caption text-muted-foreground">
          {name}
        </label>
      </dt>
      <dd className="flex items-center gap-1">
        {scalar && typeof value === "boolean" ? (
          <Switch
            id={id}
            checked={value}
            disabled={disabled}
            onCheckedChange={(checked) => void onSave(checked)}
          />
        ) : (
          <Input
            id={id}
            value={draft}
            disabled={disabled || !scalar}
            title={scalar ? undefined : "Lists and nested values are edited in the text."}
            className="h-8"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setDraft(shown);
            }}
            onBlur={() => {
              if (!scalar || draft === shown) return;
              void onSave(typeof value === "string" ? draft : parseValue(draft)).then((ok) => {
                if (!ok) setDraft(shown);
              });
            }}
          />
        )}
        {!disabled && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto size-9 text-muted-foreground md:size-8"
            aria-label={`Remove property ${name}`}
            onClick={() => void onRemove()}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </dd>
    </div>
  );
}

function AddProperty({
  existing,
  onAdd,
}: {
  existing: ReadonlySet<string>;
  onAdd: (key: string, value: Scalar) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ids = { key: useId(), value: useId() };

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" />
        Add property
      </Button>
    );
  }

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = key.trim();
    if (!KEY_PATTERN.test(name)) {
      setError("Use letters, digits, - and _, starting with a letter.");
      return;
    }
    if (STANDARD_KEYS.has(name) || existing.has(name)) {
      setError("This property already exists or has its own field.");
      return;
    }
    void onAdd(name, parseValue(value)).then((ok) => {
      if (ok) {
        setKey("");
        setValue("");
        setError(null);
        setOpen(false);
      }
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-md border p-2" noValidate>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.key} className="text-caption text-muted-foreground">
            Name
          </Label>
          <Input
            id={ids.key}
            value={key}
            autoFocus
            className="h-8"
            aria-invalid={error !== null}
            onChange={(event) => {
              setKey(event.target.value);
              setError(null);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.value} className="text-caption text-muted-foreground">
            Value
          </Label>
          <Input
            id={ids.value}
            value={value}
            className="h-8"
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
        </div>
      </div>
      {error && <p className="text-caption text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Add
        </Button>
      </div>
    </form>
  );
}
