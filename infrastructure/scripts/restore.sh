#!/usr/bin/env bash
# PromptOS restore: replace the database and the vault with the contents of a backup.
#
#   infrastructure/scripts/restore.sh backups/promptos-backup-<stamp>.tar.gz [--yes]
#   make restore file=backups/promptos-backup-<stamp>.tar.gz
#
# Steps:
#   1. check the archive: expected members only, no absolute or `..` paths, no links,
#      and the database dump matches the checksum in manifest.json;
#   2. ask for confirmation (skip with --yes);
#   3. stop the api and worker services if they run (Docker Compose mode);
#   4. recreate the database and load the dump with pg_restore;
#   5. move the current vault contents aside (vault-data.before-restore-<stamp>) and put
#      the archived vault in place;
#   6. start the services that were running.
#
# PROMPTOS_DB_MODE=local uses local PostgreSQL tools and the libpq variables (PGHOST,
# PGPORT, PGUSER, PGPASSWORD, PGDATABASE) instead of the `db` Compose service.
# Nothing secret is printed. The restored schema may be older than the code: run
# `make migrate` afterwards (the migrate service does it on `make up`).

set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

load_env() {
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

log() { printf '[restore] %s\n' "$*" >&2; }
die() {
  printf '[restore] error: %s\n' "$*" >&2
  exit 1
}

ARCHIVE=""
ASSUME_YES=0
for arg in "$@"; do
  case $arg in
    --yes | -y) ASSUME_YES=1 ;;
    -*) die "unknown option $arg" ;;
    *) ARCHIVE=$arg ;;
  esac
done
[ -n "$ARCHIVE" ] || die "usage: restore.sh <backup.tar.gz> [--yes]"
[ -f "$ARCHIVE" ] || die "the archive does not exist"
ARCHIVE=$(cd "$(dirname "$ARCHIVE")" && pwd)/$(basename "$ARCHIVE")

load_env "${PROMPTOS_ENV_FILE:-$ROOT/.env}"
MODE=${PROMPTOS_DB_MODE:-docker}
VAULT_DIR=$(absolute "${VAULT_PATH:-vault-data}")
COMPOSE=${COMPOSE:-docker compose}

# --- 1. check the archive ----------------------------------------------------------------
log "checking $(basename "$ARCHIVE")"
LISTING=$(tar -tvzf "$ARCHIVE") || die "the archive cannot be read"
if printf '%s\n' "$LISTING" | grep -Eq '^[lhcbp]'; then
  die "the archive contains links or special files; refusing to restore it"
fi
while IFS= read -r member; do
  case $member in
    /* | ../* | */../* | *.. | '..') die "unsafe member path in the archive" ;;
    manifest.json | database.dump | vault | vault/ | vault/default | vault/default/ | vault/default/*) ;;
    vault/*) log "skipping an extra vault in the archive (only the default vault is restored)" ;;
    *) die "unexpected member in the archive" ;;
  esac
done < <(tar -tzf "$ARCHIVE")

WORK=$(mktemp -d "${TMPDIR:-/tmp}/promptos-restore.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
tar -xzf "$ARCHIVE" -C "$WORK" --no-same-owner --no-same-permissions manifest.json database.dump
EXPECTED=$(sed -n 's/.*"sha256": *"\([0-9a-f]\{64\}\)".*/\1/p' "$WORK/manifest.json" | head -n1)
[ -n "$EXPECTED" ] || die "manifest.json has no database checksum"
[ "$(sha256 "$WORK/database.dump")" = "$EXPECTED" ] || die "database.dump does not match its checksum"
if printf '%s\n' "$LISTING" | grep -q ' vault/'; then
  tar -xzf "$ARCHIVE" -C "$WORK" --no-same-owner vault || die "the vault files cannot be extracted"
fi
mkdir -p "$WORK/vault/default"
FILES=$(find "$WORK/vault/default" -type f | wc -l | tr -d ' ')
DECLARED=$(sed -n 's/.*"root_key": *"default", *"files": *\([0-9]*\).*/\1/p' "$WORK/manifest.json" | head -n1)
if [ -n "$DECLARED" ] && [ "$DECLARED" != "$FILES" ]; then
  die "the archive holds $FILES vault files but its manifest lists $DECLARED"
fi

# --- 2. confirm ----------------------------------------------------------------------------
if [ "$ASSUME_YES" -ne 1 ]; then
  printf 'This replaces the PromptOS database and the vault (%s files in the backup).\n' "$FILES"
  printf 'The current vault is kept as a sibling folder. Type "restore" to continue: '
  read -r answer
  [ "$answer" = "restore" ] || die "cancelled"
fi

# --- 3. stop writers -------------------------------------------------------------------------
RUNNING=""
if [ "$MODE" = docker ]; then
  RUNNING=$($COMPOSE ps --status running --services 2>/dev/null | grep -Ex 'api|worker' | tr '\n' ' ' || true)
  if [ -n "$RUNNING" ]; then
    log "stopping: $RUNNING"
    # shellcheck disable=SC2086
    $COMPOSE stop $RUNNING >/dev/null
  fi
fi

# --- 4. database -------------------------------------------------------------------------------
log "restoring the database"
case $MODE in
  docker)
    # dropdb --force closes leftover connections (a `make dev` API, for example).
    $COMPOSE exec -T db sh -c '
      set -e
      dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB"
      createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
      pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error
    ' <"$WORK/database.dump" || die "the database restore failed"
    ;;
  local)
    TARGET=${PGDATABASE:?PGDATABASE must name the database to restore}
    dropdb --if-exists --force "$TARGET"
    createdb "$TARGET"
    pg_restore -d "$TARGET" --no-owner --exit-on-error "$WORK/database.dump" ||
      die "the database restore failed"
    ;;
  *) die "PROMPTOS_DB_MODE must be docker or local" ;;
esac

# --- 5. vault --------------------------------------------------------------------------------
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$VAULT_DIR"
ASIDE="$VAULT_DIR.before-restore-$STAMP"
mkdir -p "$ASIDE"
# Move the current contents (hidden entries included) aside, keeping the directory itself
# so bind mounts keep pointing at it.
find "$VAULT_DIR" -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec mv -t "$ASIDE" -- {} + 2>/dev/null ||
  find "$VAULT_DIR" -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec sh -c 'mv -- "$@" "$0"' "$ASIDE" {} +
(cd "$WORK/vault/default" && tar -cf - .) | (cd "$VAULT_DIR" && tar -xf - --no-same-owner)
log "previous vault contents kept in $(basename "$ASIDE")"

# --- 6. restart ---------------------------------------------------------------------------------
if [ -n "$RUNNING" ]; then
  log "starting: $RUNNING"
  # shellcheck disable=SC2086
  $COMPOSE start $RUNNING >/dev/null
fi
log "restored $FILES vault files and the database from $(basename "$ARCHIVE")"
log "next: make migrate (if the backup is older than the code); the worker reconciles the vault on start"
