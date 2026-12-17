import {
  API_PREFIX,
  apiClient,
  ApiError,
  expectNoContent,
  resolveApiBaseUrl,
  unwrap,
} from "@/services/api";
import type {
  AttachmentList,
  AttachmentUploadResponse,
  BacklinkList,
  CreateNoteRequest,
  FolderInfo,
  MoveFolderResponse,
  MoveNoteResponse,
  Note,
  NoteList,
  RecentList,
  RelatedList,
  ResolveResponse,
  RevisionContent,
  RevisionDiff,
  RevisionInfo,
  RevisionList,
  TagTree,
  TrashItem,
  TreeNode,
} from "@/types/api";

/**
 * The only way the web app reads and writes vault data (ARCHITECTURE.md §5.3).
 *
 * Phase 4 ships the network implementation: every call goes to the API, and every write
 * that changes an existing note carries `base_revision`. Phase 11 puts the offline
 * (Dexie) implementation behind this same interface, so features never call `fetch`.
 */
export interface VaultRepository {
  tree(path?: string, depth?: number): Promise<TreeNode>;
  listNotes(query: NoteListQuery): Promise<NoteList>;
  getNote(id: string): Promise<Note>;
  resolveLink(link: string, sourceId?: string): Promise<ResolveResponse>;
  createNote(request: CreateNoteRequest, options?: { rename?: boolean }): Promise<Note>;
  /** Replace the file. Throws `RevisionConflictError` when `baseRevision` is stale. */
  updateNote(id: string, content: string, baseRevision: string): Promise<Note>;
  /** JSON Merge Patch on the frontmatter (`null` removes a key). */
  patchMetadata(id: string, patch: Record<string, unknown>, baseRevision: string): Promise<Note>;
  moveNote(id: string, newPath: string, baseRevision: string): Promise<MoveNoteResponse>;
  duplicateNote(id: string, newPath?: string): Promise<Note>;
  deleteNote(id: string, baseRevision?: string): Promise<TrashItem>;
  createFolder(path: string): Promise<FolderInfo>;
  moveFolder(path: string, newPath: string): Promise<MoveFolderResponse>;
  deleteFolder(path: string, recursive: boolean): Promise<TrashItem>;
  downloadUrl(id: string): string;
  // History
  listRevisions(id: string, cursor?: string | null): Promise<RevisionList>;
  getRevision(id: string, version: number): Promise<RevisionContent>;
  diffRevisions(id: string, from: number, to?: number | null): Promise<RevisionDiff>;
  restoreRevision(id: string, version: number, baseRevision: string): Promise<Note>;
  nameRevision(id: string, version: number, name: string | null): Promise<RevisionInfo>;
  // Attachments
  uploadAttachment(file: File, folder?: string): Promise<AttachmentUploadResponse>;
  listAttachments(query?: { mime?: string; cursor?: string | null }): Promise<AttachmentList>;
  attachmentUrl(id: string): string;
  // Around a note
  backlinks(id: string): Promise<BacklinkList>;
  related(id: string, limit?: number): Promise<RelatedList>;
  recordOpened(id: string): Promise<void>;
  recent(kind: "opened" | "edited", limit?: number): Promise<RecentList>;
  tags(prefix?: string): Promise<TagTree>;
}

export interface NoteListQuery {
  folder?: string;
  recursive?: boolean;
  type?: Note["type"];
  tag?: string;
  favorite?: boolean;
  sort?: string;
  limit?: number;
  cursor?: string | null;
}

/**
 * A write lost against a newer revision (409 `revision_conflict`). The server kept the
 * losing content as a conflict copy; `current` is the note as it is now.
 */
export class RevisionConflictError extends Error {
  override readonly name = "RevisionConflictError";
  readonly current: Note | null;
  readonly conflictId: string | null;
  readonly baseRevision: string;
  readonly apiError: ApiError;

  constructor(
    current: Note | null,
    conflictId: string | null,
    baseRevision: string,
    apiError: ApiError,
  ) {
    super(apiError.message, { cause: apiError });
    this.current = current;
    this.conflictId = conflictId;
    this.baseRevision = baseRevision;
    this.apiError = apiError;
  }
}

function isNote(value: unknown): value is Note {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.revision === "string" &&
    typeof candidate.content === "string" &&
    typeof candidate.path === "string"
  );
}

/** Turn a 409 `revision_conflict` into a `RevisionConflictError`; rethrow anything else. */
export function asConflict(error: unknown, baseRevision: string): never {
  if (error instanceof ApiError && error.status === 409 && error.code === "revision_conflict") {
    const extra = (error.problem ?? {}) as Record<string, unknown>;
    const current = isNote(extra.current) ? extra.current : null;
    const conflictId = typeof extra.conflict_id === "string" ? extra.conflict_id : null;
    throw new RevisionConflictError(current, conflictId, baseRevision, error);
  }
  throw error;
}

function apiUrl(path: string): string {
  return `${resolveApiBaseUrl()}${API_PREFIX}${path}`;
}

