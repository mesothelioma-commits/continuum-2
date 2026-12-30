#!/usr/bin/env bash
# Repeat on an unchanged local runtime. No live accounts, web server, network or provider needed.
set -euo pipefail
cd "$(dirname "$0")/../.."
build=$(git rev-parse --verify "$1^{commit}")
out=$2
test ! -e "$out"
mkdir "$out"
git diff --quiet "$build" -- apps packages package-lock.json tools/test/recovery.test.ts
{
  echo "candidate $build"
  node --test --test-reporter=spec packages/persistence/test/{store,history}.test.ts \
    apps/server/test/{long-history,story-file,identity,party}.test.ts tools/test/recovery.test.ts
} > "$out/repeat.txt"
node tools/p17/adjacent.ts "$build" > "$out/adjacent.json"
