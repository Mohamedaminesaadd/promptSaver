# PromptOS — Development Roadmap

> Status: Draft v1 · 2026-12-16 · Phase 0 output
> Related: [PROJECT_SPECIFICATION.md](PROJECT_SPECIFICATION.md) · [ARCHITECTURE.md](ARCHITECTURE.md)

## 1. Overview

Development runs in 13 phases, one per prompt (Prompt 0 → Phase 0, and so on). Each phase ends with working, tested software. Placeholders count as missing features, and every phase builds on real data.

| Milestone | Phases | Outcome |
|---|---|---|
| **M1 — Usable vault** | 1–5 | Obsidian-like vault with editor, prompts, links, tags, search and command palette |
| **M2 — Insight and output** | 6–8 | Knowledge graph, PDF/ZIP export and import, dashboard and analytics |
| **M3 — Intelligence** | 9–10 | AI assistant with retrieval and agent tools; Automation Studio |
| **M4 — Everywhere and production-ready** | 11–12 | Offline PWA with sync and conflicts; audit, hardening, deployment |

## 2. Cross-cutting rules (from the phase noted, then always)

| Rule | From |
|---|---|
| Every vault write goes through `VaultService` and carries `base_revision`; every mutation writes `revisions` and `change_log` | 3 |
| Every write records its `origin` (`web`, `external`, `workflow`, `agent`…) | 3 |
| Activity events are captured as features ship (`note.created`, `note.opened`, `prompt.copied`…), so analytics have history by Phase 8 | 3–4 |
| Frontend vault data flows through `services/vault/vaultRepository` (swapped to local-first in Phase 11) | 4 |
| No hard-coded sample data in product views; empty states instead | 2 |
| New Markdown syntax gets fixtures in `packages/markdown-spec/fixtures`, run by both test suites | 3 |
| The OpenAPI client is regenerated after API changes; CI fails on drift | 1 |
| Docs and CLAUDE.md "Status" are updated at the end of every phase | 0 |

## 3. Phases

### Phase 0 — Analysis and specification (Prompt 0) ✅
- **Deliverables:** `CLAUDE.md`, `docs/PROJECT_SPECIFICATION.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_DESIGN.md`, this roadmap.
- **Done when:** the documents are consistent with each other, decisions are recorded, and open questions are listed.

### Phase 1 — Foundation (Prompt 1) ✅
- **Repository:**
  - `.gitignore` (vault contents, `.env`, build outputs); the existing git repository (branch `main`) and its history are kept,
  - npm workspaces root and Makefile,
  - `.editorconfig` and `.env.example`.
- **Web:** Vite + React + TypeScript (strict), Tailwind v4, shadcn/ui init, React Router, TanStack Query, ESLint + Prettier, Vitest + Testing Library.
- **API:**
  - FastAPI app factory, pydantic-settings, structlog, problem+json handlers,
  - SQLAlchemy async + Alembic baseline migration (extensions and text-search configuration),
  - Ruff + mypy, pytest,
  - `/health` and `/health/ready`.
- **Infrastructure:** `docker-compose.yml` (db, api, worker stub, web/Caddy), `docker-compose.dev.yml`, `infrastructure/postgres/init`.
- **Contract:** `npm run gen:api` (openapi-typescript) and a typed `apiClient`. The frontend shows backend health on a status page.
- **Acceptance:**
  - `make dev` starts db, api and web,
  - `docker compose up` starts the full stack,
  - the health page shows the database as connected,
  - lint, type-check and tests pass in both apps.
- **Delivered (2026-12-16):**
  - `make setup`, `make dev`, `make test`, `make lint`, `make typecheck`, `make migrate`, `make gen-api`, `make gen-api-check`, `make up`, plus `make env`, which generates `.env` with fresh secrets and free ports.
  - Compose adds a one-shot `migrate` service that `api` and `worker` wait for.
  - Readiness reports the database, extensions, migrations, vault, configuration and worker (`not_initialized` until Phase 3).
  - Version holds:
    - React Router stays on 7 (as decided),
    - TypeScript stays on 5.9 because typescript-eslint and openapi-typescript do not support TS 6+ yet,
    - Vite is 8.

