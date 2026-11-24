#!/usr/bin/env bash
# Builds the mirror into .mirror-check/ (inside this repo, so it resolves this repo's packages; not under node_modules, where node refuses to run .ts files)
# and runs the sync's typecheck and split check on it (specs/app/mirror R4a).
# usage: scripts/mirror/check-mirror.sh <name>
set -uo pipefail

name="${1:?mirror name, e.g. pbrtopia}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
out="$here/.mirror-check/$name"

bash "$here/scripts/mirror/build-mirror.sh" "$name" "$out" --no-lock > /dev/null || { echo "mirror check failed: the build" >&2; exit 1; }
cd "$out" || exit 1
npm run --silent typecheck || { echo "mirror check failed: typecheck of the mirror" >&2; exit 1; }
npm run --silent check:split || { echo "mirror check failed: check:split in the mirror" >&2; exit 1; }
echo "mirror check passed ($name)"
