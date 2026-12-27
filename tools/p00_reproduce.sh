#!/usr/bin/env bash
# P00.5: reproduce the phase 0 reference run and restore rehearsal from scratch. Offline; made-up data only.
#
#   bash tools/p00_reproduce.sh [REFERENCE] [BACKUP_DIR]
#
# REFERENCE   a clean checkout of continuum-next at the ledger's baseline (default ../continuum-next-reference).
#             It is locked read-only; it is never the live checkout (the guard refuses that).
# BACKUP_DIR  a folder on another volume for the rehearsal's backups (default D:/continuum-2-rehearsal/backups).
# Writes its results to scratch/p00/ (not committed) and compares them with evidence/P00/.
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${1:-../continuum-next-reference}"
BACKUPS="${2:-D:/continuum-2-rehearsal/backups}"
OUT=scratch/p00
PY=""; for c in python3 python py; do if command -v "$c" >/dev/null && "$c" -c "import sys; assert sys.version_info >= (3, 10)" >/dev/null 2>&1; then PY="$c"; break; fi; done
[ -n "$PY" ] || { echo "Python 3.10 or newer is needed"; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT"
BASE=$("$PY" -I -c "import json;print(json.load(open('registers/backlog.json',encoding='utf8'))['baseline'])")

echo "== P00.1 kit structure, reference contents and guard"
"$PY" -I tools/verify-kit.py
"$PY" -I tools/verify-kit.py --legacy "$REF"
"$PY" -I tools/reference_guard.py --lock "$REF"
if "$PY" -I tools/reference_guard.py ../continuum-next >/dev/null 2>&1; then echo "FAIL the guard accepted the live checkout"; exit 1; fi
echo "guard refuses the live checkout"
"$PY" -I -m unittest discover -s tests

echo "== P00.2 environment (local; add --server with CN_HOST and CN_ST_DIR for the server part)"
"$PY" -I tools/env_manifest.py > "$OUT/environment.json"
"$PY" -I -c "import json,sys;d=json.load(open(sys.argv[1]));assert d['local']['reference']['commit']==sys.argv[2],'reference commit';print('manifest ok')" "$OUT/environment.json" "$BASE"

echo "== P00.3 reference tests on a disposable copy; fixtures unedited"
COPY="$OUT/ref-run"
git clone -q -c core.autocrlf=false --no-hardlinks "$REF" "$COPY"
git -C "$COPY" -c advice.detachedHead=false checkout -q "$BASE"
(cd "$REF" && git ls-files -z tests/fixtures examples schema | xargs -0 sha256sum) > "$OUT/fixtures.sha256"
diff "$OUT/fixtures.sha256" evidence/P00/fixtures.before.sha256 >/dev/null && echo "fixtures match the archived checksums"
set +e; (cd "$COPY" && node --test --test-reporter=tap tests/*.test.js) > "$OUT/reference-tests.tap" 2>&1; set -e
tail -8 "$OUT/reference-tests.tap"
grep -q '^# fail 0$' "$OUT/reference-tests.tap" && grep -q '^# skipped 0$' "$OUT/reference-tests.tap"
test -z "$(git -C "$COPY" status --porcelain)" && echo "the disposable copy is unchanged after the run"
(cd "$COPY" && git ls-files -z tests/fixtures examples schema | xargs -0 sha256sum) | diff - evidence/P00/fixtures.before.sha256 && echo "fixtures unedited"

echo "== P00.4 backup and restore rehearsal"
node --no-warnings tools/legacy/rehearse_backup_restore.mjs "$COPY" "$OUT/rehearsal-live" "$BACKUPS" > "$OUT/rehearsal.out"
grep -E '^(ok  |FAIL)' "$OUT/rehearsal.out"
! grep -q '^FAIL' "$OUT/rehearsal.out"
echo "== P00 reproduced: every check passed"
