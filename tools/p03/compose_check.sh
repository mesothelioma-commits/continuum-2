#!/usr/bin/env bash
# P03.2: run compose.yaml for real. Build, start, wait for the health check, create an account inside the container,
# play one fake turn through the API, check the container's hardening, restart and find the story still there, and
# confirm a clean stop. Leaves nothing behind (stack and volume removed). Usage: tools/p03/compose_check.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=http://127.0.0.1:5280
J='const d=JSON.parse(require("fs").readFileSync(0,"utf8"));'
pass() { echo "ok   $*"; }
fail() { echo "FAIL $*"; docker compose logs --tail 40 server; exit 1; }
wait_healthy() {
  for _ in $(seq 1 60); do
    [[ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q server)" 2>/dev/null)" == healthy ]] && return 0
    sleep 1
  done
  fail "the container did not become healthy"
}
trap 'docker compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT

docker compose down -v --remove-orphans >/dev/null 2>&1 || true
docker compose up --build -d --wait --wait-timeout 90 >/dev/null 2>&1 || true
wait_healthy && pass "built, started and healthy (Docker health check = /health/ready)"
ready=$(curl -sf $BASE/health/ready) || fail "ready"
[[ "$ready" == *'"status":"ok"'* ]] && pass "ready: $ready"
[[ "$(curl -sf $BASE/api/v2/capabilities)" == *'"providers":[{"id":"mock"'* ]] && pass "capabilities: mock provider only, no secrets configured"
[[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/)" == 200 ]] && pass "the web app is served at /"

[[ "$(docker compose exec -T server id -u)" != 0 ]] && pass "runs as a non-root user ($(docker compose exec -T server id -un))"
docker compose exec -T server sh -c 'touch /app/x' 2>/dev/null && fail "root filesystem writable" || pass "the root filesystem is read-only"
docker compose exec -T server sh -c 'touch /data/.w && rm /data/.w' && pass "only /data (the volume) is writable"
[[ "$(docker port "$(docker compose ps -q server)" 5280)" == 127.0.0.1:5280 ]] && pass "published on 127.0.0.1 only"

printf 'compose check password\n' | docker compose exec -T server node apps/server/src/admin.ts create-account Tester >/dev/null && pass "account created with the admin tool inside the container"
JAR=$(mktemp)
ME=$(curl -sf -c "$JAR" -H 'content-type: application/json' -d '{"name":"Tester","password":"compose check password"}' $BASE/api/v2/sessions) || fail "sign in"
CSRF=$(echo "$ME" | node -e "$J process.stdout.write(d.csrf)")
H=(-b "$JAR" -H "x-cn2-csrf: $CSRF" -H 'content-type: application/json')
STORY=$(curl -sf "${H[@]}" -d '{"title":"Compose check"}' $BASE/api/v2/stories | node -e "$J process.stdout.write(d.id)") || fail "create story"
CMD=$(node -e 'process.stdout.write(crypto.randomUUID())')
curl -sf "${H[@]}" -d "{\"commandId\":\"$CMD\",\"expectedHead\":\"m0\",\"text\":\"I take the mug.\"}" $BASE/api/v2/stories/$STORY/turns >/dev/null || fail "send turn"
EVENTS=$(curl -s -N --max-time 15 -b "$JAR" "$BASE/api/v2/stories/$STORY/events?after=0" | sed '/event: committed/q' || true) # curl exits non-zero when the stream is cut after the save
[[ "$EVENTS" == *"event: started"* && "$EVENTS" == *"event: token"* && "$EVENTS" == *"event: committed"* ]] && pass "a fake turn streamed through the container and was saved ($(grep -c 'event: token' <<<"$EVENTS") word events)"
VIEW=$(curl -sf -b "$JAR" $BASE/api/v2/stories/$STORY/view)
[[ "$(echo "$VIEW" | node -e "$J process.stdout.write(d.head+' '+d.messages.length)")" == "m2 2" ]] && pass "view: head m2, the player line and the reply"

docker compose stop server >/dev/null
[[ "$(docker inspect -f '{{.State.ExitCode}}' "$(docker compose ps -aq server)")" == 0 ]] && pass "a stop is clean (exit 0)"
docker compose logs server | grep -q '"msg":"stopping"' && pass "the server logged its orderly shutdown"
docker compose up -d >/dev/null 2>&1; wait_healthy
[[ "$(curl -sf -b "$JAR" $BASE/api/v2/stories/$STORY/view | node -e "$J process.stdout.write(d.messages[1].text.slice(0,13))")" == "Robin sets th" ]] && pass "after a restart the session and the saved turn are still there (data in the volume)"
docker compose logs server | grep -q "compose check password" && fail "password in logs" || pass "the password never appears in the container's logs"
echo "compose check: PASS"
