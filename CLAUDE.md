# CLAUDE.md — PromptOS

PromptOS is a self-hosted, Apple-inspired personal knowledge and AI workspace. It combines an Obsidian-style Markdown vault, a prompt library, an AI assistant, an automation studio, analytics and PDF export, and installs as a PWA on desktop and Android.

## Status

- **Phase 0 (analysis and documentation): completed, 2026-12-16.**
- **Phase 1 (foundation): completed, 2026-12-16.** Every acceptance criterion is verified:
  - monorepo, Makefile, `.env` generation,
  - FastAPI with health and readiness, Problem Details and structlog,
  - SQLAlchemy async, Alembic baseline (extensions and the `promptos` text-search configuration),
  - worker stub with graceful shutdown,
  - React shell with a live System status page,
  - typed OpenAPI client with a drift check,
  - Docker Compose (db, migrate, api, worker, web/Caddy),
  - tests against real PostgreSQL.
- **Phase 2 (design system and app shell): completed, 2026-12-16.** Every acceptance criterion is verified:
  - design tokens with a single Tailwind `@theme` mapping, enforced by `src/styles/tokens.test.ts`,
  - light, dark and system themes with no flash at first paint,
  - themed shadcn primitives plus the app components,
  - responsive shell (bottom tab bar, rail, sidebar) with 8 destinations, a 404 page, the command palette and the search UI,
  - 212 Vitest tests, 230 Playwright tests at 390, 768, 1280 and 1600 px in both themes, and axe with 0 violations.
- **Phase 3 (vault core and auth): completed, 2026-12-16.** Every acceptance criterion is verified:
  - setup, login and logout, sessions, personal access tokens, CSRF with an Origin check, and login rate limiting;
  - migration `434d5a0954a6` (22 tables);
  - `VaultPath` and `VaultStorage` (the only file access, enforced by `tests/unit/test_architecture.py`) and the Markdown parser;
  - the `VaultService` write pipeline with revisions, 409 conflicts kept in `sync_conflicts`, trash, attachments and link rewriting;
  - full-text search;
  - a PostgreSQL job queue, scheduler, startup reconciliation, watcher and rescan in the worker (external edits indexed in under 2 s);
  - reindex equivalence; `backup.sh` and `restore.sh` verified by a round trip;
  - web setup and login screens, the auth guard, session-expiry handling and the Vault status page.

  Details are in the roadmap's Phase 3 "Delivered" section.
- **Phase 4 (editor and prompt management): completed, 2026-12-17.** Every acceptance criterion is verified:
  - migration `7c1e5a2f9d30` (`prompt_executions`, `activity_events`); prompt parsing in `app/markdown/prompts.py` with shared fixtures; prompts, settings, recent, tags, backlinks, related and opened endpoints (51 paths);
  - vault workspace: explorer (tree, drag and drop, menus, favorites, recent, collections, tags, filter), CodeMirror editor (toolbar, shortcuts, edit/split/preview, status bar), inspector (metadata PATCH, backlinks, related), responsive at desktop, tablet and phone widths;
  - autosave with `base_revision`, local drafts and a conflict dialog that never replaces a version silently; attachments by picker, paste and drop;
  - sanitized preview with the backend's syntax; prompt library and workbench (variables, live preview, copy with usage in PostgreSQL, history, named versions; execution shows the Phase 9 message);
  - pytest 314, Vitest 390, Playwright 338 (axe: 160 scans, 0 violations) and a real-stack run checked on disk.

  Details and known limitations are in the roadmap's Phase 4 "Delivered" section. The Docker images were not rebuilt (disk space).
- **Next: Phase 5, Knowledge features** (Prompt 5). See [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).
- Update this section at the end of every phase.

## Read before working

| Doc | Read it when |
|---|---|
| [docs/PROJECT_SPECIFICATION.md](docs/PROJECT_SPECIFICATION.md) | You need scope or requirements, or you touch the **vault file format** (§6 is a public contract) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | You add a module or touch the write path, sync, AI, automation, export or security |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | You write a model or migration |
| [docs/API_DESIGN.md](docs/API_DESIGN.md) | You add or change an endpoint |
| [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) | You start a phase; it lists the acceptance criteria and cross-cutting rules |

