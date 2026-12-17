import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Copy,
  CopyPlus,
  Download,
  FileQuestion,
  History,
  Info,
  PencilLine,
  Star,
} from "lucide-react";
import { useMemo, useState, type SubmitEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { Badge } from "@/components/ui/badge";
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
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth";
import { RevisionHistory, useNameRevision } from "@/features/revisions";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { formatCount, formatRelativeTime } from "@/lib/format";
import { notePath, promptPath } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { PromptDetail } from "@/types/api";

import { invalidatePrompts, promptDetailQuery, useRecordPromptUsage } from "../api";
import { missingRequired, renderPrompt, type PromptVariableSpec } from "../lib/variables";
import { VariableForm } from "./VariableForm";

/** One prompt (spec §5.4): fill in variables, preview, copy, export and its history. */
export function PromptDetailView({ noteId }: { noteId: string }) {
  const query = useQuery(promptDetailQuery(noteId));
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading prompt">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <EmptyState
          icon={FileQuestion}
          title="This prompt does not exist"
          description="It may have been deleted, or the note is no longer of type prompt."
          primaryAction={
            <Button asChild variant="outline">
              <Link to="/prompts">Back to prompts</Link>
            </Button>
          }
        />
      );
    }
    return (
      <ErrorState
        title="The prompt could not be loaded"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <PromptWorkbench key={noteId} prompt={query.data} />;
}

