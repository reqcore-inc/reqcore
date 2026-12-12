#!/bin/sh
# Print a stable, diffable census of everything the backup/restore drill
# expects to survive a destroy/restore cycle.
#
# Deliberately a plain `key=value` list in fixed order so the drill can compare
# before and after with `diff` and get a report that names exactly which entity
# was lost, rather than "counts differ somewhere".
#
# Counts, not contents: contents are checked separately by hashing the restored
# documents. What this catches is a table that silently came back empty — which
# is the normal shape of a bad pg_dump restore, since the schema restores fine
# and only the data is missing.

set -eu

COMPOSE="${COMPOSE:-docker-compose.production.yml}"
. "$(dirname "$0")/drill-env.sh"

q() {
    docker compose -f "$COMPOSE" exec -T db \
        psql -U "$DB_USER" -d "$DB_NAME" -tAc "$1" 2>/dev/null | tr -d '[:space:]'
}

printf 'candidates=%s\n'   "$(q 'SELECT count(*) FROM candidate')"
printf 'applications=%s\n' "$(q 'SELECT count(*) FROM application')"
printf 'jobs=%s\n'         "$(q 'SELECT count(*) FROM job')"
printf 'organizations=%s\n' "$(q 'SELECT count(*) FROM organization')"
printf 'users=%s\n'        "$(q 'SELECT count(*) FROM "user"')"
printf 'documents=%s\n'    "$(q 'SELECT count(*) FROM document')"
printf 'migrations=%s\n'   "$(q 'SELECT count(*) FROM drizzle.__drizzle_migrations')"

# Object storage is the part a database-only backup loses, so it is counted
# alongside the tables rather than treated as an extra.
printf 'objects=%s\n' "$(
    docker compose -f "$COMPOSE" exec -T minio sh -c \
        "mc alias set st http://127.0.0.1:9000 \"\$MINIO_ROOT_USER\" \"\$MINIO_ROOT_PASSWORD\" >/dev/null 2>&1 \
         && mc ls --recursive st/$S3_BUCKET 2>/dev/null | wc -l" | tr -d '[:space:]'
)"