## Non-negotiable rules

1. **Markdown files are the source of truth for notes.** PostgreSQL holds indexes, revisions and app data. Every derived table must be rebuildable from the vault (`reindex`).
2. **One write path.** Only `VaultService` → `VaultStorage` touches vault files. Never use `open()`, `Path.write_text` or `shutil` on the vault anywhere else.
3. **Every path goes through `VaultPath.parse`.** Never join user input onto a filesystem path directly. Never return absolute paths from the API.
4. **Every note write carries `base_revision`.** A mismatch returns 409 and preserves both versions. Never overwrite silently.
5. **Don't reformat user files.** Edit frontmatter with ruamel.yaml in round-trip mode, and only touch `id` and `updated` (plus whatever the user explicitly changed). Preserve unknown keys, order, comments and line endings.
6. **Obsidian compatibility:** wikilinks resolve by filename, `.trash/` is used for deletes, and links are written in the shortest unambiguous form.
7. **No fake data.** Product views show real records or a designed empty state. Never seed statistics.
8. **Secrets stay server-side.** API keys come from env or are AES-GCM-encrypted in the database. They are never sent to the frontend, logged, or committed. `.env` is git-ignored.
9. **External AI receives vault content only when the user chose it.** Respect `ai: exclude`. Vault-wide context sent to a non-local provider needs explicit confirmation.
10. **No code execution from user input** in workflows or agents. Use registered tools and nodes with schemas and risk levels. Write and destructive actions need approval.
11. **Every mutation records `origin`** (`web`, `sync`, `external`, `workflow`, `agent`, `import`, `restore`) and writes `revisions` and `change_log` in the same transaction, under the per-vault advisory lock.

## Architecture in brief

```text
React PWA (Dexie offline store, TanStack Query, Zustand)
   │ REST /api/v1 + SSE (cookie session + CSRF)
Caddy (TLS, static, reverse proxy)
   │
FastAPI "api"  ── PostgreSQL 16 (+pgvector)  ── "worker" (same codebase: jobs, scheduler, watcher)
   │
vault-data/*.md  (bind mount; editable by Obsidian too)
```

**Backend layering:** `api/v1` routers (thin) → `services/` (use cases, transactions, authorization) → `repositories/` (SQL only) plus the subsystems `vault/`, `markdown/` (pure parsing), `ai/`, `automation/`, `jobs/` and `exporting/`. Subsystems never import routers or services. Tools and nodes get a capability context.

**Frontend:** `features/<name>/` exposes its public API only through `index.ts`. `components/ui` holds shadcn primitives, `components/common` app-level parts, `layouts/` the shell, and `pages/` thin route components. Vault data goes through `services/vault/vaultRepository`.

## Stack

**Installed so far:**

- **Web:** React, TypeScript, Vite, Tailwind, shadcn/ui, lucide-react, React Router, TanStack Query, Zustand, openapi-typescript and openapi-fetch.
  - Added in Phase 2: cmdk, sonner, `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono`.
  - Added in Phase 3: zod (import it from `@/lib/zod` only; ESLint enforces it).
  - Added in Phase 4: CodeMirror 6 (`@codemirror/*`, `@lezer/highlight`), markdown-it with `markdown-it-footnote`, DOMPurify, highlight.js (loaded per language on demand) and react-resizable-panels.
  - Dev only: `@playwright/test`, `@axe-core/playwright` and, from Phase 4, `msw`. Playwright uses the system Google Chrome (`channel: "chrome"`), and no browser is downloaded.
- **API:** FastAPI, Pydantic and pydantic-settings, SQLAlchemy and asyncpg, Alembic, structlog.
  - Added in Phase 3: argon2-cffi, ruamel.yaml, markdown-it-py with mdit-py-plugins, watchdog and python-multipart.
  - UUIDv7 (`app/core/ids.py`) and magic-byte checks (`app/vault/filetypes.py`) are in-house, not dependencies.
  - The API image includes `postgresql-client-16` (from the PGDG repository) for backups.

Everything else below is added in the phase that needs it, and not before. Exact versions are in `apps/web/package.json`, `package-lock.json`, `apps/api/pyproject.toml` and `apps/api/requirements.lock`.

