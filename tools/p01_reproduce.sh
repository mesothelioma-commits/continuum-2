#!/usr/bin/env bash
# P01: rebuild every P01 register and capture from the read-only reference and check that nothing changes.
# Offline and made-up data only (the real-save profile is run separately through tools/real_copy_run.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
PY=python; command -v python >/dev/null && python -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null || PY=python3
$PY -I tools/reference_guard.py ../continuum-next-reference
$PY -I tools/p01/triage_sources.py
node --no-warnings tools/p01/extract_journeys.mjs
$PY -I tools/p01/map_operations.py
$PY -I tools/p01/map_history.py
$PY -I tools/p01/triage_delta.py 0c19450
rm -rf scratch/p01/paired; mkdir -p scratch/p01
bash tools/p01/run_capture.sh scratch/p01/paired >/dev/null
diff -r evidence/P01/paired scratch/p01/paired && echo "paired capture: identical to evidence/P01/paired"
git diff --exit-code --stat -- registers && echo "registers: unchanged by the rebuild"
$PY -I tools/verify-kit.py
$PY -I tools/p01/gate_check.py || echo "(the gate passes once the owner has decided the tickets awaiting them)"
