# PromptOS

A self-hosted personal knowledge and AI workspace. It brings together an Obsidian-compatible Markdown vault, a prompt library, an AI assistant, an automation studio, analytics and PDF export, and it installs as a PWA on desktop and Android.

> **Status: Phase 4 (Editor and prompt management).** The backend stores notes as plain Markdown files in the vault, with an index, revisions, trash, attachments, link updates and full-text search, all behind a REST API with accounts, sessions and access tokens. A background worker runs jobs, follows edits made outside PromptOS (for example in Obsidian) and takes backups. The web app now has the vault workspace (explorer, Markdown editor with autosave, live preview and conflict handling, properties inspector, attachments) and the prompt library (variables, live preview, copy, history). Links and tags autocomplete, templates and advanced search arrive in Phase 5; see [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).

| Document | Contents |
|---|---|
| [docs/PROJECT_SPECIFICATION.md](docs/PROJECT_SPECIFICATION.md) | Scope, requirements and the vault file format |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Services, layering, write path, sync, AI, security |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | PostgreSQL schema |
| [docs/API_DESIGN.md](docs/API_DESIGN.md) | REST and SSE API conventions |
| [CLAUDE.md](CLAUDE.md) | Rules and conventions for contributors (human or AI) |

## Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js + npm | Node 24, npm 11 | `node -v && npm -v` |
| Python | 3.12, with `venv` | `python3.12 --version` |
| Docker + Compose | Compose v2 specification | `docker compose version` |
| GNU make, bash | any recent | `make -v` |

The project uses **npm** (no pnpm or yarn) and **pip + venv** (no uv). Your user must be able to run `docker` without `sudo`.

## Quick start

```bash
make setup    # create .env (with generated secrets), install dependencies, migrate the database
make dev      # PostgreSQL in Docker + FastAPI (auto-reload) + Vite
```

Open <http://localhost:5173>. The first visit shows the **setup** screen, which creates the owner account and the vault (with optional starter folders and templates). After that, PromptOS asks you to sign in. There is no public registration.

**Vault** shows the real counts, storage and index state of the vault. **System status** shows the state of the API, the database, its extensions and migrations, the vault directory, the configuration and the worker.

`make help` lists every command.

## Environment

All configuration lives in the repository-root `.env`. The API (pydantic-settings), Vite and Docker Compose all read it. Create it with:

```bash
make env      # python3 infrastructure/scripts/generate_env.py
```

The script copies [.env.example](.env.example) and fills in fresh random secrets: `POSTGRES_PASSWORD`, `PROMPTOS_SECRET_KEY`, and `PROMPTOS_ENCRYPTION_KEY` (32 bytes, base64). It sets `PROMPTOS_UID`/`PROMPTOS_GID` to your user. If a default port is already taken on your machine, it picks the next free one. It writes the file with mode `0600`, never prints a secret, and refuses to overwrite an existing `.env` unless you pass `--force`.

| Variable | Default | Purpose |
|---|---|---|
| `ENVIRONMENT` | `development` | `development`, `test` or `production`. Production turns off `/api/v1/docs` and switches logs to JSON. |
| `LOG_LEVEL` / `LOG_FORMAT` | `INFO` / *(auto)* | Log verbosity; `console` or `json` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `promptos` / *generated* / `promptos` | Database container credentials |
| `POSTGRES_PORT` | `5432` | Host port of the development database (bound to 127.0.0.1 only) |
| `DATABASE_URL` | built from the values above | `postgresql+asyncpg://…` URL used by the API, the worker, Alembic and the tests on the host |
| `VAULT_PATH` | `./vault-data` | Vault folder. A relative path is resolved from the repository root. |
| `PROMPTOS_SECRET_KEY` | *generated* | Session and CSRF signing (at least 32 characters) |
| `PROMPTOS_ENCRYPTION_KEY` | *generated* | AES-256-GCM key for secrets stored in the database |
| `PUBLIC_BASE_URL` | `http://localhost:5173` | URL that users open in development |
| `CORS_ORIGINS` | *(empty)* | Comma-separated extra origins. Leave it empty: the app is served same-origin. |
| `API_PORT` / `WEB_DEV_PORT` | `8000` / `5173` | Host ports of uvicorn and Vite in `make dev` |
| `WEB_PORT` / `SITE_ADDRESS` / `DOCKER_PUBLIC_BASE_URL` | `8080` / `:80` / `http://localhost:8080` | Docker stack: published port, Caddy site address, public URL |

