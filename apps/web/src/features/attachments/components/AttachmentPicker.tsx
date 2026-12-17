import { useQuery } from "@tanstack/react-query";
import { FileText, ImageIcon, Paperclip, Search, Upload } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/format";
import { isImagePath } from "@/lib/markdown/syntax";
import { vaultRepository } from "@/services/vault/vaultRepository";
import type { AttachmentUploadResponse } from "@/types/api";

import { attachmentsQuery, useUploadAttachments } from "../api";
import { describeUploadError } from "../errors";
import { embedFor } from "../lib/resolver";

interface AttachmentPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Insert embed text (`![[file]]`) at the cursor. */
  onInsert: (embed: string, uploaded?: AttachmentUploadResponse) => void;
  canUpload: boolean;
}

/** Choose an existing attachment, or upload new files, and insert their embeds. */
export function AttachmentPicker({
  open,
  onOpenChange,
  onInsert,
  canUpload,
}: AttachmentPickerProps) {
  const query = useQuery({ ...attachmentsQuery, enabled: open });
  const upload = useUploadAttachments();
  const [filter, setFilter] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const filterId = useId();

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? items.filter((item) => item.path.toLowerCase().includes(needle)) : items;
  }, [items, filter]);

  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    upload.mutate([...files], {
      onSuccess: (results) => {
        for (const result of results) onInsert(result.embed, result);
        toast.success(
          results.length === 1 ? "File uploaded" : `${String(results.length)} files uploaded`,
        );
        onOpenChange(false);
      },
      onError: (error) => toast.error(describeUploadError(error)),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Insert attachment</DialogTitle>
          <DialogDescription>
            Files are stored in the vault and embedded with <code>![[name]]</code>.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search
                aria-hidden="true"
                className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <label htmlFor={filterId} className="sr-only">
                Filter attachments
              </label>
              <Input
                id={filterId}
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                }}
                placeholder="Filter by name"
                className="pl-9"
              />
            </div>
            {canUpload && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(event) => {
                    onFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
                <Button
                  variant="secondary"
                  disabled={upload.isPending}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload aria-hidden="true" />
                  {upload.isPending ? "Uploading…" : "Upload"}
                </Button>
              </>
            )}
          </div>
          <div className="max-h-80 min-h-32 overflow-y-auto rounded-md border">
            {query.isPending ? (
              <div className="flex flex-col gap-2 p-3" aria-label="Loading attachments">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            ) : query.isError ? (
              <div className="p-3">
                <ErrorState
                  title="Attachments could not be loaded"
                  error={query.error}
                  onRetry={() => void query.refetch()}
                />
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                variant="inline"
                headingLevel={3}
                icon={Paperclip}
                title={items.length === 0 ? "No attachments yet" : "No match"}
                description={
                  items.length === 0
                    ? "Upload a file, or paste or drop an image into the editor."
                    : "Try another name."
                }
              />
            ) : (
              <ul className="divide-y">
                {visible.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent"
                      onClick={() => {
                        onInsert(embedFor(item, items));
                        onOpenChange(false);
                      }}
                    >
                      {isImagePath(item.path) ? (
                        <img
                          src={vaultRepository.attachmentUrl(item.id)}
                          alt=""
                          loading="lazy"
                          className="size-9 shrink-0 rounded-sm border bg-surface-muted object-cover"
                        />
                      ) : (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border bg-surface-muted">
                          {item.mime_type.startsWith("image/") ? (
                            <ImageIcon
                              aria-hidden="true"
                              className="size-4 text-muted-foreground"
                            />
                          ) : (
                            <FileText aria-hidden="true" className="size-4 text-muted-foreground" />
                          )}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body text-foreground">
                          {item.path.split("/").at(-1)}
                        </span>
                        <span className="block truncate text-caption text-muted-foreground">
                          {item.path} · {formatBytes(item.size_bytes)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