- **Web:** React 19 · TypeScript (strict) · Vite · Tailwind v4 · shadcn/ui · lucide-react · React Router 7 · TanStack Query · Zustand · Dexie · CodeMirror 6 · markdown-it + DOMPurify · Recharts · @xyflow/react · Sigma.js + graphology · react-grid-layout · cmdk · sonner · vite-plugin-pwa · openapi-typescript.
- **API:** Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 (async) + asyncpg · Alembic · ruamel.yaml · markdown-it-py · nh3 · Pygments · WeasyPrint · watchdog · croniter · argon2-cffi · cryptography · httpx · official `anthropic`, `openai` and `google-genai` SDKs · structlog.
- **Infrastructure:** Docker Compose (`db`, `api`, `worker`, `web`, optional `ollama`) · Caddy · `pgvector/pgvector:pg16`.
- **Local toolchain:** Node 24 + npm (no pnpm), Python 3.12 + pip/venv (no uv), Docker with Compose v2, and psql 16 are installed.
- **Version holds (deliberate):**
  - React Router stays on **7**; npm `latest` is 8.
  - TypeScript stays on **~5.9**: typescript-eslint supports only `<6.1` and openapi-typescript needs `^5`.
  - Vite is 8 (rolldown).
  - shadcn uses the `radix-nova` style. `cn` comes from the official `cn` package, imported in `src/lib/utils.ts`.
  - Python dependencies are pinned with `==` in pyproject. Transitive pins go in `requirements.lock` (`make lock-api`).

## Commands

Run `make help` for the full list. See README.md for setup and troubleshooting.

```bash
make setup          # first run: .env (generated secrets, free ports) + install + migrate
make env            # create .env only (never overwrites)
make dev            # db in Docker + migrate + uvicorn --reload + worker + vite
make worker         # worker only (jobs, scheduler, vault watcher)
make test           # pytest (real PostgreSQL, PROMPTOS_REQUIRE_DB=1) + vitest
make lint           # ruff check/format --check + eslint + prettier --check
make typecheck      # mypy (strict) + tsc -b
make migrate        # alembic upgrade head (starts db if needed)
make migration m="…"  # new Alembic revision (autogenerate)
make gen-api        # regenerate apps/web/src/types/api.gen.ts from OpenAPI
make gen-api-check  # fail on OpenAPI drift
make check          # lint + typecheck + test + gen-api-check
make e2e            # Playwright: screenshots + axe + keyboard flows at 390/768/1280/1600 px → apps/web/test-artifacts
make up / make down # full Docker stack (= docker compose up --build), http://localhost:${WEB_PORT}
make reindex        # rebuild every index from the Markdown files (python -m app.cli reindex)
make backup         # pg_dump + vault → backups/promptos-backup-<UTC>.tar.gz (infrastructure/scripts/backup.sh)
make restore file=… # validate, confirm, restore database and vault (old vault moved aside)
```

Ports (`API_PORT`, `WEB_DEV_PORT`, `POSTGRES_PORT`, `WEB_PORT`) come from `.env`. Never assume 8000, 5173 or 5432.

## Conventions

- **Python:** full type hints (mypy strict on `app/`). Ruff handles lint and format. Async everywhere for I/O. Pydantic schemas in `schemas/`, ORM models in `models/`, never mixed. Raise domain exceptions, which become problem+json in `api/errors.py`.
- **TypeScript:** strict mode, no `any`. Validate API types against the generated `api.gen.ts` (aliases in `types/api.ts`). Use the generated client in `services/api` (`apiClient`, `unwrap`, `expectNoContent`, `ApiError`). Use zod for forms, imported from `@/lib/zod`, which is configured `jitless` because the production CSP forbids eval. Name components and files in PascalCase, hooks `useX`. The exception is shadcn primitives in `components/ui`, which keep the CLI's kebab-case filenames (`button.tsx`) so `npx shadcn add` can update them.
- **API:** snake_case JSON, ids in URLs and paths in query or body, cursor pagination, RFC 9457 errors (`type` = `urn:promptos:problem:<code>`; raise `AppError` subclasses), SSE for streams. Route function names become OpenAPI operationIds, so keep them unique (`get_health`). After any schema change, run `make gen-api`.
- **IDs:** UUIDv7 everywhere, including the frontmatter `id`.
- **Styling:**
  - Tokens live in `styles/tokens.css` only and are mapped once in the `@theme inline` block of `styles/globals.css`.
  - Tailwind's default color, text, shadow, radius and blur scales are reset, so use token utilities only (`bg-surface`, `text-body-sm`, `shadow-floating`, `rounded-lg`…). Hard-coded colors, palette classes and arbitrary colors fail `src/styles/tokens.test.ts`.
  - Import `cn` from `@/lib/utils` only; ESLint enforces it. Add any new text, shadow, blur or ease token to `THEME_SCALES` there.
  - Gradients and glass are reserved for floating surfaces.
  - Icons come from lucide-react; no emoji in the UI.
