# PromptOS developer commands. Run `make help` for the list.
#
# Prerequisites: Node 24 + npm, Python 3.12, Docker with Compose v2, GNU make.
# First run:     make setup      (creates .env, installs dependencies, migrates the database)
# Daily:         make dev        (PostgreSQL in Docker + uvicorn --reload + Vite)

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help
MAKEFLAGS += --no-print-directory

ROOT    := $(abspath $(dir $(lastword $(MAKEFILE_LIST))))
API_DIR := $(ROOT)/apps/api
WEB_DIR := $(ROOT)/apps/web
VENV    := $(API_DIR)/.venv
BIN     := $(VENV)/bin
PYTHON  ?= python3.12

# Read single non-secret values from .env without importing the whole file into make.
env_get = $(shell [ -f "$(ROOT)/.env" ] && sed -n 's/^$(1)=//p' "$(ROOT)/.env" | tail -n 1)
API_PORT     := $(or $(call env_get,API_PORT),8000)
WEB_DEV_PORT := $(or $(call env_get,WEB_DEV_PORT),5173)
WEB_PORT     := $(or $(call env_get,WEB_PORT),8080)

COMPOSE     := docker compose --project-directory $(ROOT)
COMPOSE_DEV := $(COMPOSE) -f $(ROOT)/docker-compose.yml -f $(ROOT)/docker-compose.dev.yml

.PHONY: help setup env install install-api install-web lock-api \
        db-up db-down migrate migration dev dev-api dev-web worker \
        reindex backup restore \
        test test-api test-web e2e lint lint-api lint-web format \
        typecheck typecheck-api typecheck-web gen-api gen-api-check check build \
        up down logs ps clean env-check deps-check