### Phase 2 — Design system and app shell (Prompt 2) ✅
- Tokens (`styles/tokens.css`) for color, typography, radius, shadow, blur and motion, in light and dark themes; a theme switcher (light, dark, system).
- Themed shadcn primitives: Button, Card, Dialog, Sheet, DropdownMenu, Popover, Tooltip, Tabs, Input, Select, Switch, Skeleton, Toast (sonner), Command (cmdk).
- App components: `AppShell`, `Sidebar`, `Rail`, `TopBar`, `BottomNav`, `PageHeader`, `EmptyState`, `StatCard`, `Panel`, `FloatingToolbar`, `KeyboardShortcut`.
- Navigation for the 8 sections, a global search UI and the command palette UI (actions are wired in Phase 5).
- Bundled Inter and JetBrains Mono, focus rings, `prefers-reduced-motion`, keyboard navigation.
- **Acceptance:**
  - Playwright screenshots at 390, 768, 1280 and 1600 px in both themes,
  - axe accessibility check with no serious violations,
  - no duplicated style definitions (everything comes from tokens).
- **Delivered (2026-12-16):**
  - **Tokens.** Everything lives in `apps/web/src/styles/tokens.css`, in light (`:root`) and dark (`.dark`) sets:
    - oklch colors, each with a `-foreground` pair; status sets for destructive, success, warning, info and AI;
    - type scale (Display, H1–H4, Body large, Body, Body small, Caption, Label, Code);
    - corners, elevations, backdrop blur, spacing, layout sizes, control heights, durations, easings, focus and layers.
    - `prefers-reduced-motion` drops every duration to 0.01 ms.
  - **Tailwind mapping.** `globals.css` maps the tokens in a single `@theme inline` block and resets Tailwind's default color, text, radius, shadow and blur scales, so only token utilities exist.
    - `cn` comes from `@/lib/utils` (it is configured with those scales). ESLint forbids importing it from anywhere else.
  - **Enforcement.** `src/styles/tokens.test.ts` fails the build on:
    - color literals outside `tokens.css`, palette classes, arbitrary colors and default text, shadow and blur sizes;
    - a dark token without a light counterpart, or a theme mapping to an undefined token;
    - text contrast below WCAG AA (4.5:1) or focus-ring and primary contrast below 3:1, in both themes.
  - **Theme.** Light, dark and system, with the `.dark` class on `<html>`:
    - `public/theme-init.js` applies it before first paint. It is an external script because the CSP is `script-src 'self'`.
    - The Zustand `theme-store` persists the choice; `startThemeSync` follows OS changes and other tabs.
  - **Components.**
    - `components/ui`: Button, Card, Badge, Skeleton, Dialog, Sheet, DropdownMenu, Popover, Tooltip, Tabs, Command, Input, Label, Select, Separator, Switch and Toaster.
    - `components/common`: PageHeader, EmptyState, ErrorState, PlannedFeature, PageSkeleton, StatCard, Panel, FloatingToolbar, KeyboardShortcut, Breadcrumbs, Logo and ThemeSelector.
    - `components/layout`: Sidebar, Rail, BottomNav, TopBar, NavigationSheet, AccountMenu and ThemeMenu.
    - `layouts/AppShell` composes them.
  - **Routes.** `/`, `/vault`, `/prompts`, `/graph`, `/analytics`, `/assistant`, `/automation`, `/settings` (Appearance, Keyboard and About tabs, synced to `?tab=`), `/system` (the Phase 1 status page, restyled) and a 404.
    - Pages are lazy-loaded inside the shell.
    - Each future feature shows a designed empty state naming the phase that delivers it. No data is fabricated.
  - **Shell by width.**

    | Width | Navigation |
    |---|---|
    | < 640 px | Bottom tab bar (Dashboard, Vault, Prompts, Assistant, More → sheet). It is hidden and inert while the virtual keyboard is open. |
    | 640–1023 px | Icon rail |
    | ≥ 1024 px | Collapsible sidebar; the state persists |

    Safe-area insets are applied. No width scrolls horizontally.
  - **Command palette and search.**
    - The command palette opens with Ctrl/⌘ K and reads from a registry. It holds real navigation, theme and sidebar commands only.
    - Search opens with `/` and runs against a typed `SearchProvider`. Until Phase 5 provides one, it says that search is not available yet.
  - **State.** UI state lives in small Zustand stores (`theme`, `layout`, `overlay`, command registry), server state in TanStack Query, and URL state in React Router.
  - **Tests.**
    - Vitest: 20 files, 212 tests.
    - Playwright (`make e2e`, system Chrome): 230 tests at 390, 768, 1280 and 1600 px in both themes, with 120 screenshots. They also cover keyboard flows, first paint without a theme flash, reduced motion and the production CSP.
    - axe: 104 scans across the routes and overlays (WCAG 2.0/2.1/2.2 A and AA) with 0 violations of any impact.
    - Artifacts go to `apps/web/test-artifacts/` (git-ignored; documented in its README).
  - **Known limitations.**
    - Safe-area insets and the virtual keyboard cannot be emulated in desktop Chrome; unit tests cover them.
    - The account menu is a placeholder until Phase 3.
    - Search has no provider until Phase 5.
    - Full-page screenshots draw fixed bars where the viewport ended.

