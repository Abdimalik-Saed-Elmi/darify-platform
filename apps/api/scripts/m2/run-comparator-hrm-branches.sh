#!/usr/bin/env bash
# M2 worker `m2-hrm-branches` - THE TWO HARNESS SERVERS AND ONE COMPARATOR PASS over the 28 read
# routes of admin/hrm (17) and admin/branches (11), with THE VERDICT AS THIS
# SCRIPT'S EXIT CODE and nothing read out of the human half of the output.
#
#   0 = every one of the 28 routes was compared, the report's own `verdict` field says PASS, and
#       every difference is declared by name AND content in expected-differences-hrm-branches.json.
#   1 = it answered, and the answer is FAIL (an undeclared difference, a stale or moved
#       declaration, a stale normalisation rule, or a read route no request plan reached).
#   2 = it could not answer (a side down, an identity it could not read, a starting point that did
#       not land, a principal it could not resolve, or NO REPORT AT ALL).
#
# A COMPARATOR THAT DID NOT RUN IS NOT A FAIL. The exit code alone is not believed: the verdict is
# the REPORT'S `verdict` FIELD, read as JSON by node and never grepped out of the prose, and the two
# channels must agree. No report at all means the tool did not run, which is 2 and never 1.
#
# `--record` is passed straight through and a recording run exits 2 by construction: a recording run
# is not a verdict.
#
# Usage: bash apps/api/scripts/m2/run-comparator-hrm-branches.sh <outdir> [--record]
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-comparator-hrm-branches.sh <outdir> [--record]}"
shift || true
mkdir -p "$OUT"

export AB_LANE=m2-hrm-branches
export AB_MONGO_BASE="${AB_MONGO_BASE:-http://127.0.0.1:4721}"
export AB_POSTGRES_BASE="${AB_POSTGRES_BASE:-http://127.0.0.1:4722}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27223/m2_hrm_branches_mongo?replicaSet=m2hb&directConnection=true}"
export AB_POSTGRES_URL="${AB_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_hrm_branches_pg}"
export DATABASE_URL="${DATABASE_URL:-$AB_MONGO_URL}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-m2-hrm-branches-harness-jwt-secret-key-not-a-real-one}"

MONGO_PORT="${MONGO_PORT:-4721}"
PG_PORT="${PG_PORT:-4722}"

say() { printf '%s\n' "$*" >&2; }
# Node is given NATIVE paths. `$HERE` is a POSIX path under MSYS (`/c/dev/...`) and Node reads it
# literally, which is how the core-manager lane's first recording run ended at `C:\c\dev\...`.
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

MONGO_PID=""
PG_PID=""
# THE STOP ASKS THE PORT, NOT A PID (stop-harness-port.sh on main: SIGTERM from MSYS bash does not
# reach a detached node on Windows, and `$!` is not the PID holding the port). M2_KEEP_SERVERS=1
# leaves the two servers up for the probes that read live bodies; the caller then stops them.
cleanup() {
  if [ "${M2_KEEP_SERVERS:-0}" = "1" ]; then
    say "M2_KEEP_SERVERS=1: leaving the harness servers on $MONGO_PORT and $PG_PORT running"
    return 0
  fi
  bash "$HERE/stop-harness-port.sh" "$MONGO_PORT" "$PG_PORT" >&2
  return 0
}
trap cleanup EXIT
fail() { say "M2-HRMB-COMPARATOR-FAIL: $*"; exit 1; }
cannot() { say "M2-HRMB-COMPARATOR-CANNOT-ANSWER: $*"; exit 2; }

cd "$API" || cannot "$API is not a directory"

# A PORT THAT ALREADY ANSWERS IS NOT THIS RUN'S SERVER. One lane's comparator once answered from
# another lane's surviving server; refuse rather than compare against whatever is there.
#
# M2_REUSE_SERVERS=1 is the one exception, for a second pass against servers THIS lane left up with
# M2_KEEP_SERVERS=1 - and it is granted only when BOTH ports state this lane's own database in
# their identity. A port that answers with any other database is still a refusal.
REUSE=0
if [ "${M2_REUSE_SERVERS:-0}" = "1" ]; then
  mid="$(curl -s --max-time 5 "http://127.0.0.1:$MONGO_PORT/__harness/identity")"
  pid_="$(curl -s --max-time 5 "http://127.0.0.1:$PG_PORT/__harness/identity")"
  case "$mid" in *'"provider":"mongodb"'*'"database":"m2_hrm_branches_mongo"'*) ;; *) trap - EXIT; cannot "M2_REUSE_SERVERS=1 but $MONGO_PORT does not state m2_hrm_branches_mongo: $mid" ;; esac
  case "$pid_" in *'"provider":"postgresql"'*'"database":"m2_hrm_branches_pg"'*) ;; *) trap - EXIT; cannot "M2_REUSE_SERVERS=1 but $PG_PORT does not state m2_hrm_branches_pg: $pid_" ;; esac
  REUSE=1
  say "M2_REUSE_SERVERS=1: both ports state this lane's own databases; not starting servers"
