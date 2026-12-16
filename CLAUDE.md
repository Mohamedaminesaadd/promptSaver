# CLAUDE.md — PromptOS

PromptOS is a self-hosted, Apple-inspired personal knowledge and AI workspace. It combines an Obsidian-style Markdown vault, a prompt library, an AI assistant, an automation studio, analytics and PDF export, and installs as a PWA on desktop and Android.

## Status

- **Phase 0 (analysis and documentation): done, 2026-12-16.** No application code exists yet.
- **Next: Phase 1, Foundation** (Prompt 1). See [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).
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

## Planned stack

- **Web:** React 19 · TypeScript (strict) · Vite · Tailwind v4 · shadcn/ui · lucide-react · React Router 7 · TanStack Query · Zustand · Dexie · CodeMirror 6 · markdown-it + DOMPurify · Recharts · @xyflow/react · Sigma.js + graphology · react-grid-layout · cmdk · sonner · vite-plugin-pwa · openapi-typescript.
- **API:** Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 (async) + asyncpg · Alembic · ruamel.yaml · markdown-it-py · nh3 · Pygments · WeasyPrint · watchdog · croniter · argon2-cffi · cryptography · httpx · official `anthropic`, `openai` and `google-genai` SDKs · structlog.
- **Infrastructure:** Docker Compose (`db`, `api`, `worker`, `web`, optional `ollama`) · Caddy · `pgvector/pgvector:pg16`.
- **Local toolchain:** Node 24 + npm (no pnpm), Python 3.12 + pip/venv (no uv), Docker with Compose v2, and psql 16 are installed.

## Commands

Defined in Phase 1. Planned:

```bash
make dev          # db in Docker + uvicorn --reload + vite
make test         # pytest + vitest
make lint         # ruff + eslint (+ prettier --check)
make typecheck    # mypy + tsc
make migrate      # alembic upgrade head
make gen-api      # regenerate apps/web/src/types/api.gen.ts from OpenAPI
make e2e          # playwright
docker compose up --build   # full stack
```

## Conventions

- **Python:** full type hints (mypy strict on `app/`). Ruff handles lint and format. Async everywhere for I/O. Pydantic schemas in `schemas/`, ORM models in `models/`, never mixed. Raise domain exceptions, which become problem+json in `api/errors.py`.
- **TypeScript:** strict mode, no `any`. Validate API types against the generated `api.gen.ts`. Use zod for forms. Name components and files in PascalCase, hooks `useX`.
- **API:** snake_case JSON, ids in URLs and paths in query or body, cursor pagination, RFC 9457 errors, SSE for streams.
- **IDs:** UUIDv7 everywhere, including the frontmatter `id`.
- **Styling:** tokens in `styles/tokens.css` only. No hard-coded colors or ad-hoc shadows in components. Gradients and glass are reserved for floating surfaces.
- **Migrations:** one Alembic revision per change. Never edit applied migrations.
- **Markdown syntax changes:** add fixtures in `packages/markdown-spec/fixtures` and make both the Python and TypeScript tests pass.

## Testing expectations

- Every service gets unit tests. Every endpoint gets integration tests (httpx `AsyncClient` against a real PostgreSQL in Docker). Every vault operation is verified **on disk**.
- Security-relevant code needs negative tests: path traversal, authorization (viewer, other vault), CSRF, upload validation, SSRF, XSS sanitizer corpus.
- Frontend: Vitest + Testing Library + MSW. Use fake-indexeddb for sync code. Playwright for end-to-end, responsive (390, 768, 1280, 1600 px) and offline scenarios.
- A feature isn't done until it works against the real backend, shows loading, empty and error states, and works at mobile and desktop widths in both themes.

## Definition of done (per phase)

The phase's acceptance criteria in the roadmap are met, the quality gates pass (lint, typecheck, tests, migrations, no OpenAPI drift), the docs and this Status section are updated, and no secrets are committed.