### Phase 3 — Vault core and auth (Prompt 3) ✅
- **Auth:** users, sessions (cookie + CSRF), setup wizard API, login and logout, session list, PATs, rate limiting on login.
- **Vault core:** `VaultPath`, `VaultStorage` (atomic writes, symlink guard), `markdown/` indexer (ruamel round-trip, links, tags, chunks).
- **Index and history:**
  - index tables, `revisions`, `trash_entries`, `change_log`,
  - per-vault advisory lock,
  - link resolution and re-resolution.
- **REST:**
  - notes (CRUD, move/rename with link updates, duplicate),
  - folders, attachments (validation: size, magic bytes, names),
  - trash, revisions (list, diff, restore), basic search.
- **Worker:**
  - jobs table and loop,
  - startup reconciliation and watchdog watcher with periodic rescan fallback,
  - `reindex`, `trash.purge` and `revisions.thin` jobs.
- Starter folders and templates at setup. Backup script (vault tar plus `pg_dump`).
- **Tests:**
  - CRUD for every resource,
  - path-traversal suite (`..`, absolute, encoded, NUL, symlink escape, reserved names, case collisions, NFC/NFD),
  - external-edit ingestion, rename detection,
  - revision conflict (409), reindex idempotency, authorization (viewer is read-only, no cross-vault access),
  - markdown fixtures.
- **Acceptance:**
  - a file created with the API is readable as plain Markdown on disk,
  - a file edited in a text editor shows up updated in the API within 2 s,
  - dropping the index and reindexing restores identical results.
