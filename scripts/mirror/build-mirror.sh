#!/usr/bin/env bash
# Builds the filtered mirror of this repo into <out-dir> without pushing (specs/app/mirror R2, R3, R7).
# usage: scripts/mirror/build-mirror.sh <name> <out-dir> [--no-lock]
set -euo pipefail

name="${1:?mirror name, e.g. pbrtopia}"
out="${2:?output directory}"
lock=1
[ "${3:-}" = "--no-lock" ] && lock=0

here="$(cd "$(dirname "$0")/../.." && pwd)"
config="$here/mirror/$name"
[ -d "$config" ] || { echo "no mirror/$name folder" >&2; exit 2; }

rm -rf "$out"
git clone --quiet --no-local --no-tags "$here" "$out"
cd "$out"

source_hash="$(git rev-parse --short HEAD)"
author_name="$(git log -1 --format=%an)"
author_email="$(git log -1 --format=%ae)"
author_date="$(git log -1 --format=%aI)"

git filter-repo --force --quiet --paths-from-file "$config/include.txt"
git filter-repo --force --quiet --invert-paths --paths-from-file "$config/exclude.txt"
git branch -M main

cp -r "$config/overlay/." .
if [ "$lock" = 1 ]; then
  npm install --package-lock-only --ignore-scripts --no-audit --no-fund --silent
fi

git add -A
GIT_AUTHOR_NAME="$author_name" GIT_AUTHOR_EMAIL="$author_email" GIT_AUTHOR_DATE="$author_date" \
GIT_COMMITTER_NAME="$author_name" GIT_COMMITTER_EMAIL="$author_email" GIT_COMMITTER_DATE="$author_date" \
  git commit --quiet -m "Mirror files: package, README and ignore rules (source $source_hash)"
echo "mirror built in $out ($(git rev-list --count HEAD) commits, source $source_hash)"