function PromptWorkbench({ prompt }: { prompt: PromptDetail }) {
  const session = useSession();
  const canWrite = session.vault !== null && session.vault.role !== "viewer";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const usage = useRecordPromptUsage(prompt.note.id);
  const note = prompt.note;
  useDocumentTitle(note.title);

  const variables = prompt.variables as PromptVariableSpec[];
  const [values, setValues] = useState<Record<string, string>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [namingOpen, setNamingOpen] = useState(false);

  const result = useMemo(
    () => renderPrompt(prompt.prompt_text, variables, values),
    [prompt.prompt_text, variables, values],
  );
  const missing = missingRequired(variables, result);
  const errors: Record<string, string> = {};
  for (const item of result.invalid) errors[item.name] = item.message;
  if (showErrors) for (const name of missing) errors[name] = "Required.";

  const sentValues = () =>
    Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error("The clipboard is not available here.");
      return;
    }
    toast.success(`${what} copied`);
    usage.mutate({ action: "copy", revision: note.revision, variables: sentValues() });
  };

  const copyRendered = () => {
    if (missing.length > 0 || result.invalid.length > 0) {
      setShowErrors(true);
      toast.error(
        missing.length > 0
          ? `Fill in ${missing.map((name) => `“${name}”`).join(", ")} first.`
          : "Fix the highlighted values first.",
      );
      return;
    }
    void copy(result.rendered, "Prompt");
  };

  const exportFile = () => {
    const link = document.createElement("a");
    link.href = vaultRepository.downloadUrl(note.id);
    link.download = "";
    link.click();
    usage.mutate({ action: "export", revision: note.revision });
  };

  const duplicate = async () => {
    try {
      const copyNote = await vaultRepository.duplicateNote(note.id);
      await invalidatePrompts(queryClient);
      toast.success("Prompt duplicated");
      void navigate(promptPath(copyNote.id));
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : "The prompt could not be duplicated.",
      );
    }
  };

  const toggleFavorite = async () => {
    try {
      await vaultRepository.patchMetadata(note.id, { favorite: !note.favorite }, note.revision);
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "The prompt changed in the meantime. Try again."
          : "The favorite could not be saved.",
      );
    } finally {
      void invalidatePrompts(queryClient);
    }
  };

  return (
    <div className="flex flex-col gap-(--space-section)">
      <header className="flex flex-col gap-3">
        <Link
          to="/prompts"
          className="inline-flex w-fit items-center gap-1 text-body-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Prompts
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="text-h1 text-foreground">{note.title}</h1>
            {prompt.description && (
              <p className="text-body-lg text-muted-foreground">{prompt.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {prompt.category && <Badge variant="primary">{prompt.category}</Badge>}
              {prompt.model && <Badge variant="outline">Model: {prompt.model}</Badge>}
              {note.tags.map((tag) => (
                <Badge key={tag} variant="neutral">
                  #{tag}
                </Badge>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canWrite && (
              <Button
                variant="outline"
                aria-pressed={note.favorite}
                onClick={() => void toggleFavorite()}
              >
                <Star
                  aria-hidden="true"
                  className={cn(note.favorite && "fill-current text-warning")}
                />
                {note.favorite ? "Favorite" : "Add to favorites"}
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to={notePath(note.id)}>
                <PencilLine aria-hidden="true" />
                {canWrite ? "Edit" : "Open note"}
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <Stats prompt={prompt} />

      {prompt.warnings.length > 0 && (
        <div
          role="note"
          className="flex gap-2 rounded-md border border-warning/30 bg-warning-subtle p-3 text-body-sm text-warning-subtle-foreground"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Some variable settings were ignored</p>
            <ul className="mt-1 list-disc pl-4">
              {prompt.warnings.map((warning) => (
                <li key={warning}>{warning.replaceAll("`", "")}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="grid gap-(--space-section) lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section
          aria-labelledby="prompt-variables"
          className="flex flex-col gap-4 rounded-lg border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="prompt-variables" className="text-h4 text-foreground">
              Variables
            </h2>
            {Object.keys(values).length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setValues({});
                  setShowErrors(false);
                }}
              >
                Reset
              </Button>
            )}
          </div>
          <VariableForm
            variables={variables}
            values={values}
            errors={errors}
            onChange={(name, value) => {
              setValues((previous) => ({ ...previous, [name]: value }));
            }}
          />
        </section>

        <section
          aria-labelledby="prompt-preview"
          className="flex min-w-0 flex-col gap-3 rounded-lg border bg-surface p-4"
        >
          <Tabs defaultValue="rendered" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="prompt-preview" className="text-h4 text-foreground">
                Preview
              </h2>
              <TabsList aria-label="Preview format">
                <TabsTrigger value="rendered">Rendered</TabsTrigger>
                <TabsTrigger value="raw">Raw</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="rendered">
              <PromptText
                text={result.rendered}
                highlight={result.missing}
                label="Rendered prompt"
              />
              <p className="mt-2 text-caption text-muted-foreground" role="status">
                {missing.length > 0
                  ? `Required: ${missing.join(", ")}`
                  : result.missing.length > 0
                    ? `Not filled in: ${result.missing.join(", ")}`
                    : "All variables are filled in."}
              </p>
            </TabsContent>
            <TabsContent value="raw">
              <PromptText text={prompt.prompt_text} label="Prompt source" />
              <p className="mt-2 text-caption text-muted-foreground">
                {prompt.from_block
                  ? "From the ```prompt block of the note."
                  : "The whole note body (it has no ```prompt block)."}
              </p>
            </TabsContent>
          </Tabs>
          <div className="flex flex-wrap gap-2">
            <Button onClick={copyRendered}>
              <Copy aria-hidden="true" />
              Copy prompt
            </Button>
            <Button variant="outline" onClick={() => void copy(prompt.prompt_text, "Raw prompt")}>
              <Copy aria-hidden="true" />
              Copy raw
            </Button>
          </div>
          <p className="flex items-start gap-2 rounded-md bg-surface-muted p-3 text-caption text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            Running prompts with a model arrives with the AI assistant (Phase 9). No AI provider is
            configured yet, so copy the prompt into the tool you use.
          </p>
        </section>
      </div>

      <section aria-label="Prompt actions" className="flex flex-wrap gap-2">
        {canWrite && (
          <Button variant="outline" onClick={() => void duplicate()}>
            <CopyPlus aria-hidden="true" />
            Duplicate
          </Button>
        )}
        <Button variant="outline" onClick={exportFile}>
          <Download aria-hidden="true" />
          Export Markdown
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setHistoryOpen(true);
          }}
        >
          <History aria-hidden="true" />
          History
        </Button>
        {canWrite && (
          <Button
            variant="outline"
            onClick={() => {
              setNamingOpen(true);
            }}
          >
            <Bookmark aria-hidden="true" />
            Save version
          </Button>
        )}
      </section>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-[min(28rem,92vw)]">
          <SheetHeader>
            <SheetTitle>Version history</SheetTitle>
            <SheetDescription>
              Compare and restore earlier versions of this prompt.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <RevisionHistory
              noteId={note.id}
              current={note}
              canWrite={canWrite}
              onRestored={() => void invalidatePrompts(queryClient)}
            />
          </SheetBody>
        </SheetContent>
      </Sheet>

      <NameVersionDialog
        open={namingOpen}
        onOpenChange={setNamingOpen}
        noteId={note.id}
        version={note.version}
      />
    </div>
  );
}

function Stats({ prompt }: { prompt: PromptDetail }) {
  const { stats } = prompt;
  const items: { label: string; value: ReactNode }[] = [
    { label: "Uses", value: formatCount(stats.uses) },
    { label: "Copies", value: formatCount(stats.copies) },
    { label: "Exports", value: formatCount(stats.exports) },
    {
      label: "Last used",
      value: stats.last_used_at ? formatRelativeTime(stats.last_used_at) : "Never",
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-lg border bg-surface px-4 py-3">
          <dt className="text-caption text-muted-foreground">{item.label}</dt>
          <dd className="text-h3 text-foreground tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The prompt text with unfilled placeholders marked. */
function PromptText({
  text,
  highlight = [],
  label,
}: {
  text: string;
  highlight?: readonly string[];
  label: string;
}) {
  const parts = useMemo(() => {
    if (highlight.length === 0) return [text];
    const names = highlight.map((name) => name.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&")).join("|");
    return text.split(new RegExp(`(\\{\\{[ \\t]*(?:${names})[ \\t]*\\}\\})`, "g"));
  }, [text, highlight]);
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className="max-h-[60dvh] min-h-32 overflow-auto rounded-md border bg-surface-muted p-3 font-mono text-code break-words whitespace-pre-wrap text-foreground"
    >
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark
            key={index}
            className="rounded-sm bg-warning-subtle px-0.5 text-warning-subtle-foreground"
          >
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </pre>
  );
}

function NameVersionDialog({
  open,
  onOpenChange,
  noteId,
  version,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  noteId: string;
  version: number;
}) {
  const name = useNameRevision(noteId);
  const [value, setValue] = useState("");
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    name.mutate(
      { version, name: trimmed },
      {
        onSuccess: () => {
          toast.success(`Version ${String(version)} saved as “${trimmed}”`);
          setValue("");
          onOpenChange(false);
        },
        onError: () => toast.error("The version name could not be saved."),
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Save this version</DialogTitle>
            <DialogDescription>
              Give version {version} a name so you can find it in the history later.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="prompt-version-name">Name</Label>
            <Input
              id="prompt-version-name"
              value={value}
              autoFocus
              maxLength={120}
              onChange={(event) => {
                setValue(event.target.value);
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={name.isPending} disabled={!value.trim()}>
              Save version
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
