#!/bin/sh
# Sourced by the backup/restore drill. Exports the connection details the drill
# needs, read out of the generated .env rather than hardcoded, so the drill
# breaks if setup.sh stops emitting them instead of silently testing the
# wrong database.
#
# Sourced, not executed — the caller needs these in its own environment.

set -eu

_env_file="${REQCORE_ENV_FILE:-.env}"
_read() { sed -n "s/^[[:space:]]*$1=//p" "$_env_file" | tail -n 1 | sed 's/^"//; s/"$//'; }

DB_USER=$(_read DB_USER);     export DB_USER
DB_NAME=$(_read DB_NAME);     export DB_NAME
S3_BUCKET=$(_read S3_BUCKET); export S3_BUCKET

for _var in DB_USER DB_NAME S3_BUCKET; do
    eval "_val=\$$_var"
    [ -n "$_val" ] || { echo "drill-env: $_var is not set in $_env_file" >&2; exit 1; }
done
