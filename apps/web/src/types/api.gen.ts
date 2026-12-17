/**
 * PromptOS API types, generated from the FastAPI OpenAPI schema.
 * Do not edit by hand: run `npm run gen:api` (or `make gen-api`) after changing the API.
 */

export interface paths {
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Liveness
         * @description The API process is up. Does not touch the database.
         */
        get: operations["get_health"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Readiness
         * @description Database connectivity, required extensions, migrations, vault directory and
         *     configuration. Returns 503 with the same report when a required check fails.
         */
        get: operations["get_readiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Auth Status
         * @description Whether first-run setup is still needed and whether this browser is signed in.
         */
        get: operations["get_auth_status"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Setup Owner
         * @description First run only: create the owner account and the vault, then sign in.
         *     Returns 409 `setup_already_done` once an account exists.
         */
        post: operations["setup_owner"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Login
         * @description Sign in with email and password. Sets the HttpOnly session cookie.
         */
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Logout
         * @description Revoke the current session and clear the cookie.
         */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Me */
        get: operations["get_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/csrf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Csrf Token
         * @description The CSRF token of the current browser session (send it in X-CSRF-Token).
         */
        get: operations["get_csrf_token"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change Password
         * @description Change the password. Every other session of the account is revoked.
         */
        post: operations["change_password"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Sessions */
        get: operations["list_sessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions/revoke-others": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Revoke Other Sessions
         * @description Sign out every other device.
         */
        post: operations["revoke_other_sessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions/{session_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke Session */
        delete: operations["revoke_session"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Tokens */
        get: operations["list_tokens"];
        put?: never;
        /**
         * Create Token
         * @description Create a personal access token. The plaintext `token` is returned only here.
         */
        post: operations["create_token"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/tokens/{token_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke Token */
        delete: operations["revoke_token"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/vault": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Vault
         * @description Name, counts, storage use, index state and settings of the vault.
         */
        get: operations["get_vault"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/vault/tree": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Vault Tree
         * @description Folders and note summaries below `path`, `depth` levels deep.
         */
        get: operations["get_vault_tree"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/folders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Folder
         * @description Direct children of a folder (the root when `path` is empty).
         */
        get: operations["list_folder"];
        put?: never;
        /**
         * Create Folder
         * @description Create a folder. 409 `path_exists` when it exists (case-insensitively).
         */
        post: operations["create_folder"];
        /**
         * Delete Folder
         * @description Move a folder to the trash. A non-empty folder needs `recursive=true`.
         */
        delete: operations["delete_folder"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/folders/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Folder
         * @description Rename or move a folder with everything inside it, updating links when asked.
         */
        post: operations["move_folder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Notes
         * @description Note summaries, filtered and sorted (`-` prefix for descending).
         */
        get: operations["list_notes"];
        put?: never;
        /**
         * Create Note
         * @description Create a note from `content`, a template, or minimal frontmatter. A client id makes
         *     the call idempotent: repeating it returns 200 with the existing note.
         */
        post: operations["create_note"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Resolve Note
         * @description Resolve a vault path or link text (`Note#Heading`) as seen from `source_id`.
         */
        get: operations["resolve_note"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Note
         * @description The note with parsed metadata, or the raw file with `Accept: text/markdown`.
         *     Carries an ETag and answers 304 to a matching If-None-Match.
         */
        get: operations["get_note"];
        /**
         * Update Note
         * @description Replace the whole file content.
         */
        put: operations["update_note"];
        post?: never;
        /**
         * Delete Note
         * @description Move a note to `.trash/`. With `base_revision`, refuse if the note changed.
         */
        delete: operations["delete_note"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/metadata": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Patch Note Metadata
         * @description JSON Merge Patch on the frontmatter; formatting of untouched keys is preserved.
         */
        patch: operations["patch_note_metadata"];
        trace?: never;
    };
    "/api/v1/notes/{note_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Note
         * @description Rename or move a note; links to it are rewritten when `update_links` allows.
         */
        post: operations["move_note"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Duplicate Note
         * @description Copy a note under a new id (`Name copy.md` unless `new_path` is given).
         */
        post: operations["duplicate_note"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download Note
         * @description The `.md` file as a download.
         */
        get: operations["download_note"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/backlinks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Backlinks
         * @description Live notes linking here, each with the line of every link as context.
         */
        get: operations["list_backlinks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/related": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Related
         * @description Related notes by shared tags, links both ways, co-links and similar titles.
         */
        get: operations["list_related"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/opened": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record Note Opened
         * @description Record that the current user opened the note (recent files, analytics).
         */
        post: operations["record_note_opened"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Revisions
         * @description Revisions, newest first. Trashed notes keep their history.
         */
        get: operations["list_revisions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/revisions/diff": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Diff Revisions
         * @description Unified and structured diff between two versions (`to` defaults to the file now).
         */
        get: operations["diff_revisions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notes/{note_id}/revisions/{version}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Revision */
        get: operations["get_revision"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Name Revision
         * @description Name a version (or clear its name). Named versions are never thinned.
         */
        patch: operations["name_revision"];
        trace?: never;
    };
    "/api/v1/notes/{note_id}/revisions/{version}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Restore Revision
         * @description Write an old version's content as a new revision (origin `restore`).
         */
        post: operations["restore_revision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Trash
         * @description Trashed notes, attachments and folders with their purge dates, newest first.
         */
        get: operations["list_trash"];
        put?: never;
        post?: never;
        /**
         * Empty Trash
         * @description Delete everything in the trash permanently. Audited.
         */
        delete: operations["empty_trash"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trash/{entry_id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Restore Trash Entry
         * @description Put an entry back. 409 `path_exists` if the original path is taken and no
         *     `new_path` is given.
         */
        post: operations["restore_trash_entry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trash/{entry_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Purge Trash Entry
         * @description Delete one entry permanently. Audited.
         */
        delete: operations["purge_trash_entry"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Attachments */
        get: operations["list_attachments"];
        put?: never;
        /**
         * Upload Attachment
         * @description Store a file in the attachment folder (or `folder`) and return its embed text.
         */
        post: operations["upload_attachment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Attachment Content By Path
         * @description Bytes of the attachment at a vault path (used by the embed renderer).
         */
        get: operations["get_attachment_content_by_path"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{attachment_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Attachment Content
         * @description Bytes of an attachment. Cookie authentication works for `<img>` tags.
         */
        get: operations["get_attachment_content"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{attachment_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Attachment
         * @description Move an attachment to the trash.
         */
        delete: operations["delete_attachment"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Search Notes
         * @description Ranked notes with plain-text snippets and match ranges. `q` understands `tag:`,
         *     `path:`, `type:`, `is:favorite`, `"phrase"` and `-term`.
         */
        get: operations["search_notes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/prompts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Prompts
         * @description Prompt notes with usage statistics, filtered and sorted.
         */
        get: operations["list_prompts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/prompts/facets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Prompt Facets
         * @description Categories, tags and models used by prompts, with counts (for the filters).
         */
        get: operations["get_prompt_facets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/prompts/{note_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Prompt
         * @description The prompt note with its prompt text, variables and statistics.
         */
        get: operations["get_prompt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/prompts/{note_id}/render": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Render Prompt
         * @description Substitute variables (values, then defaults). Pure: no AI call and nothing stored.
         */
        post: operations["render_prompt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/prompts/{note_id}/usage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record Prompt Usage
         * @description Record a copy or an export; statistics live in PostgreSQL, never in the file.
         */
        post: operations["record_prompt_usage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/recent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Recent
         * @description The current user's recently opened (activity) or edited (revisions) notes.
         */
        get: operations["list_recent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Tag Tree
         * @description Nested tags with the number of live notes under each.
         */
        get: operations["get_tag_tree"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Preferences
         * @description The signed-in user's preferences, with defaults for anything not set.
         */
        get: operations["get_preferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Preferences
         * @description Change some preferences; fields left out keep their value.
         */
        patch: operations["update_preferences"];
        trace?: never;
    };
    "/api/v1/admin/reindex": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start Reindex
         * @description Rebuild every derived table from the Markdown files, in the worker. A reindex that
         *     is already queued or running is returned instead of starting another.
         */
        post: operations["start_reindex"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Jobs
         * @description Recent jobs, newest first.
         */
        get: operations["list_jobs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/backups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Backups
         * @description Snapshots in BACKUP_DIR, newest first. Paths are never returned.
         */
        get: operations["list_backups"];
        put?: never;
        /**
         * Start Backup
         * @description Take a snapshot (database dump and vault files) in the worker.
         */
        post: operations["start_backup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** AttachmentInfo */
        AttachmentInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Path */
            path: string;
            /** Mime Type */
            mime_type: string;
            /** Size Bytes */
            size_bytes: number;
            /** Sha256 */
            sha256: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** AttachmentList */
        AttachmentList: {
            /** Items */
            items: components["schemas"]["AttachmentInfo"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** AttachmentUploadResponse */
        AttachmentUploadResponse: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Path */
            path: string;
            /** Mime Type */
            mime_type: string;
            /** Size Bytes */
            size_bytes: number;
            /**
             * Embed
             * @description Ready-to-insert embed, e.g. ![[diagram.png]]
             */
            embed: string;
        };
        /** AuthStatus */
        AuthStatus: {
            /** Setup Required */
            setup_required: boolean;
            /** Authenticated */
            authenticated: boolean;
        };
        /** Backlink */
        Backlink: {
            note: components["schemas"]["NoteSummary"];
            /** References */
            references: components["schemas"]["BacklinkReference"][];
        };
        /** BacklinkList */
        BacklinkList: {
            /** Items */
            items: components["schemas"]["Backlink"][];
            /**
             * Total
             * @description Linking notes, including any beyond `items`
             */
            total: number;
        };
        /** BacklinkReference */
        BacklinkReference: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "wikilink" | "embed" | "markdown" | "property";
            /**
             * Line
             * @description 1-based line of the link in the source file
             */
            line: number;
            /**
             * Context
             * @description The source line, trimmed around the link
             */
            context: string;
            /** Display Text */
            display_text: string | null;
            /** Fragment */
            fragment: string | null;
        };
        /** BackupInfo */
        BackupInfo: {
            /** Name */
            name: string;
            /** Size Bytes */
            size_bytes: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** BackupList */
        BackupList: {
            /** Items */
            items: components["schemas"]["BackupInfo"][];
        };
        /** Body_upload_attachment */
        Body_upload_attachment: {
            /**
             * File
             * Format: binary
             * @description The file to store
             */
            file: string;
            /** Folder */
            folder?: string | null;
        };
        /** ChangePasswordRequest */
        ChangePasswordRequest: {
            /** Current Password */
            current_password: string;
            /** New Password */
            new_password: string;
        };
        /** CreateFolderRequest */
        CreateFolderRequest: {
            /** Path */
            path: string;
        };
        /** CreateNoteRequest */
        CreateNoteRequest: {
            /**
             * Id
             * @description Client-generated UUIDv7; makes the create idempotent
             */
            id?: string | null;
            /** Path */
            path?: string | null;
            /** Folder */
            folder?: string | null;
            /** Title */
            title?: string | null;
            /** Content */
            content?: string | null;
            /** Frontmatter */
            frontmatter?: {
                [key: string]: unknown;
            } | null;
            /** Template Id */
            template_id?: string | null;
        };
        /** CsrfResponse */
        CsrfResponse: {
            /** Csrf Token */
            csrf_token: string;
        };
        /** DiffOp */
        DiffOp: {
            /**
             * Op
             * @enum {string}
             */
            op: "equal" | "insert" | "delete" | "replace";
            /** From Start */
            from_start: number;
            /** From End */
            from_end: number;
            /** To Start */
            to_start: number;
            /** To End */
            to_end: number;
        };
        /** DuplicateNoteRequest */
        DuplicateNoteRequest: {
            /** New Path */
            new_path?: string | null;
        };
        /** EditorPreferences */
        EditorPreferences: {
            /**
             * Line Numbers
             * @default false
             */
            line_numbers: boolean;
            /**
             * Default Mode
             * @default edit
             * @enum {string}
             */
            default_mode: "edit" | "preview" | "split";
            /**
             * Wrap Lines
             * @default true
             */
            wrap_lines: boolean;
        };
        /** EditorPreferencesPatch */
        EditorPreferencesPatch: {
            /** Line Numbers */
            line_numbers?: boolean | null;
            /** Default Mode */
            default_mode?: ("edit" | "preview" | "split") | null;
            /** Wrap Lines */
            wrap_lines?: boolean | null;
        };
        /** FacetCount */
        FacetCount: {
            /** Name */
            name: string;
            /** Count */
            count: number;
        };
        /** FieldError */
        FieldError: {
            /**
             * Field
             * @description Location of the invalid value, e.g. `query.limit`
             */
            field: string;
            /** Message */
            message: string;
            /**
             * Type
             * @description Machine-readable validation error type
             */
            type?: string | null;
        };
        /** FolderInfo */
        FolderInfo: {
            /** Path */
            path: string;
            /** Name */
            name: string;
        };
        /** FolderListing */
        FolderListing: {
            /** Path */
            path: string;
            /** Folders */
            folders: components["schemas"]["FolderInfo"][];
            /** Notes */
            notes: components["schemas"]["NoteSummary"][];
            /** Attachments */
            attachments: components["schemas"]["AttachmentInfo"][];
        };
        /** HeadingInfo */
        HeadingInfo: {
            /** Level */
            level: number;
            /** Text */
            text: string;
            /** Anchor */
            anchor: string;
            /** Line */
            line: number;
        };
        /** HealthResponse */
        HealthResponse: {
            /**
             * Status
             * @constant
             */
            status: "ok";
            /**
             * Service
             * @constant
             */
            service: "promptos-api";
            /** Version */
            version: string;
            /**
             * Environment
             * @enum {string}
             */
            environment: "development" | "test" | "production";
        };
        /** Highlight */
        Highlight: {
            /**
             * Field
             * @enum {string}
             */
            field: "title" | "content";
            /**
             * Snippet
             * @description Plain text; never HTML
             */
            snippet: string;
            /**
             * Ranges
             * @description [start, end) character ranges of matches inside `snippet`
             */
            ranges: number[][];
        };
        /** InvalidValue */
        InvalidValue: {
            /** Name */
            name: string;
            /** Message */
            message: string;
        };
        /** JobAccepted */
        JobAccepted: {
            /**
             * Job Id
             * Format: uuid
             */
            job_id: string;
            /**
             * Status
             * @enum {string}
             */
            status: "queued" | "running" | "succeeded" | "failed" | "dead";
            /** Created */
            created: boolean;
        };
        /** JobInfo */
        JobInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Kind */
            kind: string;
            /** Queue */
            queue: string;
            /**
             * Status
             * @enum {string}
             */
            status: "queued" | "running" | "succeeded" | "failed" | "dead";
            /** Priority */
            priority: number;
            /** Attempts */
            attempts: number;
            /** Max Attempts */
            max_attempts: number;
            /**
             * Run At
             * Format: date-time
             */
            run_at: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Finished At */
            finished_at: string | null;
            /** Last Error */
            last_error: string | null;
        };
        /** JobList */
        JobList: {
            /** Items */
            items: components["schemas"]["JobInfo"][];
        };
        /** LoginRequest */
        LoginRequest: {
            /** Email */
            email: string;
            /** Password */
            password: string;
            /** Device Name */
            device_name?: string | null;
        };
        /** LoginResponse */
        LoginResponse: {
            user: components["schemas"]["UserInfo"];
            vault: components["schemas"]["VaultMembership"] | null;
            /**
             * Csrf Token
             * @description Send it in X-CSRF-Token on unsafe requests
             */
            csrf_token: string;
        };
        /** MeResponse */
        MeResponse: {
            user: components["schemas"]["UserInfo"];
            vault: components["schemas"]["VaultMembership"] | null;
            /**
             * Auth
             * @enum {string}
             */
            auth: "session" | "token";
            /** Scopes */
            scopes: ("vault:read" | "vault:write" | "ai" | "automation")[];
            /** Preferences */
            preferences: {
                [key: string]: unknown;
            };
        };
        /** MetadataPatchRequest */
        MetadataPatchRequest: {
            /**
             * Patch
             * @description JSON Merge Patch applied to the frontmatter (null removes a key)
             */
            patch: {
                [key: string]: unknown;
            };
            /** Base Revision */
            base_revision: string;
        };
        /** MoveFolderRequest */
        MoveFolderRequest: {
            /** Path */
            path: string;
            /** New Path */
            new_path: string;
            /** Update Links */
            update_links?: boolean | null;
        };
        /** MoveFolderResponse */
        MoveFolderResponse: {
            /** Path */
            path: string;
            /** Moved Notes */
            moved_notes: number;
            /** Moved Attachments */
            moved_attachments: number;
            /** Updated Sources */
            updated_sources: components["schemas"]["UpdatedSource"][];
        };
        /** MoveNoteRequest */
        MoveNoteRequest: {
            /** New Path */
            new_path: string;
            /** Base Revision */
            base_revision: string;
            /**
             * Update Links
             * @description Rewrite links to this note; defaults to the vault setting
             */
            update_links?: boolean | null;
        };
        /** MoveNoteResponse */
        MoveNoteResponse: {
            note: components["schemas"]["Note"];
            /** Updated Sources */
            updated_sources: components["schemas"]["UpdatedSource"][];
        };
        /** NameRevisionRequest */
        NameRevisionRequest: {
            /** Name */
            name: string | null;
        };
        /** Note */
        Note: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Path */
            path: string;
            /** Title */
            title: string;
            /**
             * Type
             * @enum {string}
             */
            type: "note" | "prompt" | "project" | "collection" | "template";
            /** Tags */
            tags: string[];
            /** Aliases */
            aliases: string[];
            /** Favorite */
            favorite: boolean;
            /**
             * Revision
             * @description sha256 of the file bytes; send it back as base_revision
             */
            revision: string;
            /** Version */
            version: number;
            /** Word Count */
            word_count: number;
            /** Excerpt */
            excerpt: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
            /**
             * Content
             * @description The complete raw file, frontmatter included
             */
            content: string;
            /** Frontmatter */
            frontmatter: {
                [key: string]: unknown;
            };
            /** Frontmatter Error */
            frontmatter_error: string | null;
            /**
             * Body Offset
             * @description Character offset where the body starts in `content`
             */
            body_offset: number;
            /** Outgoing Links */
            outgoing_links: components["schemas"]["OutgoingLink"][];
            /** Headings */
            headings: components["schemas"]["HeadingInfo"][];
        };
        /** NoteList */
        NoteList: {
            /** Items */
            items: components["schemas"]["NoteSummary"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** NoteSummary */
        NoteSummary: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Path */
            path: string;
            /** Title */
            title: string;
            /**
             * Type
             * @enum {string}
             */
            type: "note" | "prompt" | "project" | "collection" | "template";
            /** Tags */
            tags: string[];
            /** Aliases */
            aliases: string[];
            /** Favorite */
            favorite: boolean;
            /**
             * Revision
             * @description sha256 of the file bytes; send it back as base_revision
             */
            revision: string;
            /** Version */
            version: number;
            /** Word Count */
            word_count: number;
            /** Excerpt */
            excerpt: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** OutgoingLink */
        OutgoingLink: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "wikilink" | "embed" | "markdown" | "property";
            /** Target Raw */
            target_raw: string;
            /** Target Note Id */
            target_note_id: string | null;
            /** Target Attachment Id */
            target_attachment_id: string | null;
            /** Fragment */
            fragment: string | null;
            /** Display Text */
            display_text: string | null;
            /** Line */
            line: number;
            /** Resolved */
            resolved: boolean;
        };
        /** PreviewPreferences */
        PreviewPreferences: {
            /**
             * External Images
             * @description Load images from other sites in the Markdown preview
             * @default false
             */
            external_images: boolean;
        };
        /** PreviewPreferencesPatch */
        PreviewPreferencesPatch: {
            /** External Images */
            external_images?: boolean | null;
        };
        /** ProblemDetails */
        ProblemDetails: {
            /**
             * Type
             * @description URI identifying the problem type
             */
            type: string;
            /** Title */
            title: string;
            /** Status */
            status: number;
            /**
             * Code
             * @description Stable machine-readable error code
             */
            code: string;
            /** Detail */
            detail?: string | null;
            /**
             * Instance
             * @description Request path that caused the problem
             */
            instance?: string | null;
            /** Request Id */
            request_id?: string | null;
            /** Errors */
            errors?: components["schemas"]["FieldError"][] | null;
        };
        /** PromptDetail */
        PromptDetail: {
            note: components["schemas"]["Note"];
            /** Description */
            description: string | null;
            /** Category */
            category: string | null;
            /** Model */
            model: string | null;
            /**
             * Prompt Text
             * @description The ```prompt block, or the whole body
             */
            prompt_text: string;
            /**
             * From Block
             * @description True when `prompt_text` comes from a ```prompt block
             */
            from_block: boolean;
            /** Variables */
            variables: components["schemas"]["PromptVariable"][];
            /**
             * Warnings
             * @description Problems in the frontmatter `variables` list
             */
            warnings: string[];
            stats: components["schemas"]["PromptStats"];
        };
        /** PromptFacets */
        PromptFacets: {
            /** Categories */
            categories: components["schemas"]["FacetCount"][];
            /** Tags */
            tags: components["schemas"]["FacetCount"][];
            /** Models */
            models: components["schemas"]["FacetCount"][];
            /** Total */
            total: number;
        };
        /** PromptList */
        PromptList: {
            /** Items */
            items: components["schemas"]["PromptSummary"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** PromptStats */
        PromptStats: {
            /**
             * Uses
             * @description Copies, exports and executions together
             */
            uses: number;
            /** Copies */
            copies: number;
            /** Exports */
            exports: number;
            /** Executions */
            executions: number;
            /** Last Used At */
            last_used_at: string | null;
        };
        /** PromptSummary */
        PromptSummary: {
            note: components["schemas"]["NoteSummary"];
            /** Description */
            description: string | null;
            /** Category */
            category: string | null;
            /** Model */
            model: string | null;
            stats: components["schemas"]["PromptStats"];
        };
        /** PromptUsageRequest */
        PromptUsageRequest: {
            /**
             * Action
             * @enum {string}
             */
            action: "copy" | "export";
            /**
             * Revision
             * @description The revision the client used, if known
             */
            revision?: string | null;
            /** Variables */
            variables?: {
                [key: string]: string | null;
            } | null;
        };
        /** PromptVariable */
        PromptVariable: {
            /** Name */
            name: string;
            /**
             * Type
             * @enum {string}
             */
            type: "text" | "multiline" | "number" | "select";
            /** Default */
            default: string | null;
            /** Description */
            description: string | null;
            /** Required */
            required: boolean;
            /** Options */
            options: string[];
        };
        /** PurgeResponse */
        PurgeResponse: {
            /** Purged */
            purged: number;
        };
        /** ReadinessCheck */
        ReadinessCheck: {
            /**
             * Name
             * @enum {string}
             */
            name: "database" | "extensions" | "migrations" | "vault" | "configuration" | "worker";
            /**
             * Status
             * @enum {string}
             */
            status: "ok" | "warn" | "fail" | "not_initialized";
            /**
             * Required
             * @description A failing required check makes the service not ready
             */
            required: boolean;
            /** Detail */
            detail: string;
            /** Duration Ms */
            duration_ms: number;
        };
        /** ReadinessReport */
        ReadinessReport: {
            /**
             * Status
             * @enum {string}
             */
            status: "ready" | "not_ready";
            /** Version */
            version: string;
            /**
             * Checked At
             * Format: date-time
             */
            checked_at: string;
            /** Checks */
            checks: components["schemas"]["ReadinessCheck"][];
        };
        /** RecentList */
        RecentList: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "opened" | "edited";
            /** Items */
            items: components["schemas"]["RecentNote"][];
        };
        /** RecentNote */
        RecentNote: {
            note: components["schemas"]["NoteSummary"];
            /**
             * At
             * Format: date-time
             */
            at: string;
        };
        /** RelatedList */
        RelatedList: {
            /** Items */
            items: components["schemas"]["RelatedNote"][];
        };
        /** RelatedNote */
        RelatedNote: {
            note: components["schemas"]["NoteSummary"];
            /** Score */
            score: number;
            /** Reasons */
            reasons: ("shared_tags" | "links_to" | "linked_from" | "co_linked" | "similar_title")[];
            /** Shared Tags */
            shared_tags: string[];
        };
        /** RenderPromptRequest */
        RenderPromptRequest: {
            /** Variables */
            variables?: {
                [key: string]: string | null;
            };
        };
        /** RenderPromptResponse */
        RenderPromptResponse: {
            /** Rendered */
            rendered: string;
            /**
             * Missing
             * @description Variables with neither a value nor a default
             */
            missing: string[];
            /**
             * Missing Required
             * @description Missing variables marked `required`
             */
            missing_required: string[];
            /** Invalid */
            invalid: components["schemas"]["InvalidValue"][];
            /**
             * Revision
             * @description The note revision that was rendered
             */
            revision: string;
        };
        /** ResolveResponse */
        ResolveResponse: {
            /** Resolved */
            resolved: boolean;
            /** Kind */
            kind?: ("note" | "attachment") | null;
            /** Id */
            id?: string | null;
            /** Path */
            path?: string | null;
            /** Fragment */
            fragment?: string | null;
            /** Suggestions */
            suggestions?: components["schemas"]["NoteSummary"][];
        };
        /** RestoreRevisionRequest */
        RestoreRevisionRequest: {
            /** Base Revision */
            base_revision: string;
        };
        /** RestoreTrashRequest */
        RestoreTrashRequest: {
            /** New Path */
            new_path?: string | null;
        };
        /** RestoreTrashResponse */
        RestoreTrashResponse: {
            /**
             * Entity Type
             * @enum {string}
             */
            entity_type: "note" | "attachment" | "folder";
            /** Entity Id */
            entity_id: string | null;
            /** Path */
            path: string;
        };
        /** RevisionContent */
        RevisionContent: {
            /** Version */
            version: number;
            /** Revision */
            revision: string;
            /** Parent Revision */
            parent_revision: string | null;
            /** Path */
            path: string;
            /**
             * Origin
             * @enum {string}
             */
            origin: "web" | "sync" | "external" | "workflow" | "agent" | "import" | "restore" | "system";
            /** Origin Ref */
            origin_ref: string | null;
            /** Author Id */
            author_id: string | null;
            /** Device Id */
            device_id: string | null;
            /** Name */
            name: string | null;
            /** Size */
            size: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Content */
            content: string;
        };
        /** RevisionDiff */
        RevisionDiff: {
            /** From Version */
            from_version: number;
            /**
             * To Version
             * @description None when compared with the current file
             */
            to_version: number | null;
            /** Unified */
            unified: string;
            /**
             * Ops
             * @description Line ranges (0-based, end exclusive) of each change
             */
            ops: components["schemas"]["DiffOp"][];
        };
        /** RevisionInfo */
        RevisionInfo: {
            /** Version */
            version: number;
            /** Revision */
            revision: string;
            /** Parent Revision */
            parent_revision: string | null;
            /** Path */
            path: string;
            /**
             * Origin
             * @enum {string}
             */
            origin: "web" | "sync" | "external" | "workflow" | "agent" | "import" | "restore" | "system";
            /** Origin Ref */
            origin_ref: string | null;
            /** Author Id */
            author_id: string | null;
            /** Device Id */
            device_id: string | null;
            /** Name */
            name: string | null;
            /** Size */
            size: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
        };
        /** RevisionList */
        RevisionList: {
            /** Items */
            items: components["schemas"]["RevisionInfo"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** RevokedSessions */
        RevokedSessions: {
            /** Revoked */
            revoked: number;
        };
        /** SearchHit */
        SearchHit: {
            note: components["schemas"]["NoteSummary"];
            /** Score */
            score: number;
            /** Highlights */
            highlights: components["schemas"]["Highlight"][];
        };
        /** SearchResponse */
        SearchResponse: {
            /** Items */
            items: components["schemas"]["SearchHit"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** SessionInfo */
        SessionInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Device Id */
            device_id: string | null;
            /** Device Name */
            device_name: string | null;
            /** User Agent */
            user_agent: string | null;
            /** Ip Address */
            ip_address: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Last Seen At
             * Format: date-time
             */
            last_seen_at: string;
            /**
             * Expires At
             * Format: date-time
             */
            expires_at: string;
            /** Current */
            current: boolean;
        };
        /** SessionList */
        SessionList: {
            /** Items */
            items: components["schemas"]["SessionInfo"][];
        };
        /** SetupRequest */
        SetupRequest: {
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            /** Password */
            password: string;
            /**
             * Vault Name
             * @default My Vault
             */
            vault_name: string;
            /**
             * Timezone
             * @default UTC
             */
            timezone: string;
            /**
             * Starter Content
             * @description Create the starter folders and templates in an empty vault
             * @default true
             */
            starter_content: boolean;
            /** Device Name */
            device_name?: string | null;
        };
        /** TagNode */
        TagNode: {
            /**
             * Name
             * @description Full normalized name, e.g. `project/alpha`
             */
            name: string;
            /**
             * Display
             * @description Last segment as written in the files
             */
            display: string;
            /**
             * Count
             * @description Live notes with this tag or a nested one
             */
            count: number;
            /** Children */
            children: components["schemas"]["TagNode"][];
        };
        /** TagTree */
        TagTree: {
            /** Items */
            items: components["schemas"]["TagNode"][];
        };
        /** TokenCreateRequest */
        TokenCreateRequest: {
            /** Name */
            name: string;
            /** Scopes */
            scopes: ("vault:read" | "vault:write" | "ai" | "automation")[];
            /** Expires In Days */
            expires_in_days?: number | null;
        };
        /** TokenCreated */
        TokenCreated: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Token Prefix
             * @description First characters, for recognizing the token
             */
            token_prefix: string;
            /** Scopes */
            scopes: ("vault:read" | "vault:write" | "ai" | "automation")[];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Last Used At */
            last_used_at: string | null;
            /** Expires At */
            expires_at: string | null;
            /**
             * Token
             * @description The token itself. It is shown only once.
             */
            token: string;
        };
        /** TokenInfo */
        TokenInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Token Prefix
             * @description First characters, for recognizing the token
             */
            token_prefix: string;
            /** Scopes */
            scopes: ("vault:read" | "vault:write" | "ai" | "automation")[];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Last Used At */
            last_used_at: string | null;
            /** Expires At */
            expires_at: string | null;
        };
        /** TokenList */
        TokenList: {
            /** Items */
            items: components["schemas"]["TokenInfo"][];
        };
        /** TrashItem */
        TrashItem: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Entity Type
             * @enum {string}
             */
            entity_type: "note" | "attachment" | "folder";
            /** Entity Id */
            entity_id: string | null;
            /** Original Path */
            original_path: string;
            /**
             * Deleted At
             * Format: date-time
             */
            deleted_at: string;
            /** Deleted By */
            deleted_by: string | null;
            /**
             * Purge After
             * Format: date-time
             */
            purge_after: string;
        };
        /** TrashList */
        TrashList: {
            /** Items */
            items: components["schemas"]["TrashItem"][];
            /** Next Cursor */
            next_cursor: string | null;
        };
        /** TreeNode */
        TreeNode: {
            /** Path */
            path: string;
            /** Name */
            name: string;
            /** Folders */
            folders: components["schemas"]["TreeNode"][];
            /** Notes */
            notes: components["schemas"]["NoteSummary"][];
            /**
             * Truncated
             * @description True when subfolders exist below the requested depth
             */
            truncated: boolean;
        };
        /** UpdateNoteRequest */
        UpdateNoteRequest: {
            /** Content */
            content: string;
            /** Base Revision */
            base_revision: string;
        };
        /** UpdatedSource */
        UpdatedSource: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Path */
            path: string;
        };
        /** UserInfo */
        UserInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Email */
            email: string;
            /** Display Name */
            display_name: string;
            /** Is Admin */
            is_admin: boolean;
            /** Timezone */
            timezone: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Last Login At */
            last_login_at: string | null;
        };
        /** UserPreferences */
        UserPreferences: {
            /**
             * Theme
             * @default system
             * @enum {string}
             */
            theme: "light" | "dark" | "system";
            editor?: components["schemas"]["EditorPreferences"];
            preview?: components["schemas"]["PreviewPreferences"];
        };
        /**
         * UserPreferencesPatch
         * @description Only the fields present change; `null` is not a value here.
         */
        UserPreferencesPatch: {
            /** Theme */
            theme?: ("light" | "dark" | "system") | null;
            editor?: components["schemas"]["EditorPreferencesPatch"] | null;
            preview?: components["schemas"]["PreviewPreferencesPatch"] | null;
        };
        /** VaultCounts */
        VaultCounts: {
            /** Notes */
            notes: number;
            /** Notes By Type */
            notes_by_type: {
                [key: string]: number;
            };
            /** Folders */
            folders: number;
            /** Attachments */
            attachments: number;
            /** Trash */
            trash: number;
            /** Open Conflicts */
            open_conflicts: number;
        };
        /** VaultIndexInfo */
        VaultIndexInfo: {
            /** Last Indexed At */
            last_indexed_at: string | null;
            /** Last Change Seq */
            last_change_seq: number;
            /**
             * Reindex
             * @enum {string}
             */
            reindex: "idle" | "queued" | "running";
        };
        /** VaultInfo */
        VaultInfo: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Role
             * @enum {string}
             */
            role: "owner" | "editor" | "viewer";
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            counts: components["schemas"]["VaultCounts"];
            storage: components["schemas"]["VaultStorageInfo"];
            index: components["schemas"]["VaultIndexInfo"];
            /** Settings */
            settings: {
                [key: string]: unknown;
            };
        };
        /** VaultMembership */
        VaultMembership: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Role
             * @enum {string}
             */
            role: "owner" | "editor" | "viewer";
        };
        /** VaultStorageInfo */
        VaultStorageInfo: {
            /** Notes Bytes */
            notes_bytes: number;
            /** Attachments Bytes */
            attachments_bytes: number;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    get_health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_readiness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadinessReport"];
                };
            };
            /** @description One or more required checks failed. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadinessReport"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_auth_status: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthStatus"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    setup_owner: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetupRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponse"];
                };
            };
            /** @description Too many attempts; see Retry-After. */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_csrf_token: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CsrfResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    change_password: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePasswordRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_sessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    revoke_other_sessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevokedSessions"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    revoke_session: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                session_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_tokens: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TokenList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    create_token: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TokenCreated"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    revoke_token: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_vault: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VaultInfo"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_vault_tree: {
        parameters: {
            query?: {
                /** @description Vault-relative path */
                path?: string | null;
                depth?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TreeNode"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_folder: {
        parameters: {
            query?: {
                /** @description Vault-relative path */
                path?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderListing"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    create_folder: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateFolderRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderInfo"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    delete_folder: {
        parameters: {
            query: {
                path: string;
                recursive?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TrashItem"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    move_folder: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MoveFolderRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MoveFolderResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_notes: {
        parameters: {
            query?: {
                folder?: string | null;
                recursive?: boolean;
                type?: string | null;
                tag?: string | null;
                favorite?: boolean | null;
                updated_after?: string | null;
                updated_before?: string | null;
                sort?: string;
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NoteList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    create_note: {
        parameters: {
            query?: {
                on_conflict?: "fail" | "rename";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateNoteRequest"];
            };
        };
        responses: {
            /** @description The note already existed (same client id). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    resolve_note: {
        parameters: {
            query?: {
                path?: string | null;
                link?: string | null;
                source_id?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResolveResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_note: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The note as JSON, or the raw file with `Accept: text/markdown`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                    "text/markdown": string;
                };
            };
            /** @description Not modified (If-None-Match matched the current revision). */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    update_note: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateNoteRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    delete_note: {
        parameters: {
            query?: {
                base_revision?: string | null;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TrashItem"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    patch_note_metadata: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MetadataPatchRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    move_note: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MoveNoteRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MoveNoteResponse"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    duplicate_note: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DuplicateNoteRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    download_note: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/markdown": string;
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_backlinks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BacklinkList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_related: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RelatedList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    record_note_opened: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_revisions: {
        parameters: {
            query?: {
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevisionList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    diff_revisions: {
        parameters: {
            query: {
                from: number;
                to?: number | null;
            };
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevisionDiff"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_revision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
                version: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevisionContent"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    name_revision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
                version: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NameRevisionRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevisionInfo"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    restore_revision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
                version: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreRevisionRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Note"];
                };
            };
            /** @description `revision_conflict` (with the current note) or `path_exists`. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_trash: {
        parameters: {
            query?: {
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TrashList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    empty_trash: {
        parameters: {
            query?: never;
            header?: {
                /** @description Must be `purge` */
                "X-Confirm"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurgeResponse"];
                };
            };
            /** @description `confirmation_required`: send `X-Confirm: purge`. */
            428: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    restore_trash_entry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                entry_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreTrashRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RestoreTrashResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    purge_trash_entry: {
        parameters: {
            query?: never;
            header?: {
                /** @description Must be `purge` */
                "X-Confirm"?: string | null;
            };
            path: {
                entry_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `confirmation_required`: send `X-Confirm: purge`. */
            428: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_attachments: {
        parameters: {
            query?: {
                folder?: string | null;
                mime?: string | null;
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttachmentList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    upload_attachment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_attachment"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttachmentUploadResponse"];
                };
            };
            /** @description `payload_too_large` */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description `file_type_not_allowed`: extension or content not accepted. */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_attachment_content_by_path: {
        parameters: {
            query: {
                path: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file bytes with their stored media type. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Not modified. */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_attachment_content: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                attachment_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file bytes with their stored media type. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Not modified. */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    delete_attachment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                attachment_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TrashItem"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    search_notes: {
        parameters: {
            query: {
                /** @description Words, "phrases", -exclusions, filters */
                q: string;
                in?: "all" | "title" | "content";
                folder?: string | null;
                type?: string | null;
                tag?: string | null;
                favorite?: boolean | null;
                created_from?: string | null;
                created_to?: string | null;
                updated_from?: string | null;
                updated_to?: string | null;
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_prompts: {
        parameters: {
            query?: {
                q?: string | null;
                category?: string | null;
                tag?: string | null;
                model?: string | null;
                favorite?: boolean | null;
                sort?: "-last_used" | "-uses" | "title" | "-updated_at";
                cursor?: string | null;
                limit?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PromptList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_prompt_facets: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PromptFacets"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_prompt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PromptDetail"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    render_prompt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RenderPromptRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RenderPromptResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    record_prompt_usage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                note_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PromptUsageRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PromptStats"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_recent: {
        parameters: {
            query?: {
                kind?: "opened" | "edited";
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecentList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_tag_tree: {
        parameters: {
            query?: {
                prefix?: string | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagTree"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_preferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserPreferences"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    update_preferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UserPreferencesPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserPreferences"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    start_reindex: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobAccepted"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_jobs: {
        parameters: {
            query?: {
                status?: ("queued" | "running" | "succeeded" | "failed" | "dead") | null;
                kind?: string | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    list_backups: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BackupList"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    start_backup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobAccepted"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
}
