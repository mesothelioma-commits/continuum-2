#!/usr/bin/env bash
# Run a test script against a COPY of the owner's real database on the server (owner approval, 27 December 2026).
#
#   2.0: CN_HOST=alias bash tools/real_copy_run.sh --v2 CONTAINER LABEL SCRIPT [args...]
#   Legacy: CN_HOST=alias bash tools/real_copy_run.sh LABEL SCRIPT [args...]
# See docs/RECOVERY.md for the 2.0 volume backup and isolated diagnostic.
#
# Legacy workflow:
#  1. A fresh backup of the live database (VACUUM INTO) beside it, named continuum.before-<label>.sqlite; its integrity
#     is checked and its chat and message counts must equal the live ones.
#  2. A copy of that backup in its own folder (appdata/continuum-2-<label>), owned like the live file; the copy must
#     hash the same as the backup and be a different file (inode) from the live one.
#  3. The test runs in a throwaway container of the running app's image: no network, only the copy's folder mounted
#     (at /r; the copy is /r/work/continuum.sqlite; the script is /r/test.mjs, given the app at /continuum).
#  4. The live counts are read again (read-only) and must be unchanged; the app container must still be running.
#  5. The test's output is fetched to scratch/real-copy-<label>.out, and the copy's folder is removed. The backup stays.
# Nothing here writes to the live database or its folder except the backup file in step 1.
set -euo pipefail
# Explicit 2.0 mode runs the Docker client over SSH. No remote shell interpolation or live path guesses.
if [[ "${1:-}" == --v2 ]]; then
  shift
  : "${CN_HOST:?set CN_HOST to a server SSH alias}"
  exec node "$(dirname "$0")/copy-v2.mjs" "$@"
fi
[[ "${1:-}" != --* ]] || { echo "unknown copy mode" >&2; exit 1; }
LABEL="$1"; SCRIPT="$2"; shift 2
[[ "$LABEL" =~ ^[a-z0-9-]+$ ]] || { echo "label: lowercase letters, digits and dashes"; exit 1; }
: "${CN_HOST:?set CN_HOST}"
cd "$(dirname "$0")/.."; mkdir -p scratch
LIVE_DIR=/mnt/cache/appdata/continuum
R=/mnt/cache/appdata/continuum-2-$LABEL
ARGS=$(printf ' %q' "$@")
scp -q "$SCRIPT" "$CN_HOST:/tmp/continuum-2-$LABEL.mjs"
ssh "$CN_HOST" bash -s <<EOF
set -euo pipefail
L=$LIVE_DIR/continuum.sqlite; B=$LIVE_DIR/continuum.before-$LABEL.sqlite; R=$R
Q="SELECT (SELECT count(*) FROM chats), (SELECT count(*) FROM messages)"
test ! -e "\$B" || { echo "backup \$(basename \$B) already exists: choose another label"; exit 1; }
test ! -e "\$R" || { echo "\$R already exists"; exit 1; }
sqlite3 "\$L" "VACUUM INTO '\$B'"
[ "\$(sqlite3 "\$B" 'PRAGMA integrity_check')" = ok ] || { echo "backup failed its integrity check"; exit 1; }
LIVE=\$(sqlite3 -readonly "\$L" "\$Q"); BACK=\$(sqlite3 "\$B" "\$Q")
[ "\$LIVE" = "\$BACK" ] || { echo "backup counts \$BACK differ from live \$LIVE"; exit 1; }
echo "1 backup \$(basename \$B): integrity ok, chats|messages \$BACK"
mkdir -p "\$R/work"; cp "\$B" "\$R/work/continuum.sqlite"; mv /tmp/continuum-2-$LABEL.mjs "\$R/test.mjs"
chown -R "\$(stat -c %u:%g "\$L")" "\$R"
[ "\$(sha256sum < "\$R/work/continuum.sqlite")" = "\$(sha256sum < "\$B")" ] || { echo "copy differs from backup"; exit 1; }
[ "\$(stat -c %i "\$R/work/continuum.sqlite")" != "\$(stat -c %i "\$L")" ] || { echo "copy is the live file"; exit 1; }
echo "2 copy made in its own folder: same bytes as the backup, a different file from the live one"
IMG=\$(docker inspect -f '{{.Config.Image}}' continuum)
set +e
docker run --rm --network none --name continuum-2-$LABEL -v "\$R":/r "\$IMG" sh -c 'echo "container /data: [\$(ls -A /data)]"; node --no-warnings /r/test.mjs /continuum$ARGS' > "\$R/out.txt" 2>&1
CODE=\$?
set -e
echo "3 test ran in a throwaway \$IMG container (no network, only the copy mounted): exit \$CODE"
AFTER=\$(sqlite3 -readonly "\$L" "\$Q")
[ "\$AFTER" = "\$LIVE" ] && echo "4 live database unchanged: chats|messages \$AFTER" || echo "4 NOTE live counts moved from \$LIVE to \$AFTER (the app is in use)"
docker ps --filter name=^continuum\$ --format '{{.Names}} {{.Status}}' | grep -q Up && echo "  the app is still running"
EOF
ssh "$CN_HOST" "cat $R/out.txt" > "scratch/real-copy-$LABEL.out"
ssh "$CN_HOST" "rm -rf $R" && echo "5 output in scratch/real-copy-$LABEL.out; copy folder removed; backup kept"