Optional settings, commented out in `.env.example` with their defaults:

| Variable | Default | Purpose |
|---|---|---|
| `MAX_UPLOAD_MB` | `25` | Largest attachment accepted |
| `TRASH_RETENTION_DAYS` | `30` | Days before trashed items are purged |
| `WRITE_IDS_TO_FRONTMATTER` | `true` | Store each note's id in its frontmatter (`id:`), so it survives renames made outside PromptOS |
| `WATCHER_ENABLED` / `WATCHER_DEBOUNCE_MS` / `RESCAN_INTERVAL_S` | `true` / `500` / `300` | How the worker follows edits made outside PromptOS (`0` turns the rescan off) |
| `SESSION_IDLE_DAYS` / `SESSION_ABSOLUTE_DAYS` | `14` / `90` | Session expiry after inactivity, and in any case |
| `SESSION_COOKIE_SECURE` | *(auto)* | Secure session cookie (named `__Host-promptos_session`). On by default in production and when the public URL is HTTPS. Browsers accept Secure cookies over plain HTTP only on `localhost`; to sign in over plain HTTP on another address, serve HTTPS (recommended) or set it to `false`. |
| `LOGIN_RATE_PER_MINUTE` / `LOGIN_RATE_PER_HOUR_PER_ACCOUNT` | `5` / `20` | Sign-in attempts allowed per address and per account |
| `BACKUP_DIR` / `BACKUP_KEEP` / `BACKUP_INTERVAL_HOURS` | `./backups` / `7` / `24` | Where backups go, how many are kept, and how often the worker takes one |

Keep one `KEY=value` per line, without quotes or trailing comments. **Never commit `.env`**: it is git-ignored, and so are `.env.*` files apart from `.env.example`.

## Local development

```bash
make dev
```

`make dev` starts these processes; Ctrl-C stops the API, the worker and Vite:

| Process | URL |
|---|---|
| PostgreSQL 16 + pgvector (Docker, container `promptos-db-1`) | `127.0.0.1:${POSTGRES_PORT}` |
| FastAPI with `--reload` | <http://127.0.0.1:8000/api/v1/health> · docs at `/api/v1/docs` |
| Worker: jobs, scheduler, vault watcher | — |
| Vite dev server (proxies `/api` to FastAPI) | <http://localhost:5173> |

Ports come from `.env`. Before the servers start, `make dev` brings the database up and applies migrations. PostgreSQL keeps running afterwards; stop it with `make db-down`.

To run the pieces separately:

```bash
make db-up        # PostgreSQL only
make dev-api      # FastAPI only (expects PostgreSQL running)
make dev-web      # Vite only
make worker       # worker only
```

The worker does not reload on code changes; restart `make dev` (or `make worker`) after changing backend code.

## Vault, backups and reindex

The vault is the folder `VAULT_PATH` (`./vault-data` by default). Its Markdown files are the source of truth. You can edit them with any editor or with Obsidian while PromptOS runs: the worker indexes changes within about two seconds, and a periodic rescan catches anything the file watcher misses.

```bash
make reindex                 # rebuild the whole index from the files (also: POST /api/v1/admin/reindex)
make backup                  # database dump + vault files → backups/promptos-backup-<UTC time>.tar.gz
make restore file=backups/promptos-backup-<UTC time>.tar.gz   # asks for confirmation
```

