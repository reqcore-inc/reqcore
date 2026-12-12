#!/bin/sh
# Attach candidate documents — rows in `document` plus the matching objects in
# the bucket — to the data `db:seed` just created.
#
# The demo seed deliberately stops at the database: it is the dataset behind the
# hosted demo, and it has no business writing files into a customer's object
# storage on every `npm run db:seed`. But a restore drill run against that seed
# alone proves only that Postgres round-trips. Documents are the part that lives
# outside Postgres, so they are the part a database-only backup loses silently —
# which is exactly the failure this drill exists to catch. So the drill supplies
# them itself.
#
# Written straight to storage rather than through POST /api/candidates/:id/documents
# because that endpoint needs an authenticated session with a verified email, and
# a login dance in CI would only add ways for the drill to fail for reasons that
# have nothing to do with backups. What matters here is that the rows and the
# objects look like the real thing: the storage key shape below is the one the
# upload endpoint generates (`{orgId}/{candidateId}/{documentId}.{ext}`), so the
# archive contains the same layout a real instance would hand to `reqcorectl`.

set -eu

COMPOSE="${COMPOSE:-docker-compose.production.yml}"
. "$(dirname "$0")/drill-env.sh"

# Enough documents to span several candidates and both storage-key prefixes;
# more would only make the byte-for-byte comparison slower.
COUNT="${DRILL_DOCUMENT_COUNT:-6}"

# `docker compose exec -T` forwards its stdin to the container and drains
# whatever is there, so every call that does not deliberately pipe a file in
# gets /dev/null. Without that, a psql call inside a `while read` loop eats the
# rest of the loop's input and the loop silently runs exactly once.
psql_q() {
    docker compose -f "$COMPOSE" exec -T db \
        psql -U "$DB_USER" -d "$DB_NAME" -tA -F ' ' -c "$1" < /dev/null
}

mc_do() {
    docker compose -f "$COMPOSE" exec -T minio sh -c \
        "mc alias set sd http://127.0.0.1:9000 \"\$MINIO_ROOT_USER\" \"\$MINIO_ROOT_PASSWORD\" >/dev/null && $1"
}

new_uuid() {
    if [ -r /proc/sys/kernel/random/uuid ]; then
        cat /proc/sys/kernel/random/uuid
    else
        uuidgen | tr 'A-Z' 'a-z'
    fi
}

# The app creates the bucket at startup; `mb -p` keeps this runnable against a
# stack where it has not happened yet instead of failing on the first upload.
mc_do "mc mb -p sd/$S3_BUCKET >/dev/null 2>&1 || true" < /dev/null

workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT

# Into a file rather than a pipe, so the loop below runs in this shell and its
# counters survive it.
psql_q "SELECT id, organization_id FROM candidate ORDER BY created_at, id LIMIT $COUNT" \
    > "$workdir/candidates.txt"
expected=$(grep -c . "$workdir/candidates.txt" || true)
[ "$expected" -gt 0 ] || { echo "❌ no candidates to attach documents to — did db:seed run?" >&2; exit 1; }

before=$(psql_q "SELECT count(*) FROM document" | tr -d '[:space:]')

i=0
while IFS=' ' read -r candidate_id org_id; do
    [ -n "$candidate_id" ] || continue
    i=$((i + 1))
    doc_id=$(new_uuid)
    # Alternating types so the enum round-trips through pg_dump under both values.
    if [ $((i % 2)) -eq 0 ]; then type=cover_letter; else type=resume; fi
    filename="$type-$i.pdf"
    key="$org_id/$candidate_id/$doc_id.pdf"
    file="$workdir/$doc_id.pdf"

    # A small but real PDF — correct header, objects and trailer, so anything
    # that sniffs magic bytes sees what the upload endpoint would have stored.
    # The comment line makes every document's bytes unique, so the post-restore
    # hash comparison compares six distinct files rather than one file six times.
    cat > "$file" <<PDF
%PDF-1.4
% reqcore drill document $doc_id for candidate $candidate_id
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj
trailer<</Root 1 0 R/Size 4>>
%%EOF
PDF

    size=$(wc -c < "$file" | tr -d ' ')

    mc_do "mc pipe sd/$S3_BUCKET/$key >/dev/null" < "$file"

    psql_q "INSERT INTO document (id, organization_id, candidate_id, type, storage_key, original_filename, mime_type, size_bytes)
            VALUES ('$doc_id', '$org_id', '$candidate_id', '$type', '$key', '$filename', 'application/pdf', $size)" >/dev/null

    echo "  + $key ($size bytes)"
done < "$workdir/candidates.txt"

# Counted back out of the database, not trusted from the loop: this is what
# proves the inserts committed. Asserting the exact number also catches a loop
# that quietly ran fewer times than it had candidates — which is how this
# script first shipped, attaching one document instead of six.
after=$(psql_q "SELECT count(*) FROM document" | tr -d '[:space:]')
created=$((after - before))
[ "$created" -eq "$expected" ] || {
    echo "❌ expected to attach $expected documents, but the table grew by $created" >&2
    exit 1
}
echo "✅ $created documents attached to $expected seeded candidates"