- **Frontend layout:**
  - `components/layout` holds the shell parts (Sidebar, Rail, BottomNav, TopBar…); `layouts/AppShell` composes them.
  - Navigation destinations are defined once in `app/navigation.ts`.
  - Commands are registered through `features/command-palette`, and search plugs in a `SearchProvider` (`features/search`).
  - UI state goes in small Zustand stores under `stores/`, never in one global store.
  - Auth lives in `features/auth`. `RequireAuth` wraps the shell, and components read the account with `useSession()`. The session is only in the HttpOnly cookie and the CSRF token only in memory; never put either in web storage.
  - Any 401 `session_expired` or `not_authenticated` answer is handled once, by the query client (`handleSignedOutError`).
  - Build paths to notes and prompts with `lib/routes.ts` (`notePath`, `promptPath`, `openLinkPath`). A route's `handle.layout: "workspace"` makes the page full height below the TopBar; `handle.ownTitle` lets the page set `document.title`.
  - The editor lives in `features/editor` (one open note = `useNoteSession`, saving = `useAutosave`); the explorer, inspector and workspace layout in `features/vault`; prompts in `features/prompts`. Rendered Markdown always goes through `MarkdownView` (sanitized by `lib/markdown/sanitize.ts`); never set `innerHTML` from note content outside `lib/markdown`.
- **E2E:**
  - Specs are in `apps/web/tests/e2e`.
  - Screenshots and the axe report go to `apps/web/test-artifacts`, which is git-ignored apart from its README.
- **Migrations:** one Alembic revision per change. Never edit applied migrations.
- **Markdown syntax changes:** add fixtures in `packages/markdown-spec/fixtures` and make both the Python and TypeScript tests pass.

## Testing expectations

- Every service gets unit tests. Every endpoint gets integration tests (httpx `AsyncClient` against a real PostgreSQL in Docker). Every vault operation is verified **on disk**.
- Security-relevant code needs negative tests: path traversal, authorization (viewer, other vault), CSRF, upload validation, SSRF, XSS sanitizer corpus.
- Frontend: Vitest + Testing Library, with fetch mocked through `mockFetch` and auth seeded through `renderRoute(path, { auth })` (both in `src/test/utils.tsx`). Use fake-indexeddb for sync code.
  - Vault features test against the in-memory vault model (`src/test/vault-model.ts`: revisions, 409 conflicts, merge patches), served by MSW through `installFakeVaultServer()` and `createFakeVault()` (`src/test/fake-vault.ts`; one server per file, unhandled requests fail). Playwright serves the same model to every tab (`tests/e2e/support/vault-backend.ts`, fixture `vault`). Add endpoints to the model, not to individual tests.
  - In jsdom the resizable panel separators catch pointer events (every box is empty), so click-driven tests use the phone layout (`mockMatchMedia({})`) or `fireEvent`. Playwright (`make e2e`) for end-to-end, responsive (390, 768, 1280, 1600 px), theme, accessibility (axe, no serious violations) and offline scenarios.
- A feature isn't done until it works against the real backend, shows loading, empty and error states, and works at mobile and desktop widths in both themes.

## Definition of done (per phase)

The phase's acceptance criteria in the roadmap are met, the quality gates pass (lint, typecheck, tests, migrations, no OpenAPI drift), the docs and this Status section are updated, and no secrets are committed.
