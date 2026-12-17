import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FilePlus2, Link2Off } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth";
import { splitWikilink } from "@/lib/markdown/syntax";
import { notePath } from "@/lib/routes";
import { vaultRepository } from "@/services/vault/vaultRepository";

import { useVaultActions } from "../hooks/useVaultActions";
import { NoteIcon } from "./explorer/NoteIcon";

/**
 * `/vault/open?link=…&from=…`: where preview wikilinks point. The server resolves the
 * link exactly as the index does (spec §6.5), then this page opens the result.
 */
export function OpenLinkScreen({ link, from }: { link: string; from: string | null }) {
  const navigate = useNavigate();
  const session = useSession();
  const canWrite = session.vault !== null && session.vault.role !== "viewer";
  const vault = useVaultActions();
  const query = useQuery({
    queryKey: ["vault", "resolve", link, from],
    queryFn: () => vaultRepository.resolveLink(link, from ?? undefined),
    enabled: link.length > 0,
  });

  const result = query.data;
  useEffect(() => {
    if (result?.resolved && result.kind === "note" && result.id) {
      void navigate(notePath(result.id, result.fragment), { replace: true });
    }
  }, [navigate, result]);

  const target = splitWikilink(link).target || link;

  if (!link) {
    return (
      <Centered>
        <EmptyState
          icon={Link2Off}
          title="No link to open"
          description="This address has no link in it."
        />
      </Centered>
    );
  }
  if (query.isPending || (result?.resolved && result.kind === "note")) {
    return (
      <div className="flex flex-col gap-3 p-6" aria-busy="true" aria-label="Opening link">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="p-6">
        <ErrorState
          title="The link could not be resolved"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  if (result?.resolved && result.kind === "attachment" && result.id) {
    return (
      <Centered>
        <EmptyState
          icon={ExternalLink}
          title={result.path ?? target}
          description="This link points to an attachment."
          primaryAction={
            <Button asChild>
              <a
                href={vaultRepository.attachmentUrl(result.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open attachment
              </a>
            </Button>
          }
        />
      </Centered>
    );
  }

  const suggestions = result?.suggestions ?? [];
  return (
    <Centered>
      <EmptyState
        icon={Link2Off}
        title={`No note called “${target}”`}
        description={
          canWrite
            ? "The link does not match a note yet. Create it, or open a similar note."
            : "The link does not match a note."
        }
        primaryAction={
          canWrite ? (
            <Button onClick={() => void vault.createNote("", target)}>
              <FilePlus2 aria-hidden="true" />
              Create “{target}”
            </Button>
          ) : undefined
        }
      />
      {suggestions.length > 0 && (
        <section aria-label="Similar notes" className="mt-6 w-full max-w-md">
          <h2 className="pb-2 text-label text-muted-foreground">Similar notes</h2>
          <ul className="flex flex-col gap-1">
            {suggestions.map((note) => (
              <li key={note.id}>
                <Link
                  to={notePath(note.id)}
                  replace
                  className="flex min-h-11 items-center gap-2 rounded-md px-2 text-body-sm text-foreground hover:bg-accent"
                >
                  <NoteIcon type={note.type} />
                  <span className="truncate">{note.title}</span>
                  <span className="ml-auto truncate text-caption text-muted-foreground">
                    {note.path}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto p-6">
      {children}
    </div>
  );
}
