#!/usr/bin/env bash
# M2 (m2-core-admin) — bring up the two harness sides, one on MongoDB and one on PostgreSQL,
# and WAIT UNTIL EACH HAS STATED ITS OWN DATABASE IDENTITY out of its live connection.
#
#   bash apps/api/scripts/m2/serve-both.sh <logdir>     start, then print each side's identity
#   bash apps/api/scripts/m2/serve-both.sh <logdir> stop        stop whatever this script started
#
# Ports: 4611 mongo, 4612 postgres (4601/4602 are M1c's). Exit 2 if a side never came up: a run
# against a side that is not serving would report nothing compared.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
LOGS="${1:?usage: serve-both.sh <logdir> [stop]}"
ACTION="${2:-start}"
mkdir -p "$LOGS"

MONGO_PORT="${M2_MONGO_PORT:-4611}"
PG_PORT="${M2_PG_PORT:-4612}"
# HARNESS_MOUNTS is NOT read by serve-aggregate.ts (it mounts by HARNESS_LANE, default m1c); it is kept
# for the callers that pass it. #121 split m2-core-admin; its default names the module half.
export HARNESS_MOUNTS="${HARNESS_MOUNTS:-m2-core-admin-module}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"
MONGO_DB_URL="${M2_MONGO_DB_URL:-mongodb://127.0.0.1:27201/m2_core_admin_mongo?replicaSet=m2core}"
PG_DB_URL="${M2_PG_DB_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_core_admin_pg}"

say() { printf '%s\n' "$*" >&2; }

if [ "$ACTION" = "stop" ]; then
  for f in "$LOGS/mongo.pid" "$LOGS/postgres.pid"; do
    [ -f "$f" ] || continue
    pid="$(cat "$f")"
    kill "$pid" > /dev/null 2>&1
    say "sent SIGTERM to $pid (from $f)"
    rm -f "$f"
  done
  exit 0
fi

cd "$API" || exit 2

SUKAAN_DB=mongo DATABASE_URL="$MONGO_DB_URL" HARNESS_PORT="$MONGO_PORT" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$LOGS/harness-mongo.log" 2>&1 &
echo $! > "$LOGS/mongo.pid"

SUKAAN_DB=postgres DATABASE_URL_POSTGRES="$PG_DB_URL" HARNESS_PORT="$PG_PORT" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$LOGS/harness-postgres.log" 2>&1 &
echo $! > "$LOGS/postgres.pid"

for side in "mongo:$MONGO_PORT" "postgres:$PG_PORT"; do
  label="${side%%:*}"
  port="${side##*:}"
  ok=0
  for _ in $(seq 1 90); do
    body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity")"
    case "$body" in *'"provider"'*) ok=1 ;; esac
    [ "$ok" -eq 1 ] && break
    sleep 1
  done
  if [ "$ok" -ne 1 ]; then
    say "M2-SERVE-CANNOT-ANSWER: the $label side on $port never stated its identity; see $LOGS/harness-$label.log"
    tail -25 "$LOGS/harness-$label.log" >&2
    exit 2
  fi
  say "$label side on $port: $body"
done
exit 0
