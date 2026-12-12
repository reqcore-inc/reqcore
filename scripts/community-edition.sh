#!/usr/bin/env bash
# Produce the public Community Edition tree from this repository.
#
#   scripts/community-edition.sh <output-dir>
#
# The Community Edition is this repository minus the Enterprise layer (ee/),
# internal business documents, and the workflows that only make sense for the
# private repository (publishing, releases, hosted deploys). It is copied from
# the working tree as committed (git archive), so untracked and ignored files
# never leak. Used by .github/workflows/publish-community.yml to publish and by
# pr-validation.yml to prove the core builds and typechecks on its own.
set -euo pipefail

out="${1:?usage: community-edition.sh <output-dir>}"
root="$(git rev-parse --show-toplevel)"

# Paths that never leave the private repository.
EXCLUDE=(
  ee
  PRICING.md
  GRANTMAKING.md
  TEST-PROMPT-grant-features.md
  .github/workflows/publish-community.yml
  .github/workflows/docker-publish.yml
  .github/workflows/release-please.yml
  .github/workflows/release-verification.yml
  .github/workflows/railway-pr-env-limit.yml
  .github/workflows/deps-autopilot.yml
)

mkdir -p "$out"
git -C "$root" archive --format=tar HEAD | tar -x -C "$out"
for path in "${EXCLUDE[@]}"; do
  rm -rf "${out:?}/$path"
done

# The core must never reach into ee/. Fail here rather than ship a public
# tree that cannot build.
if grep -rIl --include='*.ts' --include='*.vue' --include='*.mjs' --include='*.js' \
  -E "from ['\"][^'\"]*(^|/)ee/|import\(['\"][^'\"]*(^|/)ee/" \
  "$out/app" "$out/server" "$out/shared" 2>/dev/null; then
  echo "error: the files above import from ee/; the Community Edition would not build" >&2
  exit 1
fi

echo "Community Edition tree written to $out"
