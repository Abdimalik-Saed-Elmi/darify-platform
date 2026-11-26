#!/usr/bin/env bash
# M2 worker `m2-sales-settings` - bring up THIS LANE'S two harness servers, one on MongoDB and one on
# PostgreSQL, and wait until each has stated its own database identity out of its live connection.
#
#   bash apps/api/scripts/m2/serve-sales-settings.sh <logdir>          start both, print identities
#   bash apps/api/scripts/m2/serve-sales-settings.sh <logdir> stop     stop both, BY PORT
#
# Ports 4731 (MongoDB) and 4732 (PostgreSQL): this lane's and nobody else's.
#
# STOP IS `stop-harness-port.sh`, which asks the PORT who holds it. No PID file is written here:
# five lanes recorded bash's `$!`, killed it successfully and left the server running, because on
# Windows `$!` is an intermediate that is gone by stop time (stop-harness-port.sh has the numbers).
#
# REFUSES RATHER THAN COMPARES if either port already answers before anything is started: a
# comparator pointed at a stranger's server reports that stranger's route table.
#
# Exit 0 = both sides answer and each named the database this lane expects. 2 = it could not.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
LOGS="${1:?usage: serve-sales-settings.sh <logdir> [stop]}"
ACTION="${2:-start}"
mkdir -p "$LOGS"

MONGO_PORT="${M2_MONGO_PORT:-4731}"
PG_PORT="${M2_PG_PORT:-4732}"
MONGO_DB_NAME="${M2_MONGO_DB:-m2_sales_settings_mongo}"
PG_DB_NAME="${M2_PG_DB:-m2_sales_settings_pg}"
MONGO_DB_URL="${M2_MONGO_DB_URL:-mongodb://127.0.0.1:27224/$MONGO_DB_NAME?replicaSet=m2ss&directConnection=true}"
PG_DB_URL="${M2_PG_DB_URL:-postgresql://sukaan:sukaan@localhost:5432/$PG_DB_NAME}"
export HARNESS_LANE="${HARNESS_LANE:-m2-sales-settings}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-m2-sales-settings-harness-jwt-secret-key-not-a-real-one}"
# Layer 0 of the module switch is the DEPLOYMENT, not a row: both sides must have sales released.
export ENABLED_MODULES="${ENABLED_MODULES:-sales}"

say() { printf '%s\n' "$*" >&2; }

if [ "$ACTION" = "stop" ]; then
  bash "$HERE/stop-harness-port.sh" "$MONGO_PORT" "$PG_PORT"
  exit $?
fi

cd "$API" || exit 2

for side in "mongo:$MONGO_PORT" "postgres:$PG_PORT"; do
  port="${side##*:}"
  body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity")"
  case "$body" in
    *'"provider"'*)
      say "M2-SS-SERVE-CANNOT-ANSWER: port $port (${side%%:*}) ALREADY ANSWERS, so it is not this run's server:"
      say "  $body"
      exit 2
      ;;
  esac
done

SUKAAN_DB=mongo DATABASE_URL="$MONGO_DB_URL" HARNESS_PORT="$MONGO_PORT" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$LOGS/harness-mongo.log" 2>&1 &

SUKAAN_DB=postgres DATABASE_URL_POSTGRES="$PG_DB_URL" DATABASE_URL="$PG_DB_URL" HARNESS_PORT="$PG_PORT" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$LOGS/harness-postgres.log" 2>&1 &

for side in "mongo:$MONGO_PORT:$MONGO_DB_NAME" "postgres:$PG_PORT:$PG_DB_NAME"; do
  label="${side%%:*}"
  rest="${side#*:}"
  port="${rest%%:*}"
  want="${rest##*:}"
  body=""
  tries=0
  while :; do
    body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity")"
    case "$body" in *'"provider"'*) break ;; esac
    tries=$((tries + 1))
    if [ "$tries" -ge 150 ]; then
      say "M2-SS-SERVE-CANNOT-ANSWER: the $label side on $port never answered; see $LOGS/harness-$label.log"
      exit 2
    fi
    sleep 2
  done
  case "$body" in
    *"\"database\":\"$want\""*) say "$label on $port: $body" ;;
    *)
      say "M2-SS-SERVE-CANNOT-ANSWER: the $label side on $port answers from a database that is not $want:"
      say "  $body"
      exit 2
      ;;
  esac
done
exit 0
