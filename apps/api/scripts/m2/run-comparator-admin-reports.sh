#!/usr/bin/env bash
# M2 worker `m2-admin-reports` - THE TWO HARNESS SERVERS AND ONE COMPARATOR PASS over the 23 read
# routes of admin/reports, with THE VERDICT AS THIS SCRIPT'S EXIT CODE and nothing read out of the
# human half of the output.
#
#   0 = every one of the 23 routes was compared, the report's own `verdict` field says PASS, and
#       every difference is declared by name AND content in expected-differences-admin-reports.json.
#   1 = it answered, and the answer is FAIL (an undeclared difference, a stale or moved
#       declaration, a stale normalisation rule, or a read route no request plan reached).
#   2 = it could not answer (a side down, an identity it could not read, a starting point that did
#       not land, a principal it could not resolve, a port a stranger already holds, or NO REPORT).
#
# The verdict is the REPORT'S `verdict` FIELD, read as JSON, AND the exit code, and the two must
# agree. No report at all means the tool did not run, which is 2 and never 1.
#
# This is run-comparator-accounting.sh for this lane, with three changes that lane's successors
# earned:
#   - it REFUSES to start if either port already answers (serve-both.sh's rule): a run against a
#     stranger's server reads exactly like a route table that moved;
#   - it stops its servers with stop-harness-port.sh, by asking the PORT. `kill $!` returns 0 on
#     this platform while the server keeps serving;
#   - `--dump-bodies=<dir>` and `--keep-serving` are understood. `--keep-serving` leaves the two
#     servers up for a plant or a probe, and says so.
#
# Usage: bash apps/api/scripts/m2/run-comparator-admin-reports.sh <outdir> [--record] [--dump-bodies=<dir>] [--keep-serving]
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-comparator-admin-reports.sh <outdir> [--record] [--dump-bodies=<dir>] [--keep-serving]}"
shift || true
mkdir -p "$OUT"

KEEP=0
PASS_ARGS=()
for a in "$@"; do
  if [ "$a" = "--keep-serving" ]; then KEEP=1; else PASS_ARGS+=("$a"); fi
done

MONGO_PORT="${MONGO_PORT:-4701}"
PG_PORT="${PG_PORT:-4702}"
export AB_LANE=m2-admin-reports
export AB_MONGO_BASE="${AB_MONGO_BASE:-http://127.0.0.1:$MONGO_PORT}"
export AB_POSTGRES_BASE="${AB_POSTGRES_BASE:-http://127.0.0.1:$PG_PORT}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27221/m2_reports_admin_mongo?replicaSet=m2ra&directConnection=true}"
export AB_POSTGRES_URL="${AB_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_reports_admin_pg}"
export DATABASE_URL="${DATABASE_URL:-$AB_MONGO_URL}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-m2-admin-reports-harness-jwt-secret-key-not-a-real-one}"

say() { printf '%s\n' "$*" >&2; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

STARTED=0
cleanup() {
  if [ "$STARTED" -eq 1 ] && [ "$KEEP" -eq 0 ]; then
    bash "$HERE/stop-harness-port.sh" "$MONGO_PORT" "$PG_PORT" >&2
  elif [ "$STARTED" -eq 1 ]; then
    say "--keep-serving: the harness servers on $MONGO_PORT and $PG_PORT are LEFT RUNNING. Stop them with: bash apps/api/scripts/m2/stop-harness-port.sh $MONGO_PORT $PG_PORT"
  fi
  return 0
}
trap cleanup EXIT
fail() { say "M2-REPORTS-COMPARATOR-FAIL: $*"; exit 1; }
cannot() { say "M2-REPORTS-COMPARATOR-CANNOT-ANSWER: $*"; exit 2; }

cd "$API" || cannot "$API is not a directory"

# -- 1. the two harness servers, this lane's ports, this lane's two databases ----------
# REUSE is allowed only for servers that state THIS lane's two databases; anything else answering
# on these ports is a stranger and the run refuses.
ALREADY=0
for side in "mongodb:$MONGO_PORT:m2_reports_admin_mongo" "postgresql:$PG_PORT:m2_reports_admin_pg"; do
  provider="${side%%:*}"; rest="${side#*:}"; port="${rest%%:*}"; db="${rest##*:}"
  body="$(curl -s --max-time 3 "http://127.0.0.1:$port/__harness/identity")"
  case "$body" in
    *"\"provider\":\"$provider\""*"$db"*) ALREADY=$((ALREADY + 1)) ;;
    *'"provider"'*) cannot "port $port ALREADY ANSWERS and it is not this lane's $provider database $db: $body" ;;
  esac
