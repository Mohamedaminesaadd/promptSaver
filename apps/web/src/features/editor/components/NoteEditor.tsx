import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Columns2, Download, Eye, GitMerge, History, PencilLine } from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useBlocker, useNavigate } from "react-router";
import { toast } from "sonner";

import { DiffView } from "@/components/common/DiffView";
import { MarkdownView } from "@/components/common/MarkdownView";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AttachmentPicker,
  attachmentsQuery,
  createAttachmentResolver,
  describeUploadError,
  embedTarget,
  useUploadAttachments,
} from "@/features/attachments";
import { RevisionHistory } from "@/features/revisions";
import { usePreferences } from "@/features/settings";
import { useHotkey } from "@/hooks/useHotkey";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { diffLines } from "@/lib/diff";
import { countWords, readingMinutes, splitFrontmatter } from "@/lib/markdown/frontmatter";
import { notePath } from "@/lib/routes";
import { SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { invalidateVaultLists } from "@/services/vault/queries";
import { vaultRepository } from "@/services/vault/vaultRepository";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { EditorMode, Note } from "@/types/api";

import type { NoteSession } from "../hooks/useNoteSession";
import type { CursorInfo, LinkTarget } from "../lib/extensions";
import { ConflictDialog, type ConflictChoice } from "./ConflictDialog";
import { EditorToolbar } from "./EditorToolbar";
import { MarkdownEditor } from "./MarkdownEditor";
import { StatusBar } from "./StatusBar";

const MODES: readonly { value: EditorMode; label: string; icon: typeof Eye }[] = [
  { value: "edit", label: "Edit", icon: PencilLine },
  { value: "split", label: "Split", icon: Columns2 },
  { value: "preview", label: "Preview", icon: Eye },
];

interface NoteEditorProps {
  session: NoteSession;
  /** Workspace controls shown before the title (explorer toggle on small screens). */
  leading?: ReactNode;
  /** Workspace controls after the actions (inspector toggle). */
  trailing?: ReactNode;
}

/**
 * The center pane: location, title, toolbar, the CodeMirror editor and its preview, and
 * the status bar (spec §5.2). Saving goes through the session's autosave; conflicts open
 * the conflict dialog and nothing is replaced until the user chooses.
 */
export function NoteEditor({ session, leading, trailing }: NoteEditorProps) {
  const { note, autosave, editorRef, canWrite } = session;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { preferences } = usePreferences();
  const storedMode = useWorkspaceStore((state) => state.editorMode);
  const setStoredMode = useWorkspaceStore((state) => state.setEditorMode);
  const wide = useMediaQuery("(min-width: 768px)");

  const preferredMode = storedMode ?? preferences.editor.default_mode;
  // Viewers read; phones have no room for split.
  const mode: EditorMode = !canWrite
    ? "preview"
    : !wide && preferredMode === "split"
      ? "edit"
      : preferredMode;
  const setMode = (next: EditorMode) => {
    setStoredMode(next);
    if (next !== "preview") requestAnimationFrame(() => editorRef.current?.focus());
  };
  const toggleMode = () => {
    setMode(mode === "preview" ? "edit" : "preview");
  };

  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [mergeBase, setMergeBase] = useState<Note | null>(null);
  const [mergeCompareOpen, setMergeCompareOpen] = useState(false);

  // A new conflict opens the dialog; closing it keeps the conflict (Resolve reopens it).
  const conflict = autosave.conflict;
  const [seenConflict, setSeenConflict] = useState(conflict);
  if (conflict !== seenConflict) {
    setSeenConflict(conflict);
    if (conflict) setConflictOpen(true);
  }
  if (!autosave.manual && mergeBase) setMergeBase(null);

  // Preview, counts and embeds follow the text a little behind the keyboard.
  const content = useDeferredValue(session.content);
  const body = useMemo(() => splitFrontmatter(content).body, [content]);
  const words = useMemo(() => countWords(body), [body]);

  // Embeds: links the server resolved, files uploaded now, then the vault's attachments.
  const [uploaded, setUploaded] = useState<ReadonlyMap<string, string>>(new Map());
  const hasEmbeds = body.includes("![");
  const attachments = useQuery({ ...attachmentsQuery, enabled: hasEmbeds });
  const resolveAttachment = useMemo(
    () =>
      createAttachmentResolver(note.outgoing_links, uploaded, attachments.data?.items ?? [], (id) =>
        vaultRepository.attachmentUrl(id),
      ),
    [note.outgoing_links, uploaded, attachments.data],
  );

  const upload = useUploadAttachments();
  const [uploading, setUploading] = useState(0);
  const onFiles = useCallback(
    (files: File[], position: number) => {
      if (!canWrite) return;
      setUploading((count) => count + files.length);
      upload.mutate(files, {
        onSuccess: (results) => {
          const embeds = results.map((result) => result.embed).join("\n");
          editorRef.current?.insertAt(position, embeds);
          setUploaded((previous) => {
            const next = new Map(previous);
            for (const result of results) {
              next.set(embedTarget(result.embed), result.id);
            }
            return next;
          });
        },
        onError: (error) => toast.error(describeUploadError(error)),
        onSettled: () => {
          setUploading((count) => Math.max(0, count - files.length));
        },
      });
    },
    [canWrite, editorRef, upload],
  );

  const onFollowLink = useCallback(
    (link: LinkTarget) => {
      if (link.kind === "url") {
        window.open(link.href, "_blank", "noopener,noreferrer");
        return;
      }
      void vaultRepository
        .resolveLink(link.target, note.id)
        .then((result) => {
          if (result.resolved && result.kind === "note" && result.id) {
            void navigate(notePath(result.id, result.fragment));
          } else if (result.resolved && result.kind === "attachment" && result.id) {
            window.open(vaultRepository.attachmentUrl(result.id), "_blank", "noopener,noreferrer");
          } else {
            toast.info(`No note matches “${link.target}”.`);
          }
        })
        .catch(() => toast.error("The link could not be resolved."));
    },
    [navigate, note.id],
  );

  const save = useCallback(() => {
    if (!canWrite) return;
    if (autosave.status === "conflict") {
      setConflictOpen(true);
      return;
    }
    void autosave.flush();
  }, [autosave, canWrite]);

  useHotkey(SHORTCUTS.save, save);
  useHotkey(SHORTCUTS.togglePreview, toggleMode, { enabled: canWrite });

  // Leaving the note with unsaved work: save first; ask when that is not possible.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      canWrite && currentLocation.pathname !== nextLocation.pathname && autosave.hasUnsavedWork(),
  );
  const blockerState = blocker.state;
  const latestBlocker = useRef(blocker);
  useEffect(() => {
    latestBlocker.current = blocker;
  });
  const proceeding = useRef(false);
  useEffect(() => {
    if (blockerState !== "blocked" || proceeding.current) return;
    if (autosave.status === "conflict") return;
    proceeding.current = true;
    void autosave.flush().then((ok) => {
      proceeding.current = false;
      // The user may have cancelled meanwhile: act on the blocker as it is now.
      const current = latestBlocker.current;
      if (ok && current.state === "blocked") current.proceed();
    });
  }, [autosave, blockerState]);

  const onChoose = async (choice: ConflictChoice) => {
    const server = autosave.conflict?.server ?? null;
    setResolving(true);
    const result = await session.resolveConflict(choice);
    setResolving(false);
    if (result === false) return;
    setConflictOpen(false);
    if (choice === "merge") setMergeBase(server);
    if (typeof result === "object") {
      if (server) {
        toast.success("Your version was saved as a new note.", {
          action: { label: "Open", onClick: () => void navigate(notePath(result.id)) },
        });
      } else {
        void navigate(notePath(result.id), { replace: true });
      }
    }
  };

  const conflictInfo = autosave.conflict;
  const showEditor = mode !== "preview";
  const showPreview = mode !== "edit";

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface" data-testid="note-editor">
      <header className="flex flex-col gap-2 border-b px-3 pt-3 pb-2 md:px-5">
        <div className="flex items-center gap-2">
          {leading}
          <NoteLocation path={note.path} />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {canWrite && <ModeSwitch mode={mode} onChange={setMode} allowSplit={wide} />}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-11 sm:size-(--control-height-sm)"
              aria-label="Version history"
              title="Version history"
              onClick={() => {
                setHistoryOpen(true);
              }}
            >
              <History aria-hidden="true" />
            </Button>
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="size-11 sm:size-(--control-height-sm)"
            >
              <a
                href={vaultRepository.downloadUrl(note.id)}
                download
                aria-label="Download Markdown file"
                title="Download Markdown file"
              >
                <Download aria-hidden="true" />
              </a>
            </Button>
            {trailing}
          </div>
        </div>
        <TitleField
          key={note.title}
          title={note.title}
          canWrite={canWrite}
          onCommit={session.rename}
        />
        {canWrite && showEditor && wide && (
          <EditorToolbar
            onFormat={(action) => editorRef.current?.format(action)}
            onHistory={(command) => editorRef.current?.run(command)}
            onInsertAttachment={() => {
              setPickerOpen(true);
            }}
          />
        )}
      </header>

      {autosave.manual && mergeBase && (
        <div
          role="note"
          className="flex flex-wrap items-center gap-2 border-b bg-info-subtle px-4 py-2 text-body-sm text-info-subtle-foreground"
        >
          <GitMerge aria-hidden="true" className="size-4" />
          <span className="flex-1">
            Merging by hand. Combine the two versions in the editor, then save. Autosave resumes
            after that save.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setMergeCompareOpen(true);
            }}
          >
            Compare with server
          </Button>
          <Button size="sm" onClick={save}>
            Save merge
          </Button>
        </div>
      )}

      {note.frontmatter_error && (
        <p
          role="alert"
          className="border-b bg-warning-subtle px-4 py-2 text-body-sm text-warning-subtle-foreground"
        >
          The frontmatter of this file is not valid YAML, so its properties are ignored. Fix it in
          the text; PromptOS does not rewrite it. ({note.frontmatter_error})
        </p>
      )}

      <div
        className={cn(
          "grid min-h-0 flex-1",
          showEditor && showPreview ? "grid-cols-2 divide-x" : "grid-cols-1",
        )}
      >
        <div className={cn("min-h-0", !showEditor && "hidden")}>
          <MarkdownEditor
            key={note.id}
            ref={editorRef}
            initialValue={session.initialContent}
            onChange={session.onEditorChange}
            onSave={save}
            onToggleMode={toggleMode}
            onBlur={() => {
              if (canWrite && autosave.status === "dirty" && !autosave.manual) {
                void autosave.flush();
              }
            }}
            onCursor={setCursor}
            onFiles={canWrite ? onFiles : undefined}
            onFollowLink={onFollowLink}
            lineNumbers={preferences.editor.line_numbers}
            wrap={preferences.editor.wrap_lines}
            readOnly={!canWrite}
            ariaLabel={`Content of ${note.title}`}
          />
        </div>
        {showPreview && (
          <div className="min-h-0 overflow-y-auto" data-testid="note-preview">
            <MarkdownView
              source={body}
              sourceId={note.id}
              resolveAttachment={resolveAttachment}
              allowExternalImages={preferences.preview.external_images}
              aria-label={`Preview of ${note.title}`}
              className="mx-auto max-w-(--layout-reading-max) px-5 py-6"
            />
          </div>
        )}
      </div>

      {canWrite && showEditor && !wide && (
        <EditorToolbar
          className="border-t bg-surface px-1"
          onFormat={(action) => editorRef.current?.format(action)}
          onHistory={(command) => editorRef.current?.run(command)}
          onInsertAttachment={() => {
            setPickerOpen(true);
          }}
        />
      )}

      <StatusBar
        status={autosave.status}
        manual={autosave.manual}
        canWrite={canWrite}
        words={words}
        readingMinutes={readingMinutes(words)}
        cursor={showEditor ? cursor : null}
        updatedAt={note.updated_at}
        uploading={uploading}
        onResolve={() => {
          setConflictOpen(true);
        }}
        onRetry={save}
      />

      {conflictInfo && (
        <ConflictDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          conflict={conflictInfo}
          local={session.content}
          busy={resolving}
          onChoose={(choice) => void onChoose(choice)}
        />
      )}

      <Dialog open={mergeCompareOpen && mergeBase !== null} onOpenChange={setMergeCompareOpen}>
        <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Server version and your text</DialogTitle>
            <DialogDescription>
              Lines marked removed are only in the server version; lines marked added are only in
              yours.
            </DialogDescription>
          </DialogHeader>
          {mergeBase && (
            <DiffView
              lines={diffLines(mergeBase.content, session.content)}
              oldLabel="Server version"
              newLabel="Your text"
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={
          blocker.state === "blocked" &&
          (autosave.status === "conflict" || autosave.status === "error")
        }
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave with unsaved changes?</DialogTitle>
            <DialogDescription>
              {autosave.status === "conflict"
                ? "This note has a conflict that is not resolved yet."
                : "Your latest changes could not be saved."}{" "}
              Your text stays in this browser as a draft and comes back when you open the note
              again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => blocker.proceed?.()}>
              Leave, keep draft
            </Button>
            <Button onClick={() => blocker.reset?.()}>Stay</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AttachmentPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        canUpload={canWrite}
        onInsert={(embed, result) => {
          editorRef.current?.insert(embed);
          if (result) {
            setUploaded((previous) => new Map(previous).set(embedTarget(embed), result.id));
          }
        }}
      />

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-[min(28rem,92vw)]">
          <SheetHeader>
            <SheetTitle>Version history</SheetTitle>
            <SheetDescription>
              Every save of “{note.title}”. Restoring adds a new version.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <RevisionHistory
              noteId={note.id}
              current={note}
              canWrite={canWrite}
              beforeChange={session.ensureSaved}
              onRestored={(restored) => {
                session.adoptServerNote(restored);
                void invalidateVaultLists(queryClient);
              }}
            />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function NoteLocation({ path }: { path: string }) {
  const folders = path.split("/").slice(0, -1);
  if (folders.length === 0) {
    return <span className="truncate text-caption text-muted-foreground">Vault</span>;
  }
  return (
    <nav aria-label="Note location" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
        <li className="shrink-0">Vault</li>
        {folders.map((folder, index) => (
          <li key={`${folder}-${String(index)}`} className="flex min-w-0 items-center gap-1">
            <span aria-hidden="true">/</span>
            <span className="truncate">{folder}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ModeSwitch({
  mode,
  onChange,
  allowSplit,
}: {
  mode: EditorMode;
  onChange: (mode: EditorMode) => void;
  allowSplit: boolean;
}) {
  return (
    <div role="group" aria-label="View" className="flex rounded-md bg-surface-muted p-0.5">
      {MODES.filter((item) => allowSplit || item.value !== "split").map((item) => {
        const Icon = item.icon;
        const active = item.value === mode;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            title={item.value === "preview" ? `${item.label} (toggle with ⌘/Ctrl+E)` : item.label}
            onClick={() => {
              onChange(item.value);
            }}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-sm px-2.5 text-label text-muted-foreground transition-colors sm:h-7",
              active && "bg-surface text-foreground shadow-raised",
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            <span className="sr-only sm:not-sr-only">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function TitleField({
  title,
  canWrite,
  onCommit,
}: {
  title: string;
  canWrite: boolean;
  onCommit: (title: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  const cancelled = useRef(false);
  if (!canWrite) {
    return <h1 className="truncate text-h2 text-foreground">{title}</h1>;
  }
  const commit = async (next: string) => {
    if (cancelled.current || next.trim() === title || !next.trim()) {
      cancelled.current = false;
      setValue(title);
      return;
    }
    setBusy(true);
    const ok = await onCommit(next);
    setBusy(false);
    if (!ok) setValue(title);
  };
  return (
    <h1 className="text-h2 text-foreground">
      <input
        value={value}
        disabled={busy}
        aria-label="Title"
        spellCheck
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onBlur={(event) => void commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
        className="w-full truncate rounded-sm bg-transparent"
      />
    </h1>
  );
}
