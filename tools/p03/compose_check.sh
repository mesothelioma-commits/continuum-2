#!/usr/bin/env bash
# Isolated local Compose smoke test. Optional host port defaults to 15280.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node tools/p03/compose-check.mjs "$@"