The worker also takes a backup every `BACKUP_INTERVAL_HOURS` (24 by default) and keeps the newest `BACKUP_KEEP` (7). Archives are readable only by their owner (mode 600) and contain no secrets; `.env` is not part of a backup, so keep a copy of it somewhere safe. A restore checks the archive first. It then replaces the database and moves the current vault contents aside to `vault-data.before-restore-<time>` instead of deleting them. Both scripts use the `db` service of Docker Compose; set `PROMPTOS_DB_MODE=local` to use local PostgreSQL tools and the libpq variables instead.

## Docker (full stack)

```bash
make up                         # = docker compose up --build -d --wait db api worker web
# or, in the foreground:
docker compose up --build
```

Open <http://localhost:8080>. The stack contains:

| Service | Role |
|---|---|
| `db` | `pgvector/pgvector:pg16`. Data is in the `pgdata` volume; no host port is published. |
| `migrate` | One-shot `alembic upgrade head`; `api` and `worker` start only after it succeeds |
| `api` | FastAPI, uvicorn, runs as `PROMPTOS_UID:PROMPTOS_GID`. `./vault-data` is mounted at `/vault`. |
| `worker` | Same image, `python -m app.worker`: jobs, scheduler, vault watcher and periodic rescan. Stops cleanly on SIGTERM. |
| `web` | Caddy 2: serves the built SPA with security headers and reverse-proxies `/api/*` to `api` (no buffering, ready for SSE) |

Inside Docker, `ENVIRONMENT=production`. Logs are JSON, and the interactive API docs and `openapi.json` are not served. Other commands: `make ps`, `make logs`, `make down` (keeps volumes and data).

**HTTPS.** Set `SITE_ADDRESS` to a domain name, publish ports 80 and 443, and Caddy obtains a certificate automatically. Android needs HTTPS to install the PWA. Over plain HTTP, the readiness page shows a configuration *warning*.

## Tests

```bash
make test         # everything
make test-api     # pytest: unit + integration against real PostgreSQL
make test-web     # Vitest + Testing Library
make e2e          # Playwright: every route and the editing workflows at 390, 768, 1280 and 1600 px, light and dark
```

Backend integration tests run against a real PostgreSQL database, never SQLite. The suite creates `<POSTGRES_DB>_test` on the development server and migrates it to head. Set `TEST_DATABASE_URL` to use a different database. `make test-api` sets `PROMPTOS_REQUIRE_DB=1`, so if the database is unreachable the run fails instead of silently skipping the integration tests.

`make e2e` builds the web app, serves it with `vite preview` on port 4173 and runs Playwright with the system Google Chrome; no browser download is needed. Set `PLAYWRIGHT_CHANNEL` to use another browser channel. It does not need the API or the database: the account answers are real responses captured from a fresh setup (`tests/e2e/support/fresh-install.json`), and the vault API is an in-memory model shared by every tab of a test (`tests/e2e/support/vault-backend.ts`), so editing, autosave, reload and two-tab conflicts run in a real browser.
- It saves screenshots to `apps/web/test-artifacts/screenshots/<theme>/<width>/`.
- It saves the axe accessibility report to `apps/web/test-artifacts/accessibility/summary.md`.
- [apps/web/test-artifacts/README.md](apps/web/test-artifacts/README.md) explains what each spec checks.

## Quality gates

```bash
make lint         # ruff check + ruff format --check · eslint + prettier --check
make typecheck    # mypy (strict) · tsc -b
make format       # auto-fix and format both apps
make check        # lint + typecheck + test + gen-api-check
```

## API types (OpenAPI → TypeScript)

The frontend never hand-writes API types. They are generated from the FastAPI schema:

```bash
make gen-api        # writes apps/web/src/types/api.gen.ts
make gen-api-check  # exits non-zero if api.gen.ts is out of date (OpenAPI drift)
```

