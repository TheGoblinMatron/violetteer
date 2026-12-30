#!/bin/sh
# Invoked by Workers Builds. GitHub Actions only runs the offline dry run.
set -eu
if [ "${WORKERS_CI_BRANCH:-}" != preview ] || [ -z "${WORKERS_CI_COMMIT_SHA:-}" ]; then
  echo 'Only Cloudflare builds of the preview branch can publish.' >&2
  exit 1
fi

# A slower build may finish after GitHub has promoted a newer revision.
ref=refs/heads/preview
tip=$(git ls-remote --exit-code https://github.com/TheGoblinMatron/violetteer.git "$ref")
if [ "$tip" != "$(printf '%s\t%s' "$WORKERS_CI_COMMIT_SHA" "$ref")" ]; then
  echo 'This build is no longer the preview tip. Skipping publication.'
  exit 0
fi

exec ./deploy/cloudflare/node_modules/.bin/wrangler deploy \
  --message "Violetteer preview $WORKERS_CI_COMMIT_SHA"