- **Delivered (2026-12-16):**
  - **Migration** `434d5a0954a6` (`vault_core_and_auth`) adds 22 tables:
    - accounts: `users`, `sessions`, `api_tokens`, `user_settings`, `vaults`, `vault_members`;
    - index: `folders`, `notes`, `note_aliases`, `tags`, `note_tags`, `links`, `note_chunks`, `attachments`;
    - history: `revisions`, `trash_entries`, `change_log`, `consumer_offsets`, `sync_conflicts`, `audit_log`;
    - jobs: `jobs`, `worker_heartbeats`.

    The models match the migration exactly (`test_schema_drift`).
  - **Auth.**
    - First-run setup creates the owner, the default vault, the membership, the settings, and optionally starter folders and templates. There is no public registration.
    - Passwords: Argon2id, 12 characters minimum.
    - Sessions: opaque tokens stored as hashes, HttpOnly SameSite=Lax cookie (`__Host-` and Secure in production), idle and absolute expiry, revocation, the session list, "revoke others", and password change (which revokes the other sessions).
    - CSRF: an HMAC token sent in `X-CSRF-Token`, plus an `Origin` check on unsafe requests.
    - Login and setup are rate-limited per address and per account.
    - Personal access tokens: `pat_…` with scopes `vault:read`, `vault:write`, `ai` and `automation`; stored as hashes and shown once.
    - Roles: owner, editor and viewer. Viewers are read-only and there is no cross-vault access.
  - **Vault core** (`app/vault`, `app/markdown`, `app/services/vault`).
    - `VaultPath` validates every path; `VaultStorage` is the only code that touches files (atomic writes, fsync, symlink guard). An architecture test enforces this.
    - The Markdown parser covers frontmatter (ruamel round-trip), wikilinks, embeds, Markdown links, tags, headings, block ids and tasks.
    - `VaultService` runs the write pipeline under the per-vault advisory lock. Every mutation records its origin, a revision and a `change_log` row in one transaction. A stale `base_revision` returns 409 and keeps the losing content in `sync_conflicts`.
    - Renames rewrite links in the shortest unambiguous form, skipping code. Deletes go to `.trash/`.
  - **REST** (40 paths): vault and tree, folders, notes (CRUD, resolve, move, duplicate, download, metadata patch, ETag/304), revisions (list, diff, restore, name), trash (restore, purge with `X-Confirm: purge`), attachments (allowlist, magic bytes, sanitized names, sandboxed and `nosniff` serving, SVG as download) and full-text search (filters, plain-text snippets with match ranges, cursor pagination). Body limits answer 413.
  - **Worker** (`python -m app.worker`):
    - a PostgreSQL job queue (`SKIP LOCKED`, priorities, retries with exponential backoff, dedupe keys, heartbeats, graceful shutdown);
    - a scheduler for `trash.purge` (hourly), `revisions.thin` (daily) and `backup.snapshot` (`BACKUP_INTERVAL_HOURS`);
    - startup reconciliation, the watchdog watcher (500 ms debounce) and a periodic rescan. External moves are detected by hash or frontmatter `id`.
    - `make reindex` and `POST /admin/reindex` rebuild the index from the files.
    - Readiness now reports the worker heartbeat.
  - **Backups.** `infrastructure/scripts/backup.sh` and `restore.sh` (`make backup`, `make restore file=…`), plus the worker snapshot, all write the same `tar.gz` (manifest, `pg_dump`, vault). The API image now includes `postgresql-client-16`.
  - **Web.**
    - `/setup` and `/login` screens outside the shell (zod validation, clear errors for wrong credentials, rate limiting, network failures and setup already done).
    - `RequireAuth` guards the shell and returns to the requested page after sign-in.
    - Session expiry: any 401 `session_expired` or `not_authenticated` answer clears the CSRF token and shows the sign-in page with a notice.
    - The account menu shows the real user, vault and role, and offers sign-out.
    - The Vault page shows real counts, storage, index state and the top-level folders, and lets the owner rebuild the index. The explorer and editor are Phase 4.
    - The session lives only in the HttpOnly cookie and the CSRF token only in memory. Nothing auth-related is in web storage.
  - **Fixed along the way.** Hover and pressed fills of primary and destructive buttons used translucent colors that fell to about 4.2:1 contrast in the light theme. They now use `--primary-hover`/`--primary-active` and `--destructive-hover`/`--destructive-active` tokens, which are checked for 4.5:1. Zod is imported only from `@/lib/zod` (jitless), because its `new Function` probe trips the production CSP. A vault created while the worker runs (first-run setup) is reconciled as soon as its watcher starts; before the fix, files written in the first seconds waited for the periodic rescan. A real-stack test (setup, external edit, reindex, sign-out, revoked session, CSRF) found this.
  - **Tests.**
    - pytest: 272 passed against real PostgreSQL (unit and integration). They include negative tests for path traversal (`..`, absolute, encoded, NUL, backslash, symlink escape, reserved names, case collisions, NFC/NFD), CSRF and Origin, roles (viewer read-only, other vault), token scopes, upload validation (magic bytes, extension, size, SVG served as a download) and archive validation on restore.
    - Vitest: 24 files, 267 tests, including the auth guard, sign-in, setup, session expiry, sign-out, the Vault page and the zod/CSP guard.
    - Playwright: 290 passed (10 skipped by design: desktop-only or mobile-only checks) at 390, 768, 1280 and 1600 px in both themes, including setup, sign-in, sign-out and session expiry. axe: 136 scans, 0 violations of any impact.
    - Markdown fixtures in `packages/markdown-spec/fixtures` (8 cases).
  - **Acceptance evidence.**
    - Notes created through the API are checked byte for byte on disk.
    - A file written outside PromptOS is indexed in under 2 s (measured in `test_worker_runtime`).
    - Truncating the index and reconciling restores the same index (`test_reindex`).
    - A backup restored into a scratch database serves the same notes (`test_backup_restore`).
  - **Known limitations.**
    - Rate limiting is in-process: it holds per API process and resets on restart.
    - The restore script restores the default vault only, the only vault the app creates today.
    - Attachments get new ids when the index is rebuilt from an empty database. Links to them are by path and are unaffected.
    - Links in frontmatter properties report line 1.
    - Rendered-HTML expectations and the TypeScript side of the Markdown fixtures arrive with the preview in Phase 4.
    - Search uses PostgreSQL full-text search only. Fuzzy suggestions and the query grammar UI are Phase 5.

### Phase 4 — Editor and prompt management (Prompt 4) ✅
- **Vault layout:** three resizable panes. Explorer with nested folders, drag-and-drop move, context menus, search box, collections, tags and favorites sections.
- **Editor:**
  - CodeMirror 6 with Markdown and GFM,
  - code-block highlighting, formatting commands and shortcuts,
  - edit, preview and split modes,
  - autosave with `base_revision` and conflict banner,
  - undo and redo, word count and reading time,
  - paste or drop to upload attachments, breadcrumbs and title field.
