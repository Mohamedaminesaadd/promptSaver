import { useId, type ReactNode } from "react";
import { toast } from "sonner";

import { Panel } from "@/components/common/Panel";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { EditorMode, UserPreferencesPatch } from "@/types/api";

import { usePreferences, useUpdatePreferences } from "../api";

const MODE_LABEL: Record<EditorMode, string> = {
  edit: "Edit",
  preview: "Preview",
  split: "Split",
};

function isEditorMode(value: string): value is EditorMode {
  return value === "edit" || value === "preview" || value === "split";
}

/** Editor and preview preferences, saved to the account (they follow you across devices). */
export function EditorPreferencesPanel() {
  const { preferences, isLoading } = usePreferences();
  const update = useUpdatePreferences();
  const ids = {
    lineNumbers: useId(),
    wrap: useId(),
    mode: useId(),
    images: useId(),
    imagesHint: useId(),
  };

  const save = (patch: UserPreferencesPatch) => {
    update.mutate(patch, {
      onError: () => toast.error("The preference could not be saved."),
    });
  };

  return (
    <>
      <Panel title="Editor" description="Saved to your account, on every device.">
        <div className="flex flex-col divide-y">
          <Row id={ids.lineNumbers} label="Line numbers" hint="Show line numbers beside the text.">
            <Switch
              id={ids.lineNumbers}
              checked={preferences.editor.line_numbers}
              disabled={isLoading}
              onCheckedChange={(line_numbers) => {
                save({ editor: { line_numbers } });
              }}
            />
          </Row>
          <Row id={ids.wrap} label="Wrap long lines" hint="Otherwise long lines scroll sideways.">
            <Switch
              id={ids.wrap}
              checked={preferences.editor.wrap_lines}
              disabled={isLoading}
              onCheckedChange={(wrap_lines) => {
                save({ editor: { wrap_lines } });
              }}
            />
          </Row>
          <Row id={ids.mode} label="Open notes in" hint="The editor remembers your last choice.">
            <Select
              value={preferences.editor.default_mode}
              disabled={isLoading}
              onValueChange={(value) => {
                if (isEditorMode(value)) save({ editor: { default_mode: value } });
              }}
            >
              <SelectTrigger id={ids.mode} className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(MODE_LABEL) as EditorMode[]).map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {MODE_LABEL[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
        </div>
      </Panel>
      <Panel title="Preview" description="How rendered Markdown behaves.">
        <Row
          id={ids.images}
          hintId={ids.imagesHint}
          label="Load external images"
          hint="Images from other sites stay blocked by default: loading one tells that site your address and when you read the note."
        >
          <Switch
            id={ids.images}
            aria-describedby={ids.imagesHint}
            checked={preferences.preview.external_images}
            disabled={isLoading}
            onCheckedChange={(external_images) => {
              save({ preview: { external_images } });
            }}
          />
        </Row>
      </Panel>
    </>
  );
}

function Row({
  id,
  hintId,
  label,
  hint,
  children,
}: {
  id: string;
  hintId?: string;
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        <p id={hintId} className="text-body-sm text-muted-foreground">
          {hint}
        </p>
      </div>
      {children}
    </div>
  );
}
