import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileQuestion } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";

import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth";
import { NoteEditor, useNoteSession } from "@/features/editor";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { ApiError } from "@/services/api";
import { noteQuery, vaultKeys } from "@/services/vault/queries";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { Note } from "@/types/api";

import { useWorkspace } from "../workspace-context";
import { NoteInspector } from "./inspector/NoteInspector";
import { WorkspaceToggles } from "./VaultWorkspace";

/** The note route: loads the note, then hands it to the editor and the inspector. */
export function NoteScreen({ noteId }: { noteId: string }) {
  const session = useSession();
  const canWrite = session.vault !== null && session.vault.role !== "viewer";
  const queryClient = useQueryClient();
  const query = useQuery(noteQuery(noteId));

  useEffect(() => {
    vaultRepository
      .recordOpened(noteId)
      .then(() => queryClient.invalidateQueries({ queryKey: vaultKeys.recent("opened") }))
      .catch(() => undefined);
  }, [noteId, queryClient]);

  if (query.isPending) return <NoteSkeleton />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <EmptyState
            icon={FileQuestion}
            title="This note does not exist"
            description="It may have been moved to the trash, or the link is out of date."
            primaryAction={
              <Button asChild variant="outline">
                <Link to="/vault">Back to the vault</Link>
              </Button>
            }
          />
        </div>
      );
    }
    return (
      <div className="p-6">
        <ErrorState
          title="The note could not be opened"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  return <OpenNote key={noteId} note={query.data} canWrite={canWrite} />;
}

function OpenNote({ note, canWrite }: { note: Note; canWrite: boolean }) {
  // `note` is the query's data: the first value opens the editor, later ones (refetches,
  // saves elsewhere) arrive as `latest`.
  const session = useNoteSession(note, canWrite, note);
  const workspace = useWorkspace();
  useDocumentTitle(session.note.title);

  return (
    <>
      <NoteEditor
        session={session}
        leading={<WorkspaceToggles side="leading" />}
        trailing={<WorkspaceToggles side="trailing" />}
      />
      {workspace?.inspectorSlot &&
        createPortal(
          <NoteInspector
            note={session.note}
            canWrite={canWrite}
            onPatch={session.patchMetadata}
            onNavigate={workspace.closeDrawers}
          />,
          workspace.inspectorSlot,
        )}
    </>
  );
}

function NoteSkeleton() {
  return (
    <div className="flex h-full flex-col gap-3 p-5" aria-busy="true" aria-label="Loading note">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="mt-4 h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  );
}