- **Preview:** the markdown-it pipeline with DOMPurify, sharing fixtures with the backend.
- **Inspector:** properties editor (round-trip metadata patch), tags, backlinks, related notes, AI actions placeholder area (hidden until Phase 9; no fake buttons).
- **Prompts:**
  - prompt list and detail, variables form (from `{{vars}}` and metadata), live rendered preview,
  - copy (records usage), duplicate, favorite, export MD,
  - versions (revision list, diff, restore, named versions),
  - "Execute" is wired in Phase 9 and shows "Configure an AI provider" until then.
- **Acceptance:**
  - edits survive reload,
  - a concurrent edit from another tab produces a conflict banner, not data loss,
  - preview output matches the backend fixtures.

- **Delivered (2026-12-17):**
  - **Backend.**
    - Migration `7c1e5a2f9d30`: `prompt_executions` (copy and export usage) and `activity_events` (`note.opened`). Both are app data, so `reindex` leaves them alone.
    - `app/markdown/prompts.py` (pure): prompt text (the first ```` ```prompt ```` block, else the body), `{{name}}` discovery with `\{{` escapes, variable metadata from the `variables` frontmatter list (types text, multiline, number and select; defaults; required; options) with warnings for ignored settings, and rendering. Fixtures in `packages/markdown-spec/fixtures/prompts` (4 cases) run in Python and TypeScript.
    - 11 new paths (51 in all): `GET /prompts` (search, category, tag, model, favorite, four sorts, cursor), `/prompts/facets`, `/prompts/{id}`, `POST /prompts/{id}/render` (no AI), `POST /prompts/{id}/usage` (PostgreSQL only, never the file), `GET/PATCH /settings` (editor and preview preferences), `GET /recent`, `GET /tags` (tag tree), `GET /notes/{id}/backlinks`, `/related` and `POST /notes/{id}/opened`.
    - `POST /notes` builds the path from `folder` and `title` (renaming on conflict when asked) and stamps `frontmatter` values into the given `content`.
    - The Caddy CSP allows `https:` images; the preview sanitizer still blocks them unless the user enables them.
  - **Web.**
    - Vault workspace (`features/vault`): resizable explorer, note and inspector panes from 1280 px, two panes from 768 px, one pane with drawers on phones; sizes and open panes are remembered.
    - Explorer: lazy folder tree, create, rename, move (dialog or drag and drop), duplicate, download, move to trash (confirmed), context menus and a keyboard-reachable "More" menu, a filter, and Favorites, Recent, Collections and Tags sections, all from the API. Icons and colors per note type.
    - Editor (`features/editor`): CodeMirror 6 with GFM, toolbar (touch-sized at the bottom on phones), shortcuts, undo and redo, optional line numbers, edit, split and preview modes (Ctrl/Cmd+E), title field, breadcrumbs, status bar (save state, words, reading time, cursor, last update), version history, download.
    - Autosave and conflicts as described in ARCHITECTURE.md §5.5: 1 s idle, 5 s maximum, on blur, before navigation and on Ctrl/Cmd+S; local drafts; a 409 never replaces either version.
    - Preview (`lib/markdown`, `components/common/MarkdownView`): markdown-it with the backend's conventions (wikilinks, embeds, tags, callouts, footnotes, task lists), DOMPurify, lazy highlight.js, safe external links, external images blocked by default.
    - Attachments: upload from the picker, paste and drop, insert existing files, `![[name]]` embeds shown in the preview.
    - Inspector: properties through the metadata PATCH (title, type, favorite, tags, aliases, custom scalar properties; lists and objects read-only), invalid YAML shown as a warning and never rewritten, details, backlinks with context, related notes. No AI controls.
    - Prompt library (`features/prompts`): cards or list, search, category and tag filters, favorites, four sorts, usage from the database, "New prompt"; prompt workbench with the variable form (per type, required markers), live preview with unfilled placeholders marked, copy rendered or raw (validated), duplicate, favorite, export Markdown, history (view, compare, restore, name), "Save version". Execution shows the Phase 9 message; nothing is simulated.
    - Settings → Editor: line numbers, wrapping, default mode, external images (saved to the account).
    - Shortcuts: `Mod+N` or `Alt+N` new note, `Mod+S` save, `Mod+E` preview, `Mod+\` explorer, `Mod+Shift+\` inspector; the palette has a Vault group.
  - **Fixed along the way.** MSW 3 renamed `onUnhandledRequest` to `onUnhandledFrame`, so the old option was silently ignored and a stray request could reach a local service; every MSW server now fails on unhandled requests. The active explorer row and the move dialog's selection used `text-primary` on a 10% primary fill (below 4.5:1), and now use the accent tokens. The workspace height now includes the TopBar's and BottomNav's 1px borders (it overlapped the tab bar by one pixel).
  - **Tests.**
    - pytest: 314 passed against real PostgreSQL (42 new: prompt parsing, the prompt, settings and workspace endpoints, roles and negative cases).
    - Vitest: 37 files, 390 tests. The vault API is an in-memory model (`src/test/vault-model.ts`) served through MSW (`src/test/fake-vault.ts`) with revisions, 409 conflicts and merge patches: editor (open, Ctrl+S, autosave, modes, conflicts and every resolution, drafts, reload, paste upload, rename, invalid frontmatter, viewer, toolbar), autosave timing, explorer (tree, create, rename, move, drag and drop, trash, filter, viewer), workspace layouts, inspector patches, prompt library and workbench, revision history, editor settings, preview fixtures and XSS corpus, prompt fixtures, diff.
    - Playwright: 338 passed (10 skipped by design) at 390, 768, 1280 and 1600 px in both themes. The same model serves every tab of a test (`tests/e2e/support/vault-backend.ts`). New `editor.spec.ts`: create and autosave then reload, Ctrl+S, preview sanitizing, two tabs with a conflict, image upload, inspector, prompt variables and copy, prompt creation, plus screenshots and axe for the editor and prompt screens. axe: 160 scans, 0 violations of any impact.
    - Real stack (Vite, FastAPI, PostgreSQL test database, worker, scratch vault), each step checked on disk: note creation with its id, autosave, reload, favorite via the metadata patch with the other keys kept, a two-tab conflict saved as a copy with a new id, a real multipart upload shown in the preview, restoring version 1, title property and explorer rename, prompt creation, variables, copy and usage with the file untouched.
  - **Known limitations.**
    - Wikilink and tag autocomplete, create-on-click and alias handling in the editor are Phase 5.
    - Notes don't refresh when another device saves until the note is reopened or the window regains focus; live updates (SSE `vault.changed`) come later. The conflict flow covers the overlap.
    - Custom list and object properties are read-only in the inspector (edit them in the text).
    - Upload tests in jsdom stub the repository call (jsdom's `FormData` cannot cross Node's fetch); the real multipart path is covered by Playwright and the real-stack run.
    - Large notes render on the main thread (no worker yet).
    - The running Docker images were not rebuilt in this phase (disk space); `make up` rebuilds them.

### Phase 5 — Knowledge features (Prompt 5)
- **Links:** wikilink parsing and autocomplete (titles, aliases, headings), navigation, create-on-click for unresolved links with suggestions, broken-link report, embeds (notes and images).
- **Backlinks and aliases:** backlinks with context; aliases (resolution and suggestion; inserts `[[File|Alias]]`).
- **Tags:** tag tree with counts, nested tags, filtering, autocomplete, tag rename (with confirmation).
- **Templates:** management and "New from template" with Obsidian placeholders.
- **Search:** advanced search page with the query grammar, filters and highlighted snippets.
- **Navigation:**
  - quick switcher (Ctrl/Cmd+P) with trigram fuzzy matching,
  - command palette (Ctrl/Cmd+K) with a command registry, shortcuts and their fallbacks, a shortcut settings page,
  - favorites, recent files (opened and edited), quick capture dialog.
- **Acceptance:**
  - renaming a note updates links in other files (verified on disk),
  - all features work against real backend data,
  - keyboard-only operation is possible.

### Phase 6 — Knowledge graph (Prompt 6)
- `/graph` endpoint (global and local, with filters and ETag).
- Sigma.js + graphology; ForceAtlas2 in a web worker; cached positions.
- Node styles per type, orphan and unresolved display, hover card, click to open, drag, zoom and pan, search, filters (tag, folder, type), neighbor highlight.
- Local graph panel in the inspector; graph settings (forces, labels, sizes).
- **Performance test:** a generated test vault of 5,000 notes and 20,000 links stays at 30 fps or more; filters respond in under 100 ms.
- **Acceptance:** the graph matches `links` exactly (tested); no layout work happens on the main thread.

### Phase 7 — Export and portability (Prompt 7)
- **Export pipeline:** HTML assembly, nh3, Jinja2 templates, print CSS (light and dark), Pygments, WeasyPrint with a restricted URL fetcher.
- **PDF features:** cover, TOC with page numbers, running header and footer, page numbers, metadata block, page breaks per document, repeated table headers, wrapped code, embedded images, internal links in multi-document PDFs.
- **Scopes and jobs:** note, prompt, selection, collection and folder scopes; exports as worker jobs with TTL; synchronous preview endpoint.
- **Export dialog:** format, page size, margins, TOC, page numbers, metadata, theme, title, subtitle and author fields, pdf.js preview.
- **Portability:**
  - `.md` download, folder and vault ZIP with manifest,
  - ZIP import (stage, validate, report, commit with strategy) with zip-slip and zip-bomb guards.
- **Tests:**
  - PDF text extraction (pypdf) checks the title, TOC entries, page count, links and code text,
  - ZIP round-trip (export, import into an empty vault, identical hashes),
  - malicious ZIP suite.
- **Acceptance:** an exported vault opens in Obsidian with links, tags and attachments intact.

### Phase 8 — Dashboard and analytics (Prompt 8)
- Aggregation services and `/dashboard/*` and `/analytics/*` endpoints (timezone-aware).
- Widgets: totals, favorites, recent opened and created, activity feed, storage, active automations, AI overview (shown as "not configured" until Phase 9, never zero-faked).
- Analytics page (Recharts): notes over time, top prompts, top tags, collection activity, executions, AI usage, tokens, cost (when priced), automations.
- Interactions: range presets, custom dates, collection filter, drill-down to lists.
- Customization with react-grid-layout: add, remove, move and resize widgets; layouts saved per breakpoint.
- Designed empty states with getting-started steps.
- **Tests:** aggregation correctness against seeded records; the empty vault shows empty states; no endpoint returns synthetic data.

### Phase 9 — AI assistant (Prompt 9)
- **Providers:** the `AIProvider` interface and four adapters; provider settings UI (encrypted keys, test, model list); pricing table.
- **Chat:** SSE streaming, Markdown rendering, code highlighting, history, rename, pin, archive, copy, regenerate, save as note.
- **Retrieval and context:** FTS retrieval over `note_chunks`, token-budget packing, context picker (none, notes, collections, folders, vault), context preview and disclosure, external-context confirmation, `ai: exclude` support.
- **Prompt Engineer:** analyze (structured), improve, adapt, compare versions, generate templates.
- **Agent:** tool registry with risk levels, approval flow, tool execution log, loop limits.
- **Prompt execution:** "Execute" from Phase 4 is wired to the assistant.
- **Optional:** pgvector embeddings (Ollama `nomic-embed-text` or provider), hybrid retrieval with RRF.
- **Tests:**
  - provider adapters against recorded or mocked HTTP,
  - streaming parser,
  - context policy (external, vault scope, exclusion),
  - approval flow,
  - token and cost accounting,
  - live smoke test against local Ollama when available.

### Phase 10 — Automation Studio (Prompt 10)
- **Backend:** node registry with JSON Schemas; validator; expression resolver; execution engine; retries with idempotency keys; scheduler (croniter, timezone); change-log consumer for event triggers (settled updates, loop guard, depth limit); webhook endpoint; HTTP policy with SSRF guard.
- **Nodes:**
  - triggers: manual, schedule, note created, note updated, prompt created, webhook,
  - AI: generate, improve prompt, summarize, classify, generate tags, analyze,
  - vault: create, update, move, add tags, create collection, save AI result,
  - utility: condition, transform, delay, filter, notification.
- **Frontend:** React Flow canvas, palette, config forms generated from schemas, inline validation, save, duplicate, activate and deactivate, manual run, run history, node-level status, logs and errors, retry from node, approvals.
- **Templates:** the two example workflows from the brief ship as one-click templates.
- **Tests:** validation cases, engine (branches, failures, retry from node), scheduler (missed runs, dedupe), loop guard, SSRF guard, no code execution path exists.

### Phase 11 — PWA, offline and sync (Prompt 11)
- **PWA:** manifest, icons (maskable), `injectManifest` service worker, app-shell precache, install prompt UX, share target (`/capture`), `storage.persist()`.
- **Local store:** Dexie schema (notes, folders, tags, outbox, conflicts, meta); local-first `vaultRepository`; content caching policy (opened, recent, favorites, pinned folders).
- **Sync engine:** bootstrap, change pull, outbox push with coalescing, idempotent `op_id`s, retry with backoff on reconnect, SSE wake-ups.
- **Conflicts and status:** conflict center and resolution UI (side-by-side diff, keep mine, keep theirs, merge editor pre-filled with diff3, keep both); sync status indicator.
- **Mobile polish:** bottom nav, editor toolbar above the keyboard, quick capture, favorites, search.
- **Tests:**
  - fake-indexeddb unit tests for the outbox and conflicts,
  - Playwright offline scenarios (go offline, edit, create, reconnect, verify server),
  - two-context conflict scenario,
  - PC → Android → PC round-trip scenario.
- **Docs:** PWA installation for Android (Chrome) and desktop (Chrome, Edge); HTTPS setup options.

### Phase 12 — Audit, hardening and deployment (Prompt 12)
- Full test pass: unit, integration, component, end-to-end, responsive; coverage report.
- **Security audit:** authN/Z, CSRF, CSP, XSS (malicious Markdown corpus), uploads, path traversal, rate limits, secrets scan (gitleaks), dependency audit (`npm audit`, `pip-audit`), SSRF, workflow restrictions.
- **Performance:** 10,000-note vault — search, graph, dashboard, sync bootstrap; lazy-loading audit; mobile Lighthouse.
- **Deployment:** production Dockerfiles (multi-stage, non-root), compose with healthchecks, persistent volumes, backup and restore scripts tested end to end, migration procedure.
- **Docs:** README, CLAUDE.md, ARCHITECTURE, API_DESIGN, DEPLOYMENT, USER_GUIDE.
- **Acceptance:** every "FINAL REQUIREMENTS" item in Prompt 12 is verified by a test or a documented manual check, and the issues found are fixed.

## 4. Quality gates (every phase)

- `make lint typecheck test` passes (Ruff, mypy, ESLint, tsc, pytest, Vitest).
- Migrations apply to an empty database and to the previous head.
- The OpenAPI client is regenerated without drift.
- New UI is checked at mobile and desktop widths, in light and dark themes.
- No secrets in the repository. `.env.example` is updated for new settings.
- CLAUDE.md "Status" and the affected docs are updated.

## 5. Risk register

| # | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| 1 | The index drifts from files edited outside PromptOS | Wrong links and search; silent overwrite | Medium | Hash check before every write; watcher plus periodic rescan; reconciliation at startup; idempotent reindex |
| 2 | Frontmatter reformatting annoys Obsidian users or breaks plugins | Trust loss | Medium | ruamel round-trip; only touch `id` and `updated`; fixture tests on real-world YAML |
| 3 | Three Markdown renderers disagree (index, preview, PDF) | Broken links in one view | High | Same engine family; shared fixtures run by both test suites |
| 4 | `change_log` gaps from out-of-order commits | Sync misses changes | Medium | Per-vault advisory lock serializes vault writes; tests with concurrent writers |
| 5 | Android can't install the PWA over plain HTTP on the LAN | Mobile features unusable | High | HTTPS documented as a requirement (Tailscale, domain + Caddy, or internal CA) |
| 6 | inotify doesn't propagate through Docker Desktop bind mounts (macOS/Windows) | External edits picked up late | Medium | Periodic rescan fallback (configurable) |
| 7 | Bind-mounted vault files owned by root | User can't edit files on the host | Medium | Containers run as `${UID}:${GID}` |
| 8 | Prompt injection through note content in agent mode | Unwanted edits | Medium | Approval for every write tool; no network tool; tool results treated as data; revisions make changes reversible |
| 9 | Vault context leaks to external AI | Privacy breach | Low–Medium | Scope default `none`; disclosure preview; vault-scope confirmation; `ai: exclude`; `context_refs` audit |
| 10 | Workflow loops or AI cost runaway | Cost, noise | Medium | Settled `note_updated`; origin-based loop guard; depth limit 3; per-run token and time limits |
| 11 | Double execution of scheduled or retried jobs | Duplicate notes | Medium | Dedupe keys; `run_id:node_id` idempotency; SKIP LOCKED with visibility timeout |
| 12 | WeasyPrint limits (no JS; some modern CSS) | Math and diagrams missing in PDF | Medium | Server-side pre-render (planned); clear unsupported-feature notes |
| 13 | IndexedDB eviction on mobile | Offline cache lost | Medium | `storage.persist()`; server remains authoritative; outbox flushed eagerly |
| 14 | Browser-reserved shortcuts (Ctrl+N, Ctrl+Shift+P) | Expected shortcuts don't work in tabs | High | Fallback bindings; rebindable shortcuts; full set in the installed PWA where allowed |
| 15 | Case and Unicode filename collisions across operating systems | Duplicates, broken links on Windows/macOS | Medium | NFC normalization; case-insensitive uniqueness; portable-name validation |
| 16 | Scope size (13 phases) | Delays, half-built features | High | Milestones deliver usable increments; each phase has acceptance criteria; stretch goals marked |
| 17 | SF Pro licensing | Legal | Low | System font stack; bundle Inter and JetBrains Mono instead |