The generator builds the FastAPI app in-process from dummy settings (no database or `.env` needed), runs `openapi-typescript`, and compares or writes the result. Run `make gen-api` after every API change, and commit the regenerated file along with the change.

## Database migrations

```bash
make migrate                         # alembic upgrade head (starts PostgreSQL if needed)
make migration m="add notes table"   # new revision (autogenerate), in apps/api/alembic/versions
```

The baseline revision installs the `citext`, `pg_trgm`, `unaccent` and `vector` extensions plus the `promptos` text-search configuration. In Docker the same SQL also runs on first database initialisation (`infrastructure/postgres/init`). Write one revision per change and never edit a migration that has already been applied.

## Repository layout

```text
apps/api/          FastAPI app + worker (Python 3.12, SQLAlchemy 2 async, Alembic)
apps/web/          React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui
packages/          markdown-spec fixtures shared by the Python and TypeScript test suites
infrastructure/    Caddyfile, PostgreSQL init SQL, scripts (generate_env.py, backup.sh, restore.sh)
vault-data/        the Markdown vault (contents git-ignored)
docs/              specification, architecture, schema, API design, roadmap
```

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Missing .env` | Run `make env`. |
| `API dependencies missing` / `Web dependencies missing` | Run `make install` (or `make install-api` / `make install-web`). |
| `bind: address already in use` when starting the database | Something else holds `POSTGRES_PORT`, often a host PostgreSQL on 5432. Set another port in `.env` (for example `POSTGRES_PORT=5433`, and the same port in `DATABASE_URL`), or regenerate with `python3 infrastructure/scripts/generate_env.py --force`, which picks free ports. Regenerating replaces your secrets, and a database volume that already exists keeps its old password. |
| uvicorn fails with `address already in use` | Another process uses `API_PORT` (8000 is a popular default). Change `API_PORT` in `.env`; Vite's proxy follows it automatically. |
| Vite: `Port 5173 is already in use` | Vite runs with `strictPort`. Free the port or change `WEB_DEV_PORT` (and `PUBLIC_BASE_URL`). |
| `docker: permission denied … docker.sock` | Add your user to the `docker` group (`sudo usermod -aG docker $USER`), then log out and back in. |
| Readiness shows **Migrations: fail** | The schema is behind the code. Run `make migrate`. |
| Readiness shows **Database: fail** | PostgreSQL is not running or `DATABASE_URL` is wrong. Run `make db-up` and check the port in `.env`. |
| Readiness shows **Vault directory: fail** | `VAULT_PATH` is missing or not writable by your user (or by `PROMPTOS_UID` in Docker). |
| Readiness shows **Background worker: fail** | No worker has reported in the last 60 s. Start it with `make worker` (or `make dev`). The check is not required, so the API stays ready, but external edits, scheduled jobs and backups wait for the worker. |
| The setup screen appears again | The database was reset or points elsewhere. Setup runs only when no account exists; the files in the vault are kept and indexed as they are. |
| Sign-in answers **Too many attempts** | Login is limited to 5 attempts per minute per address and 20 per hour per account. Wait, then try again. |
| Edits made in another editor don't show up | Check that the worker runs. On Docker Desktop (macOS, Windows) the file watcher may not see bind-mount events; the periodic rescan (`RESCAN_INTERVAL_S`, 300 s by default) picks them up. Run `make reindex` to force it. |
| `make e2e`: `Chromium distribution 'chrome' is not found` | Install Google Chrome, set `PLAYWRIGHT_CHANNEL` to an installed channel, or run `npx playwright install chromium` in `apps/web`. |
| `password authentication failed` after regenerating `.env` | The `pgdata` volume was initialised with the previous password. Put the old password back, or reset the database with `docker compose down -v`, which **deletes all database data**. |
| Database recreated when switching between `make dev` and `make up` | Expected. The development override publishes the database port and the full stack does not. Data is kept in the `pgdata` volume. |
