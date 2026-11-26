#!/usr/bin/env bash
# M2 — bring up the two harness sides, one on MongoDB and one on PostgreSQL,
# and WAIT UNTIL EACH HAS STATED ITS OWN DATABASE IDENTITY out of its live connection.
#
#   bash apps/api/scripts/m2/serve-both.sh <logdir>     start, then print each side's identity
#   bash apps/api/scripts/m2/serve-both.sh <logdir> stop        stop whatever this script started
#
# Ports: taken from M2_MONGO_PORT / M2_PG_PORT (4601/4602 are M1c's). Exit 2 if a side never came up: a run
# against a side that is not serving would report nothing compared.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
LOGS="${1:?usage: serve-both.sh <logdir> [stop]}"
ACTION="${2:-start}"
mkdir -p "$LOGS"

MONGO_PORT="${M2_MONGO_PORT:-4641}"
PG_PORT="${M2_PG_PORT:-4642}"
export HARNESS_LANE="${HARNESS_LANE:-m2-financial-manager}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"
MONGO_DB_URL="${M2_MONGO_DB_URL:-mongodb://127.0.0.1:27212/m2_financial_manager_mongo?replicaSet=m2fm}"
PG_DB_URL="${M2_PG_DB_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_financial_manager_pg}"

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

# -- REFUSE RATHER THAN COMPARE, IF A PORT ALREADY ANSWERS -----------------------------------
#
# THE FAULT THIS EXISTS FOR, measured by the `m2-financial-admin` lane: its two servers died with
# EADDRINUSE while `curl` kept answering from ANOTHER WORKER'S server on the same port. The wait
# loop below only asks "does something answer here", so it said yes - and the comparator then ran
# against a stranger's route table and reported 28 uncompared routes and 6 foreign plans, which in
# that lane's own words "reads exactly like M1c having moved." A harness that silently serves
# somebody else's lane is worse than one that will not start.
#
# So: if either port already answers BEFORE anything is started, this exits 2 and says which. It
# never kills what it did not start, and it never compares against it.
for side in "mongo:$MONGO_PORT" "postgres:$PG_PORT"; do
  label="${side%%:*}"
  port="${side##*:}"
  body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity")"
  case "$body" in
    *'"provider"'*)
      say "M2-SERVE-CANNOT-ANSWER: port $port ($label) ALREADY ANSWERS, so it is not this run's server:"
      say "  $body"
      say "  Refusing to start. Stop whatever owns $port, or run on ports of your own."
      exit 2
      ;;
  esac
done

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