help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  \033[1m%-15s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# --- Setup -------------------------------------------------------------------------------

setup: ## First-time setup: .env (if missing), dependencies, database migrations
	@[ -f "$(ROOT)/.env" ] || python3 "$(ROOT)/infrastructure/scripts/generate_env.py"
	@$(MAKE) install
	@$(MAKE) migrate

env: ## Generate .env with fresh secrets and free ports (refuses to overwrite)
	python3 "$(ROOT)/infrastructure/scripts/generate_env.py"

install: install-api install-web ## Install API (venv) and web (npm) dependencies

install-api: ## Create apps/api/.venv and install the API with dev tools (pinned)
	@[ -x "$(BIN)/python" ] || $(PYTHON) -m venv "$(VENV)"
	cd "$(API_DIR)" && "$(BIN)/python" -m pip install --disable-pip-version-check -c requirements.lock -e ".[dev]"

install-web: ## Install npm workspace dependencies from package-lock.json
	cd "$(ROOT)" && npm ci

lock-api: ## Re-pin apps/api/requirements.lock from the current venv
	cd "$(API_DIR)" && { \
	  echo "# pip constraints for promptos-api (runtime + dev). Regenerate with: make lock-api"; \
	  "$(BIN)/python" -m pip freeze --exclude-editable --disable-pip-version-check; \
	} > requirements.lock.tmp && mv requirements.lock.tmp requirements.lock

# --- Database ----------------------------------------------------------------------------

db-up: env-check ## Start PostgreSQL in Docker (published on 127.0.0.1:POSTGRES_PORT)
	$(COMPOSE_DEV) up -d --wait db

db-down: ## Stop the development PostgreSQL container (data is kept)
	$(COMPOSE_DEV) stop db

migrate: env-check deps-check db-up ## Apply Alembic migrations (alembic upgrade head)
	cd "$(API_DIR)" && "$(BIN)/alembic" upgrade head

migration: deps-check ## Create a migration: make migration m="add notes table"
	@[ -n "$(m)" ] || { echo 'Usage: make migration m="describe the change"' >&2; exit 2; }
	cd "$(API_DIR)" && "$(BIN)/alembic" revision --autogenerate -m "$(m)"

# --- Development -------------------------------------------------------------------------

dev: env-check deps-check db-up migrate ## Run PostgreSQL + FastAPI (reload) + worker + Vite together
	@echo ""
	@echo "  Web     http://localhost:$(WEB_DEV_PORT)"
	@echo "  API     http://127.0.0.1:$(API_PORT)/api/v1/health  (docs: /api/v1/docs)"
	@echo "  Worker  jobs, scheduler and vault watcher (restart make dev after backend changes)"
	@echo "  Ctrl-C stops everything; PostgreSQL keeps running (make db-down)."
	@echo ""
	@trap 'kill $$(jobs -p) 2>/dev/null || true' EXIT; \
	( cd "$(API_DIR)" && exec "$(BIN)/uvicorn" app.main:create_app --factory --reload \
	    --reload-dir app --host 127.0.0.1 --port $(API_PORT) ) & \
	( cd "$(API_DIR)" && exec "$(BIN)/python" -m app.worker ) & \
	( cd "$(WEB_DIR)" && exec "$(ROOT)/node_modules/.bin/vite" ) & \
	wait -n

dev-api: env-check deps-check ## Run only FastAPI with reload (expects PostgreSQL running)
	cd "$(API_DIR)" && exec "$(BIN)/uvicorn" app.main:create_app --factory --reload \
	  --reload-dir app --host 127.0.0.1 --port $(API_PORT)

dev-web: deps-check ## Run only the Vite dev server (proxies /api to API_PORT)
	cd "$(WEB_DIR)" && exec "$(ROOT)/node_modules/.bin/vite"

worker: env-check deps-check db-up ## Run only the worker (jobs, scheduler, vault watcher)
	cd "$(API_DIR)" && exec "$(BIN)/python" -m app.worker

# --- Maintenance ---------------------------------------------------------------------------

reindex: env-check deps-check db-up ## Rebuild the index of every vault from the Markdown files
	cd "$(API_DIR)" && "$(BIN)/python" -m app.cli reindex

backup: env-check db-up ## Back up the database and the vault into backups/ (tar.gz)
	"$(ROOT)/infrastructure/scripts/backup.sh"

restore: env-check db-up ## Restore a backup: make restore file=backups/promptos-backup-<stamp>.tar.gz
	@[ -n "$(file)" ] || { echo 'Usage: make restore file=backups/promptos-backup-<stamp>.tar.gz' >&2; exit 2; }
	"$(ROOT)/infrastructure/scripts/restore.sh" "$(file)"

# --- Quality gates -----------------------------------------------------------------------

test: test-api test-web ## Run all tests (pytest against real PostgreSQL + Vitest)

test-api: env-check deps-check db-up ## Backend tests; integration tests use a *_test database
	cd "$(API_DIR)" && PROMPTOS_REQUIRE_DB=1 "$(BIN)/pytest"

test-web: deps-check ## Frontend tests (Vitest + Testing Library)
	cd "$(ROOT)" && npm run test

e2e: deps-check ## Playwright: screenshots, axe and keyboard flows at 390/768/1280/1600 px (apps/web/test-artifacts)
	cd "$(ROOT)" && npm run e2e

lint: lint-api lint-web ## Lint and format-check everything (ruff, eslint, prettier)

lint-api: deps-check
	cd "$(API_DIR)" && "$(BIN)/ruff" check . && "$(BIN)/ruff" format --check .

lint-web: deps-check
	cd "$(ROOT)" && npm run lint && npm run format:check

format: deps-check ## Auto-format and auto-fix (ruff, prettier)
	cd "$(API_DIR)" && "$(BIN)/ruff" check --fix . && "$(BIN)/ruff" format .
	cd "$(ROOT)" && npm run format

typecheck: typecheck-api typecheck-web ## Type-check everything (mypy strict, tsc)

typecheck-api: deps-check
	cd "$(API_DIR)" && "$(BIN)/mypy"

typecheck-web: deps-check
	cd "$(ROOT)" && npm run typecheck

gen-api: deps-check ## Regenerate apps/web/src/types/api.gen.ts from the FastAPI OpenAPI schema
	cd "$(ROOT)" && npm run gen:api

gen-api-check: deps-check ## Fail if api.gen.ts is out of date with the backend (OpenAPI drift)
	cd "$(ROOT)" && npm run gen:api:check

check: lint typecheck test gen-api-check ## Every quality gate (run before committing)

build: deps-check ## Production build of the web app (apps/web/dist)
	cd "$(ROOT)" && npm run build

# --- Docker stack ------------------------------------------------------------------------

up: env-check ## Build and start the full stack in Docker (http://localhost:WEB_PORT)
	@# Created by you, not by Docker (which would create it owned by root).
	@mkdir -p "$(ROOT)/backups" "$(ROOT)/vault-data"
	$(COMPOSE) up --build -d --wait db api worker web
	@echo "PromptOS is running on http://localhost:$(WEB_PORT)"

down: ## Stop the Docker stack (volumes and data are kept)
	$(COMPOSE_DEV) down

logs: ## Follow logs of the Docker stack
	$(COMPOSE) logs -f --tail=100

ps: ## Show Docker stack status
	$(COMPOSE) ps -a

clean: ## Remove build outputs and tool caches (keeps .venv, node_modules and data)
	rm -rf "$(WEB_DIR)/dist" "$(WEB_DIR)/coverage" "$(WEB_DIR)/node_modules/.tmp" \
	  "$(WEB_DIR)/test-results" "$(WEB_DIR)/playwright-report" \
	  "$(API_DIR)/.pytest_cache" "$(API_DIR)/.mypy_cache" "$(API_DIR)/.ruff_cache" \
	  "$(API_DIR)/build" "$(API_DIR)"/*.egg-info
	find "$(API_DIR)" -name __pycache__ -type d -not -path "*/.venv/*" -prune -exec rm -rf {} +

# --- Guards ------------------------------------------------------------------------------

env-check:
	@[ -f "$(ROOT)/.env" ] || { echo "Missing .env. Run 'make env' (or 'make setup') first." >&2; exit 1; }

deps-check:
	@[ -x "$(BIN)/uvicorn" ] || { echo "API dependencies missing. Run 'make install-api'." >&2; exit 1; }
	@[ -x "$(ROOT)/node_modules/.bin/vite" ] || { echo "Web dependencies missing. Run 'make install-web'." >&2; exit 1; }
