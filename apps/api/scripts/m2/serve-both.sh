#!/usr/bin/env bash
# M2 — bring up the two harness sides, one on MongoDB and one on PostgreSQL,
#
# TAKEN FROM THE m2-core-admin LANE by m2-financial-admin rather than written a second time. Two
# edits: it selects the routers through THIS tree's lane mechanism (HARNESS_LANE / lane-mounts.ts,
# which is what main carries) instead of that branch's HARNESS_MOUNTS, and every port, database
# and lane name is an environment variable so one script serves any lane.
# and WAIT UNTIL EACH HAS STATED ITS OWN DATABASE IDENTITY out of its live connection.
#
#   bash apps/api/scripts/m2/serve-both.sh <logdir>            start, then print each side's identity
#   bash apps/api/scripts/m2/serve-both.sh <logdir> stop        stop whatever this script started
#
# Ports: M2_MONGO_PORT / M2_PG_PORT (4631/4632 for m2-financial-admin; 4601/4602 are M1c's and are
# never defaulted to here). Exit 2 if a side never came up: a run against a side that is not
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
LOGS="${1:?usage: serve-both.sh <logdir> [stop]}"
ACTION="${2:-start}"
mkdir -p "$LOGS"

MONGO_PORT="${M2_MONGO_PORT:-4631}"
PG_PORT="${M2_PG_PORT:-4632}"
export HARNESS_LANE="${HARNESS_LANE:-m2-financial-admin}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"
MONGO_DB_URL="${M2_MONGO_DB_URL:-mongodb://127.0.0.1:27211/m2_financial_admin_mongo?replicaSet=m2fin}"
PG_DB_URL="${M2_PG_DB_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_financial_admin_pg}"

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

SUKAAN_DB=postgres DATABASE_URL_POSTGRES="$PG_DB_URL" DATABASE_URL="$PG_DB_URL" HARNESS_PORT="$PG_PORT" \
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
