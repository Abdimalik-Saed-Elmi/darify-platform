#!/usr/bin/env bash
# M2 worker `m2-sales-settings` - ONE COMPARATOR PASS over the 28 read routes of admin/sales (14)
# and admin/settings (14), with THE VERDICT AS THIS SCRIPT'S EXIT CODE and nothing read out of the
# human half of the output.
#
#   0 = every one of the 28 routes was compared, the report's own `verdict` field says PASS, and
#       every difference is declared by name AND content in expected-differences-sales-settings.json.
#   1 = it answered, and the answer is FAIL (an undeclared difference, a stale or moved
#       declaration, a stale normalisation rule, or a read route no request plan reached).
#   2 = it could not answer (a side down, a side that is somebody else's server, an identity it
#       could not read, a starting point that did not land, or NO REPORT AT ALL).
#
# A COMPARATOR THAT DID NOT RUN IS NOT A FAIL. The exit code alone is not believed: the verdict is
# the REPORT'S `verdict` FIELD, read as JSON by node and never grepped out of the prose, and the two
# channels must agree. No report at all means the tool did not run, which is 2 and never 1.
#
# Both harness servers must already be listening (serve-sales-settings.sh). This script does not
# start them, so that a plant can change a database between two passes against the same servers.
#
# `--record` is passed straight through and a recording run exits 2 by construction.
#
# Usage: bash apps/api/scripts/m2/run-comparator-sales-settings.sh <outdir> [--record]
#        M2_EXPECTED=<path> overrides the declaration judged against (the plants use it).
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-comparator-sales-settings.sh <outdir> [--record]}"
shift || true
mkdir -p "$OUT"

MONGO_PORT="${M2_MONGO_PORT:-4731}"
PG_PORT="${M2_PG_PORT:-4732}"
export AB_LANE=m2-sales-settings
export AB_MONGO_BASE="${AB_MONGO_BASE:-http://127.0.0.1:$MONGO_PORT}"
export AB_POSTGRES_BASE="${AB_POSTGRES_BASE:-http://127.0.0.1:$PG_PORT}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27224/m2_sales_settings_mongo?replicaSet=m2ss&directConnection=true}"
export AB_POSTGRES_URL="${AB_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_sales_settings_pg}"
export DATABASE_URL="${DATABASE_URL:-$AB_MONGO_URL}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-m2-sales-settings-harness-jwt-secret-key-not-a-real-one}"

say() { printf '%s\n' "$*" >&2; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
fail() { say "M2-SS-COMPARATOR-FAIL: $*"; exit 1; }
cannot() { say "M2-SS-COMPARATOR-CANNOT-ANSWER: $*"; exit 2; }

cd "$API" || cannot "$API is not a directory"

# -- 1. each side is THIS lane's server on THIS lane's database --------------------------
for side in "$MONGO_PORT:m2_sales_settings_mongo" "$PG_PORT:m2_sales_settings_pg"; do
  port="${side%%:*}"
  want="${side##*:}"
  body="$(curl -s --max-time 5 "http://127.0.0.1:$port/__harness/identity")"
  case "$body" in
    *"\"database\":\"$want\""*) ;;
    *) cannot "the server on $port does not answer from $want (it said: ${body:-nothing}); start this lane's servers with serve-sales-settings.sh" ;;
  esac
done

# -- 2. the route table is THE 28 OF THE COMMITTED INVENTORY, asserted not eyeballed -----
# Skipped by name when the coverage plant is active: that plant's whole point is a 29th route.
if [ "${M2_SKIP_ROUTE_TABLE_PROOF:-0}" != "1" ]; then
  curl -s --max-time 10 "http://127.0.0.1:$PG_PORT/__harness/route-table" > "$OUT/route-table.json"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not read the route table from $PG_PORT (exit $rc)"
  node "$(winpath "$HERE/prove-route-table-is-the-inventory.mjs")" "$(winpath "$OUT/route-table.json")" \
    --groups=admin/sales,admin/settings --count=28 > "$OUT/route-table-is-the-inventory.txt" 2>&1
  rc=$?
  cat "$OUT/route-table-is-the-inventory.txt" >&2
  [ "$rc" -eq 0 ] || fail "the mounted route table is not this worker's 28 routes (exit $rc)"
fi

# -- 3. the comparator -------------------------------------------------------------------
EXPECTED="${M2_EXPECTED:-$HERE/expected-differences-sales-settings.json}"
REPORT="$OUT/comparator-report.json"
rm -f "$REPORT"
npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$(winpath "$EXPECTED")" "--report=$(winpath "$REPORT")" "$@" > "$OUT/comparator.log" 2>&1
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
say "M2-SS-COMPARATOR-PASS: 28 routes compared, report verdict PASS, exit code 0."
exit 0
