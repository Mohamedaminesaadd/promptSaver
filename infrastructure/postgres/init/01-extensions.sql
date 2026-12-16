-- Runs once, when the PostgreSQL data volume is first initialised (docker-entrypoint-initdb.d),
-- as POSTGRES_USER in POSTGRES_DB. Idempotent; the Alembic baseline migration applies the
-- same statements, so databases created elsewhere end up identical (DATABASE_SCHEMA.md §3).

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS vector;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'promptos') THEN
        CREATE TEXT SEARCH CONFIGURATION promptos (COPY = simple);
        ALTER TEXT SEARCH CONFIGURATION promptos
            ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;
    END IF;
END
$$;