done
if [ "$ALREADY" -eq 2 ]; then
  say "both harness servers are already up and each states this lane's own database; reusing them"
elif [ "$ALREADY" -eq 1 ]; then
  cannot "exactly one of the two harness servers is already up; stop it (stop-harness-port.sh $MONGO_PORT $PG_PORT) and run again"
else
  SUKAAN_DB=mongo HARNESS_PORT="$MONGO_PORT" HARNESS_LANE=m2-admin-reports DATABASE_URL="$AB_MONGO_URL" \
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
    > "$OUT/harness-mongo.log" 2>&1 &
  SUKAAN_DB=postgres HARNESS_PORT="$PG_PORT" HARNESS_LANE=m2-admin-reports \
    DATABASE_URL_POSTGRES="$AB_POSTGRES_URL" DATABASE_URL="$AB_POSTGRES_URL" \
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
    > "$OUT/harness-postgres.log" 2>&1 &
  STARTED=1
  for port in "$MONGO_PORT" "$PG_PORT"; do
    tries=0
    until curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" 2> /dev/null | grep -q '"provider"'; do
      tries=$((tries + 1))
      [ "$tries" -lt 150 ] || cannot "the harness on $port never stated its identity; see $OUT/harness-*.log"
      sleep 2
    done
    say "harness on $port is answering"
  done
fi
curl -s --max-time 10 "http://127.0.0.1:$MONGO_PORT/__harness/identity" > "$OUT/identity-mongo-side.json"
curl -s --max-time 10 "http://127.0.0.1:$PG_PORT/__harness/identity" > "$OUT/identity-postgres-side.json"

# -- 2. the route table is THE 23 OF THE COMMITTED INVENTORY, asserted not eyeballed ---
curl -s --max-time 10 "http://127.0.0.1:$PG_PORT/__harness/route-table" > "$OUT/route-table.json"
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read the route table from $PG_PORT (exit $rc)"
node "$(winpath "$HERE/prove-route-table-is-the-inventory.mjs")" "$(winpath "$OUT/route-table.json")" \
  --groups=admin/reports --expect=23 > "$OUT/08-route-table.txt" 2>&1
rc=$?
cat "$OUT/08-route-table.txt" >&2
[ "$rc" -eq 0 ] || fail "the mounted route table is not this worker's 23 routes (exit $rc)"

# -- 3. the comparator -----------------------------------------------------------------
REPORT="$OUT/m2-admin-reports-comparator-report.json"
rm -f "$REPORT"
npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$(winpath "$HERE/expected-differences-admin-reports.json")" \
  "--report=$(winpath "$REPORT")" "${PASS_ARGS[@]+"${PASS_ARGS[@]}"}" > "$OUT/comparator.log" 2>&1
rc=$?
say "comparator exit code: $rc"

case " ${PASS_ARGS[*]+"${PASS_ARGS[*]}"} " in
  *" --record "*)
    [ "$rc" -eq 2 ] || cannot "a --record run must exit 2 and this one exited $rc; see $OUT/comparator.log"
    grep -q '^--record: wrote ' "$OUT/comparator.log" \
      || cannot "a --record run did not say what it wrote, so the declaration was not rewritten; see $OUT/comparator.log"
    say "recording run: exit 2 as designed, and it named what it wrote. A RECORDING RUN IS NOT A VERDICT."
    exit 2
    ;;
esac

[ -f "$REPORT" ] \
  || cannot "the comparator produced NO report, so nothing was compared and exit $rc is not a verdict; see $OUT/comparator.log"
VERDICT=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).verdict))' "$(winpath "$REPORT")")
vrc=$?
[ "$vrc" -eq 0 ] || cannot "the comparator's report could not be read as JSON, so it states no verdict"
case "$VERDICT:$rc" in
  PASS:0) say "comparator: report verdict PASS and exit code 0 - the two channels agree" ;;
  FAIL:1) say "comparator: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
  *) cannot "THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" ;;
esac

say ""
say "M2-REPORTS-COMPARATOR-PASS: 23 routes compared, report verdict PASS, exit code 0."
exit 0
