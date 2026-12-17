/** Friendly aliases for generated API types. Never edit api.gen.ts by hand. */
import type { components, paths } from "./api.gen";

export type { components, paths };

type Schemas = components["schemas"];

export type ProblemDetails = Schemas["ProblemDetails"];
export type FieldError = Schemas["FieldError"];
export type HealthResponse = Schemas["HealthResponse"];
export type ReadinessReport = Schemas["ReadinessReport"];
export type ReadinessCheck = Schemas["ReadinessCheck"];
export type CheckStatus = ReadinessCheck["status"];

// --- auth (Phase 3) -----------------------------------------------------------------------
export type AuthStatus = Schemas["AuthStatus"];
export type SetupRequest = Schemas["SetupRequest"];
export type LoginRequest = Schemas["LoginRequest"];
export type LoginResponse = Schemas["LoginResponse"];
export type MeResponse = Schemas["MeResponse"];
export type UserInfo = Schemas["UserInfo"];
export type VaultMembership = Schemas["VaultMembership"];

// --- vault (Phase 3) ----------------------------------------------------------------------
export type VaultInfo = Schemas["VaultInfo"];
export type TreeNode = Schemas["TreeNode"];
export type NoteSummary = Schemas["NoteSummary"];
export type JobAccepted = Schemas["JobAccepted"];

// --- notes, revisions and attachments (Phase 4) ----------------------------------------
export type Note = Schemas["Note"];
export type NoteList = Schemas["NoteList"];
export type OutgoingLink = Schemas["OutgoingLink"];
export type HeadingInfo = Schemas["HeadingInfo"];
export type NoteType = NoteSummary["type"];
export type CreateNoteRequest = Schemas["CreateNoteRequest"];
export type MoveNoteResponse = Schemas["MoveNoteResponse"];
export type MoveFolderResponse = Schemas["MoveFolderResponse"];
export type FolderInfo = Schemas["FolderInfo"];
export type TrashItem = Schemas["TrashItem"];
export type ResolveResponse = Schemas["ResolveResponse"];
export type RevisionInfo = Schemas["RevisionInfo"];
export type RevisionList = Schemas["RevisionList"];
export type RevisionContent = Schemas["RevisionContent"];
export type RevisionDiff = Schemas["RevisionDiff"];
export type DiffOp = Schemas["DiffOp"];
export type AttachmentInfo = Schemas["AttachmentInfo"];
export type AttachmentList = Schemas["AttachmentList"];
export type AttachmentUploadResponse = Schemas["AttachmentUploadResponse"];

// --- workspace reads (Phase 4) ----------------------------------------------------------
export type Backlink = Schemas["Backlink"];
export type BacklinkList = Schemas["BacklinkList"];
export type BacklinkReference = Schemas["BacklinkReference"];
export type RelatedNote = Schemas["RelatedNote"];
export type RelatedList = Schemas["RelatedList"];
export type RecentList = Schemas["RecentList"];
export type RecentNote = Schemas["RecentNote"];
export type TagNode = Schemas["TagNode"];
export type TagTree = Schemas["TagTree"];

// --- prompts (Phase 4) --------------------------------------------------------------------
export type PromptSummary = Schemas["PromptSummary"];
export type PromptList = Schemas["PromptList"];
export type PromptDetail = Schemas["PromptDetail"];
export type PromptFacets = Schemas["PromptFacets"];
export type PromptStats = Schemas["PromptStats"];
export type PromptVariable = Schemas["PromptVariable"];
export type PromptSort = NonNullable<
  NonNullable<paths["/api/v1/prompts"]["get"]["parameters"]["query"]>["sort"]
>;
export type RenderPromptResponse = Schemas["RenderPromptResponse"];

// --- user preferences (Phase 4) -----------------------------------------------------------
export type UserPreferences = Schemas["UserPreferences"];
export type UserPreferencesPatch = Schemas["UserPreferencesPatch"];
export type EditorMode = Schemas["EditorPreferences"]["default_mode"];
