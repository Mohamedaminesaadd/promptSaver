import { CopyPlus, GitMerge, ServerCrash, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { DiffView } from "@/components/common/DiffView";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { diffLines } from "@/lib/diff";
import { formatDateTime } from "@/lib/format";

import type { ConflictInfo } from "../hooks/useAutosave";

export type ConflictChoice = "keep-mine" | "use-server" | "save-copy" | "merge";

interface ConflictDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflict: ConflictInfo;
  /** The local text now (it may have changed since the conflict). */
  local: string;
  busy: boolean;
  onChoose: (choice: ConflictChoice) => void;
}

/**
 * A save lost against a newer version (409). Both versions stay intact until the user
 * chooses: nothing here runs on its own. The server also kept the local text as a
 * conflict copy, and this browser keeps it as a draft.
 */
export function ConflictDialog({
  open,
  onOpenChange,
  conflict,
  local,
  busy,
  onChoose,
}: ConflictDialogProps) {
  const server = conflict.server;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const lines = useMemo(() => (server ? diffLines(server.content, local) : []), [server, local]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setConfirmDiscard(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>This note changed somewhere else</DialogTitle>
          <DialogDescription>
            {server
              ? `Someone (or another device) saved a newer version${
                  server.updated_at ? ` at ${formatDateTime(server.updated_at)}` : ""
                } while you were editing. Your text is safe: compare the two versions and choose what to keep.`
              : "The note was moved to the trash or deleted while you were editing. Your text is safe: save it as a new note."}
          </DialogDescription>
        </DialogHeader>

        {server ? (
          <Tabs defaultValue="compare" className="flex min-h-0 flex-1 flex-col">
            <TabsList aria-label="Versions">
              <TabsTrigger value="compare">Compare</TabsTrigger>
              <TabsTrigger value="mine">Your version</TabsTrigger>
              <TabsTrigger value="server">Server version</TabsTrigger>
            </TabsList>
            <TabsContent value="compare" className="flex min-h-0 flex-1 flex-col">
              <DiffView lines={lines} oldLabel="Server version" newLabel="Your version" />
            </TabsContent>
            <TabsContent value="mine" className="min-h-0 flex-1">
              <VersionText label="Your version" text={local} />
            </TabsContent>
            <TabsContent value="server" className="min-h-0 flex-1">
              <VersionText label="Server version" text={server.content} />
            </TabsContent>
          </Tabs>
        ) : (
          <div className="flex items-center gap-3 rounded-md border bg-surface-muted p-4 text-body text-foreground">
            <ServerCrash aria-hidden="true" className="size-5 text-muted-foreground" />
            The server no longer has this note.
          </div>
        )}

        {confirmDiscard ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-md border border-destructive/25 bg-destructive-subtle p-3 sm:flex-row sm:items-center"
          >
            <p className="flex-1 text-body text-foreground">
              Replace your text with the server version? Your changes will be removed from the
              editor (the server keeps a conflict copy).
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirmDiscard(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  onChoose("use-server");
                }}
              >
                Use server version
              </Button>
            </div>
          </div>
        ) : (
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  onChoose("save-copy");
                }}
              >
                <CopyPlus aria-hidden="true" />
                Save mine as a new note
              </Button>
              {server && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    onChoose("merge");
                  }}
                >
                  <GitMerge aria-hidden="true" />
                  Merge by hand
                </Button>
              )}
            </div>
            {server && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setConfirmDiscard(true);
                  }}
                >
                  Use server version
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    onChoose("keep-mine");
                  }}
                >
                  <Upload aria-hidden="true" />
                  Keep my version
                </Button>
              </div>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function VersionText({ label, text }: { label: string; text: string }) {
  return (
    <pre
      className="h-full max-h-[50dvh] overflow-auto rounded-md border bg-surface p-3 font-mono text-code break-all whitespace-pre-wrap text-foreground"
      aria-label={label}
      // Scrollable regions must be reachable from the keyboard.
      tabIndex={0}
    >
      {text}
    </pre>
  );
}
