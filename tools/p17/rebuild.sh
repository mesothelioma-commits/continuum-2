#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
build=$(git rev-parse --verify "$1^{commit}")
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
out=$(mktemp -d)/cn2-candidate
git clone --quiet --no-local . "$out"
cd "$out"
git checkout --quiet "$build"
npm ci --offline --no-audit --no-fund
npm run --workspace @cn2/web build
echo "Rebuilt $build in $out"
