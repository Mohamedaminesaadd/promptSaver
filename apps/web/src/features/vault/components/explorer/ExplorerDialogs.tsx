import { useQuery } from "@tanstack/react-query";
import { Folder, FolderRoot } from "lucide-react";
import { useId, useMemo, useState, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { treeQuery } from "@/services/vault/queries";
import type { TreeNode } from "@/types/api";

import { isWithin, validateName } from "../../lib/paths";

interface NameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  initialValue?: string;
  submitLabel: string;
  /** Resolve true to close the dialog. */
  onSubmit: (value: string) => Promise<boolean>;
}

/** Ask for a name (new note, new folder, rename). */
export function NameDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  initialValue = "",
  submitLabel,
  onSubmit,
}: NameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <NameForm
            title={title}
            description={description}
            label={label}
            initialValue={initialValue}
            submitLabel={submitLabel}
            onCancel={() => {
              onOpenChange(false);
            }}
            onSubmit={onSubmit}
            onDone={() => {
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  description,
  label,
  initialValue,
  submitLabel,
  onCancel,
  onSubmit,
  onDone,
}: Omit<NameDialogProps, "open" | "onOpenChange" | "initialValue"> & {
  initialValue: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validateName(value);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    const ok = await onSubmit(value.trim());
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          value={value}
          autoFocus
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
          }}
        />
        {error && (
          <p id={`${id}-error`} className="text-body-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

interface MoveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What is moved, for the title. */
  name: string;
  /** A folder being moved cannot go into itself. */
  movingFolder?: string;
  currentFolder: string;
  onMove: (folder: string) => Promise<boolean>;
}

/** Choose a destination folder. */
export function MoveDialog({
  open,
  onOpenChange,
  name,
  movingFolder,
  currentFolder,
  onMove,
}: MoveDialogProps) {
  const tree = useQuery({ ...treeQuery(), enabled: open });
  const [selected, setSelected] = useState(currentFolder);
  const [busy, setBusy] = useState(false);
  const folders = useMemo(() => flattenFolders(tree.data), [tree.data]);
  const choices = folders.filter((folder) => !movingFolder || !isWithin(folder.path, movingFolder));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setSelected(currentFolder);
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move “{name}”</DialogTitle>
          <DialogDescription>Links to it are updated automatically.</DialogDescription>
        </DialogHeader>
        <div
          role="listbox"
          aria-label="Destination folder"
          className="min-h-0 flex-1 overflow-y-auto rounded-md border p-1"
        >
          {[{ path: "", name: "Vault root", depth: 0 }, ...choices].map((folder) => {
            const active = folder.path === selected;
            const Icon = folder.path ? Folder : FolderRoot;
            return (
              <div
                key={folder.path || "/"}
                role="option"
                tabIndex={0}
                aria-selected={active}
                onClick={() => {
                  setSelected(folder.path);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelected(folder.path);
                  }
                }}
                style={{ paddingInlineStart: `${String(0.5 + folder.depth * 0.875)}rem` }}
                className={cn(
                  "flex min-h-9 cursor-pointer items-center gap-2 rounded-sm pr-2 text-body-sm text-foreground hover:bg-accent",
                  active && "bg-accent font-medium text-accent-foreground",
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{folder.name}</span>
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={selected === currentFolder}
            onClick={() => {
              setBusy(true);
              void onMove(selected).then((ok) => {
                setBusy(false);
                if (ok) onOpenChange(false);
              });
            }}
          >
            Move here
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function flattenFolders(
  node: TreeNode | undefined,
  depth = 1,
): { path: string; name: string; depth: number }[] {
  if (!node) return [];
  return node.folders.flatMap((folder) => [
    { path: folder.path, name: folder.name, depth },
    ...flattenFolders(folder, depth + 1),
  ]);
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<boolean>;
}

/** Confirm a destructive action (moving to the trash). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            loading={busy}
            onClick={() => {
              setBusy(true);
              void onConfirm().then((ok) => {
                setBusy(false);
                if (ok) onOpenChange(false);
              });
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