else
  for port in "$MONGO_PORT" "$PG_PORT"; do
    if curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" > /dev/null 2>&1; then
      trap - EXIT
      cannot "port $port ALREADY ANSWERS before this run started its servers; stop it with stop-harness-port.sh"
    fi
  done
fi

# -- 1. the two harness servers, this lane's ports, this lane's two databases ----------
if [ "$REUSE" -eq 0 ]; then
SUKAAN_DB=mongo HARNESS_PORT="$MONGO_PORT" HARNESS_LANE=m2-hrm-branches DATABASE_URL="$AB_MONGO_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/harness-mongo.log" 2>&1 &
MONGO_PID=$!
SUKAAN_DB=postgres HARNESS_PORT="$PG_PORT" HARNESS_LANE=m2-hrm-branches \
  DATABASE_URL_POSTGRES="$AB_POSTGRES_URL" DATABASE_URL="$AB_POSTGRES_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/harness-postgres.log" 2>&1 &
PG_PID=$!
fi

for port in "$MONGO_PORT" "$PG_PORT"; do
  tries=0
  until curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" > /dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 90 ] || cannot "the harness on $port never answered; see $OUT/harness-*.log"
    sleep 2
  done
  say "harness on $port is answering"
done

# -- 2. the route table is THE 28 OF THE COMMITTED INVENTORY, asserted not eyeballed ---
# The comparator checks that the two sides AGREE on their route table. It cannot check that the
# table is the right table: a lane that mounted 9 of its 28 routes would pass that check and
# report full coverage of nine. So the enumeration is checked against route-inventory.json.
curl -s --max-time 10 "http://127.0.0.1:$PG_PORT/__harness/route-table" > "$OUT/route-table.json"
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read the route table from $PG_PORT (exit $rc)"
M2_ROUTE_GROUPS="admin/hrm,admin/branches" M2_ROUTE_COUNT=28 node "$(winpath "$HERE/prove-route-table-is-the-inventory.mjs")" "$(winpath "$OUT/route-table.json")" \
  > "$OUT/08-route-table.txt" 2>&1
rc=$?
cat "$OUT/08-route-table.txt" >&2
[ "$rc" -eq 0 ] || fail "the mounted route table is not this worker's 28 routes (exit $rc)"

# -- 3. the comparator -----------------------------------------------------------------
rm -f "$OUT/comparator-report.json"
npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$(winpath "$HERE/expected-differences-hrm-branches.json")" \
  "--report=$(winpath "$OUT/comparator-report.json")" "$@" > "$OUT/comparator.log" 2>&1
rc=$?
say "comparator exit code: $rc"

case " $* " in
  *" --record "*)
    [ "$rc" -eq 2 ] || cannot "a --record run must exit 2 and this one exited $rc; see $OUT/comparator.log"
    grep -q '^--record: wrote ' "$OUT/comparator.log" \
      || cannot "a --record run did not say what it wrote, so the declaration was not rewritten; see $OUT/comparator.log"
    say "recording run: exit 2 as designed, and it named what it wrote. A RECORDING RUN IS NOT A VERDICT."
    exit 2
    ;;
esac

[ -f "$OUT/comparator-report.json" ] \
  || cannot "the comparator produced NO report, so nothing was compared and exit $rc is not a verdict; see $OUT/comparator.log"
VERDICT=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).verdict))' "$(winpath "$OUT/comparator-report.json")")
vrc=$?
[ "$vrc" -eq 0 ] || cannot "the comparator's report could not be read as JSON, so it states no verdict"
case "$VERDICT:$rc" in
  PASS:0) say "comparator: report verdict PASS and exit code 0 - the two channels agree" ;;
  FAIL:1) say "comparator: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
  *) cannot "THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" ;;
esac

say ""
say "M2-HRMB-COMPARATOR-PASS: 28 routes compared, report verdict PASS, exit code 0."
exit 0
