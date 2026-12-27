#!/usr/bin/env bash
# P01.4: play the synthetic conversations through both reference hosts on a disposable clone (the reference
# stays read-only), and write the paired outputs to evidence/P01/paired (or the folder given).
set -euo pipefail
cd "$(dirname "$0")/../.."
REF=${REF:-../continuum-next-reference}
OUT=${1:-evidence/P01/paired}
python -I tools/reference_guard.py "$REF" >/dev/null
COPY=$(mktemp -d)/ref
trap 'rm -rf "$(dirname "$COPY")"' EXIT
git clone -q -c core.autocrlf=false --no-hardlinks "$REF" "$COPY"
rm -rf "$OUT"
node --no-warnings tools/p01/capture_pairs.mjs "$COPY" fixtures/p01/conversations "$OUT"