export function createNetworkVaultRepository(): VaultRepository {
  return {
    tree: (path, depth = 10) =>
      unwrap(apiClient.GET("/api/v1/vault/tree", { params: { query: { path, depth } } })),

    listNotes: (query) =>
      unwrap(
        apiClient.GET("/api/v1/notes", {
          params: {
            query: {
              folder: query.folder,
              recursive: query.recursive,
              type: query.type,
              tag: query.tag,
              favorite: query.favorite,
              sort: query.sort,
              limit: query.limit,
              cursor: query.cursor ?? undefined,
            },
          },
        }),
      ),

    getNote: (id) =>
      unwrap(apiClient.GET("/api/v1/notes/{note_id}", { params: { path: { note_id: id } } })).then(
        (body) => {
          if (!isNote(body)) {
            throw new ApiError("The API returned an unexpected note.", 200, "invalid_response");
          }
          return body;
        },
      ),

    resolveLink: (link, sourceId) =>
      unwrap(
        apiClient.GET("/api/v1/notes/resolve", {
          params: { query: { link, source_id: sourceId } },
        }),
      ),

    createNote: (request, options) =>
      unwrap(
        apiClient.POST("/api/v1/notes", {
          params: { query: { on_conflict: options?.rename ? "rename" : "fail" } },
          body: request,
        }),
      ),

    updateNote: (id, content, baseRevision) =>
      unwrap(
        apiClient.PUT("/api/v1/notes/{note_id}", {
          params: { path: { note_id: id } },
          body: { content, base_revision: baseRevision },
        }),
      ).catch((error: unknown) => asConflict(error, baseRevision)),

    patchMetadata: (id, patch, baseRevision) =>
      unwrap(
        apiClient.PATCH("/api/v1/notes/{note_id}/metadata", {
          params: { path: { note_id: id } },
          body: { patch, base_revision: baseRevision },
        }),
      ).catch((error: unknown) => asConflict(error, baseRevision)),

    moveNote: (id, newPath, baseRevision) =>
      unwrap(
        apiClient.POST("/api/v1/notes/{note_id}/move", {
          params: { path: { note_id: id } },
          body: { new_path: newPath, base_revision: baseRevision },
        }),
      ).catch((error: unknown) => asConflict(error, baseRevision)),

    duplicateNote: (id, newPath) =>
      unwrap(
        apiClient.POST("/api/v1/notes/{note_id}/duplicate", {
          params: { path: { note_id: id } },
          body: { new_path: newPath ?? null },
        }),
      ),

    deleteNote: (id, baseRevision) =>
      unwrap(
        apiClient.DELETE("/api/v1/notes/{note_id}", {
          params: { path: { note_id: id }, query: { base_revision: baseRevision } },
        }),
      ).catch((error: unknown) => asConflict(error, baseRevision ?? "")),

    createFolder: (path) => unwrap(apiClient.POST("/api/v1/folders", { body: { path } })),

    moveFolder: (path, newPath) =>
      unwrap(apiClient.POST("/api/v1/folders/move", { body: { path, new_path: newPath } })),

    deleteFolder: (path, recursive) =>
      unwrap(apiClient.DELETE("/api/v1/folders", { params: { query: { path, recursive } } })),

    downloadUrl: (id) => apiUrl(`/notes/${encodeURIComponent(id)}/download`),

    listRevisions: (id, cursor) =>
      unwrap(
        apiClient.GET("/api/v1/notes/{note_id}/revisions", {
          params: { path: { note_id: id }, query: { cursor: cursor ?? undefined, limit: 50 } },
        }),
      ),

    getRevision: (id, version) =>
      unwrap(
        apiClient.GET("/api/v1/notes/{note_id}/revisions/{version}", {
          params: { path: { note_id: id, version } },
        }),
      ),

    diffRevisions: (id, from, to) =>
      unwrap(
        apiClient.GET("/api/v1/notes/{note_id}/revisions/diff", {
          params: { path: { note_id: id }, query: { from, to: to ?? undefined } },
        }),
      ),

    restoreRevision: (id, version, baseRevision) =>
      unwrap(
        apiClient.POST("/api/v1/notes/{note_id}/revisions/{version}/restore", {
          params: { path: { note_id: id, version } },
          body: { base_revision: baseRevision },
        }),
      ).catch((error: unknown) => asConflict(error, baseRevision)),

    nameRevision: (id, version, name) =>
      unwrap(
        apiClient.PATCH("/api/v1/notes/{note_id}/revisions/{version}", {
          params: { path: { note_id: id, version } },
          body: { name },
        }),
      ),

    uploadAttachment: (file, folder) => {
      const form = new FormData();
      form.append("file", file, file.name);
      if (folder) form.append("folder", folder);
      return unwrap(
        apiClient.POST("/api/v1/attachments", {
          // openapi-fetch sends FormData untouched; the browser sets the boundary.
          body: form as unknown as { file: string; folder?: string | null },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },

    listAttachments: (query = {}) =>
      unwrap(
        apiClient.GET("/api/v1/attachments", {
          params: { query: { mime: query.mime, cursor: query.cursor ?? undefined, limit: 100 } },
        }),
      ),

    attachmentUrl: (id) => apiUrl(`/attachments/${encodeURIComponent(id)}/content`),

    backlinks: (id) =>
      unwrap(
        apiClient.GET("/api/v1/notes/{note_id}/backlinks", { params: { path: { note_id: id } } }),
      ),

    related: (id, limit = 10) =>
      unwrap(
        apiClient.GET("/api/v1/notes/{note_id}/related", {
          params: { path: { note_id: id }, query: { limit } },
        }),
      ),

    recordOpened: (id) =>
      expectNoContent(
        apiClient.POST("/api/v1/notes/{note_id}/opened", { params: { path: { note_id: id } } }),
      ),

    recent: (kind, limit = 20) =>
      unwrap(apiClient.GET("/api/v1/recent", { params: { query: { kind, limit } } })),

    tags: (prefix) =>
      unwrap(
        apiClient.GET("/api/v1/tags", {
          params: { query: { prefix: prefix === "" ? undefined : prefix } },
        }),
      ),
  };
}

/** The repository the app uses. */
export const vaultRepository: VaultRepository = createNetworkVaultRepository();
