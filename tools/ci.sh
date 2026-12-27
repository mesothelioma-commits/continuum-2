#!/usr/bin/env bash
# Continuum 2.0 CI (P03.5): from a clean checkout of a commit, install, type-check, lint the boundaries, run the
# unit and server tests, build the web app and run the browser tests, which play complete fake turns against the
# real server. Needs Node 24 first on PATH. Usage: tools/ci.sh [commit]   (default HEAD; results in the printed folder)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
REF="${1:-HEAD}"
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 ]] || { echo "ci: Node 24 required, found $(node -v)"; exit 2; }
WORK="$(mktemp -d)/cn2-ci"
git clone --quiet --no-local "$REPO" "$WORK"
cd "$WORK"
git checkout --quiet "$(git -C "$REPO" rev-parse "$REF")"
echo "ci: $(git rev-parse HEAD) on node $(node -v), npm $(npm -v), in $WORK"
step() { echo "== $1"; shift; "$@"; }
step "install (lockfile only)"    npm ci --no-audit --no-fund
step "type check"                 npm run typecheck
step "dependency boundaries"      npm run lint:imports
step "generated module reference" npm run gen:modules
step "unit and server tests"      npm test
step "browser (chromium)"         npx --workspace @cn2/web playwright install chromium
step "browser tests: fake turns"  npm run --workspace @cn2/web test:e2e
step "kit structure"              python -I tools/verify-kit.py
echo "ci: PASS $(git rev-parse HEAD)"
