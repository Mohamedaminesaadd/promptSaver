#!/usr/bin/env bash
# PromptOS backup: database dump + vault files + manifest, in one tar.gz archive.
#
#   infrastructure/scripts/backup.sh            (or: make backup)
#
# Archive layout (the same one the worker's `backup.snapshot` job writes):
#   manifest.json        format, creation time, schema revision, checksums, file counts
#   database.dump        pg_dump custom format (pg_restore reads it)
#   vault/default/...    every file of the default vault (VAULT_PATH), .trash included
#
# The database is dumped from the `db` service of the Docker Compose project by default.
# PROMPTOS_DB_MODE=local uses the local pg_dump with the standard libpq variables
# (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE) instead.
#
# Settings come from the environment, then from .env for anything unset:
#   BACKUP_DIR (default: backups)   BACKUP_KEEP (default: 7)   VAULT_PATH (default: vault-data)
#
# Secrets are never written to the archive or printed: the database password stays inside
# the container (or in PGPASSWORD), and .env is not part of the backup.

set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

load_env() {
  # Export KEY=VALUE lines of a dotenv file, without overriding variables already set.
  local file=$1 line key value
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    case $line in '' | '#'*) continue ;; esac
    key=${line%%=*}
    value=${line#*=}
    [[ $key =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [ -n "${!key+x}" ] && continue
    value=${value%\"}
    value=${value#\"}
    export "$key=$value"
  done <"$file"
}

absolute() {
  case $1 in /*) printf '%s\n' "$1" ;; *) printf '%s/%s\n' "$ROOT" "$1" ;; esac
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

log() { printf '[backup] %s\n' "$*" >&2; }
die() {
  printf '[backup] error: %s\n' "$*" >&2
  exit 1
}

load_env "${PROMPTOS_ENV_FILE:-$ROOT/.env}"
MODE=${PROMPTOS_DB_MODE:-docker}
BACKUP_DIR=$(absolute "${BACKUP_DIR:-backups}")
BACKUP_KEEP=${BACKUP_KEEP:-7}
VAULT_DIR=$(absolute "${VAULT_PATH:-vault-data}")
COMPOSE=${COMPOSE:-docker compose}

[[ $BACKUP_KEEP =~ ^[0-9]+$ ]] && [ "$BACKUP_KEEP" -ge 1 ] || die "BACKUP_KEEP must be a positive integer"
[ -d "$VAULT_DIR" ] || die "the vault directory does not exist (VAULT_PATH)"

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="promptos-backup-$STAMP.tar.gz"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
WORK=$(mktemp -d "$BACKUP_DIR/.backup-$STAMP.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# --- database --------------------------------------------------------------------------
log "dumping the database ($MODE)"
case $MODE in
  docker)
    # Variables are expanded inside the container: no credential on this command line.
    $COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' \
      >"$WORK/database.dump" || die "pg_dump failed (is the db service running? try: make db-up)"
    REVISION=$($COMPOSE exec -T db sh -c \
      'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT version_num FROM alembic_version"' \
      2>/dev/null | tr -d '\r' || true)
    ;;
  local)
    pg_dump -Fc --no-owner >"$WORK/database.dump" || die "pg_dump failed"
    REVISION=$(psql -Atc "SELECT version_num FROM alembic_version" 2>/dev/null || true)
    ;;
  *) die "PROMPTOS_DB_MODE must be docker or local" ;;
esac
[ -s "$WORK/database.dump" ] || die "the database dump is empty"
DUMP_SHA=$(sha256 "$WORK/database.dump")

# --- vault -----------------------------------------------------------------------------
log "copying the vault"
mkdir -p "$WORK/vault"
# Regular files and folders only: symbolic links and temporary write files are skipped.
(cd "$VAULT_DIR" && find . \( -type f -o -type d \) ! -name '*.promptos-tmp' -print0) |
  (cd "$VAULT_DIR" && tar --null --no-recursion -T - -cf -) |
  (mkdir -p "$WORK/vault/default" && cd "$WORK/vault/default" && tar -xf -)
FILES=$(find "$WORK/vault/default" -type f | wc -l | tr -d ' ')
BYTES=$(du -sk "$WORK/vault/default" | cut -f1)

APP_VERSION=$(sed -n 's/^__version__ = "\(.*\)"/\1/p' "$ROOT/apps/api/app/__init__.py")
cat >"$WORK/manifest.json" <<EOF
{
  "format": 1,
  "created_at": "$STAMP",
  "created_by": "infrastructure/scripts/backup.sh",
  "app_version": "${APP_VERSION:-unknown}",
  "alembic_revisions": [${REVISION:+\"$REVISION\"}],
  "database": {"file": "database.dump", "format": "pg_dump custom", "sha256": "$DUMP_SHA"},
  "vaults": [{"root_key": "default", "files": $FILES, "kilobytes": $BYTES}],
  "secrets": "not included: keep a copy of .env (PROMPTOS_ENCRYPTION_KEY) separately"
}
EOF

# --- archive ---------------------------------------------------------------------------
tar -C "$WORK" -czf "$WORK/$NAME" manifest.json database.dump vault
chmod 600 "$WORK/$NAME"
mv "$WORK/$NAME" "$BACKUP_DIR/$NAME"

# --- rotation --------------------------------------------------------------------------
# Archive names sort by time; keep the newest BACKUP_KEEP.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'promptos-backup-*.tar.gz' | sort -r |
  tail -n +"$((BACKUP_KEEP + 1))" | while IFS= read -r old; do
  rm -f -- "$old"
  log "removed old backup $(basename "$old")"
done

log "created $NAME ($FILES vault files)"
printf '%s\n' "$BACKUP_DIR/$NAME"
