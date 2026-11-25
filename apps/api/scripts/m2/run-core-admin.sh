#!/usr/bin/env bash
# M2 (m2-core-admin) — THIS LANE, END TO END, WITH THE VERDICT AS THIS SCRIPT'S EXIT CODE.
#
#   0 = the lane crossed the line: the money gate passed, the two loads agreed on row counts AND
#       on per-table checksums computed INSIDE PostgreSQL, and the comparator's own exit code was 0.
#   1 = a step gave a verdict of FAIL, and the step is named on stderr.
#   2 = a step could not answer, which is never reported as 0.
#
# No verdict here is read through a pipe: every exit code is captured into a variable on its own
# line immediately after the command that produced it.
#
#   bash apps/api/scripts/m2/run-core-admin.sh <outdir> [step ...]
#
# Steps, in order, and any subset may be named:  money  load1  measure1  load2  measure2  compare
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-core-admin.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-money load1 measure1 load2 measure2 compare}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_core_admin_pg}"

# THE LANE'S OWN RESOURCES, named here so a number in a report can be traced to where it was taken.
export AB_SOURCE_MONGO_URL="${AB_SOURCE_MONGO_URL:-mongodb://127.0.0.1:27201/m2_core_admin_src?replicaSet=m2core}"
export AB_SOURCE_MONGO_DB="${AB_SOURCE_MONGO_DB:-m2_core_admin_src}"
export AB_MONGO_DB="${AB_MONGO_DB:-m2_core_admin_mongo}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27201/m2_core_admin_mongo?replicaSet=m2core}"
export AB_POSTGRES_URL="${AB_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_core_admin_pg}"
export AB_MONGO_BASE="${AB_MONGO_BASE:-http://127.0.0.1:4611}"
export AB_POSTGRES_BASE="${AB_POSTGRES_BASE:-http://127.0.0.1:4612}"

# THE MODEL SET, IN LOAD ORDER - a parent before anything that points at it. The order is NOT the
# topological sort's: Company <-> CompanyMembership is a genuine cycle (Company.currentMembershipId
# and CompanyMembership.companyId), and of the two only CompanyMembership.companyId is REQUIRED, so
# Company goes first and `Company.currentMembershipId` is the one foreign key this lane nulls by
# declaration. The loader counts it and names it in its own report.
export AB_FIXTURE_MODELS="SubscriptionPlan,SubscriptionFeatureDefinition,Company,CompanySettings,User,SubscriptionPlanVersion,SubscriptionPlanFeature,CompanyMembership,Person,Address,Property,Building,UnitType,Facility,Unit,UnitOfMeasure,UnitEvent,Ownership,ManagementMandate,UnitFeeSettings,Tenant,Lease,LeaseTenant,StaffAssignment,Document,MaintenanceRequest,RentalProfile,RentalUnit,Reservation,ReservationLink,UnitLettingGuard,PmBuildingAttachment,PmBuildingOwner"
# A native path: node reads this one, and an MSYS `/c/...` path reaches it as `C:\c\...`.
if command -v cygpath > /dev/null 2>&1; then
  export AB_OPAQUE_ID_COLUMNS="$(cygpath -w "$HERE/core-admin-opaque-ids.json")"
else
  export AB_OPAQUE_ID_COLUMNS="$HERE/core-admin-opaque-ids.json"
fi
# Derived surrogate ids, so that two loads of one source produce byte-identical rows and the
# checksum below can prove re-runnability rather than only equal row counts (M1b's discipline).
export AB_FIXTURE_DERIVED_IDS=1
export AB_LANE=m2-core-admin
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

say() { printf '%s\n' "$*" >&2; }
fail() { say "M2-CORE-ADMIN-FAIL: $*"; exit 1; }
cannot() { say "M2-CORE-ADMIN-CANNOT-ANSWER: $*"; exit 2; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

MODEL_ARGS="$(printf '%s' "$AB_FIXTURE_MODELS" | tr ',' ' ')"

# -- the money gate: no Float carried without its MONEY-VERDICTS.md verdict ------------------
if has money; then
  node "$(winpath "$HERE/assert-money-verdicts.mjs")" $MODEL_ARGS > "$OUT/00-money-verdicts.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the money gate did not pass (exit $rc); see $OUT/00-money-verdicts.txt"
  say "money: every Float carried by this lane has a verdict, and none is transformed (exit 0)"
fi

# -- the load, and the measurement, twice ------------------------------------------------------
load() {
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/fixture.ts) \
    > "$OUT/0$1-load$1.json" 2> "$OUT/0$1-load$1.err"
  return $?
}
measure() {
  node "$(winpath "$HERE/render-measure-sql.mjs")" $MODEL_ARGS > "$OUT/measure.sql" 2> "$OUT/measure-render.err"
  rc=$?
  [ "$rc" -eq 0 ] || return 2
  docker cp "$(winpath "$OUT/measure.sql")" "$PG_CONTAINER:/tmp/m2-measure.sql" > /dev/null 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || return 2
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 \
    -f /tmp/m2-measure.sql > "$OUT/measure$1.txt" 2> "$OUT/measure$1.err"
  return $?
}

if has load1; then
  load 1
  rc=$?
  [ "$rc" -eq 0 ] || fail "load 1 failed (exit $rc); see $OUT/01-load1.err"
  say "load 1 applied"
fi
if has measure1; then
  measure 1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "measuring after load 1 failed (exit $rc); see $OUT/measure1.err"
  say "load 1 measured"
fi
if has load2; then
  load 2
  rc=$?
  [ "$rc" -eq 0 ] || fail "load 2 failed (exit $rc); see $OUT/02-load2.err"
  say "load 2 applied"
fi
if has measure2; then
  measure 2
  rc=$?
  [ "$rc" -eq 0 ] || cannot "measuring after load 2 failed (exit $rc); see $OUT/measure2.err"
  say "load 2 measured"
  cmp -s "$OUT/measure1.txt" "$OUT/measure2.txt"
  rc=$?
  [ "$rc" -eq 0 ] || fail "load 2 did not match load 1: $(diff "$OUT/measure1.txt" "$OUT/measure2.txt" | tr '\n' ' ')"
  say "load 1 and load 2 agree on every row count AND every checksum, computed inside PostgreSQL"
fi

# -- the comparator, against the two harness servers -------------------------------------------
#
# A COMPARATOR THAT DID NOT RUN IS NOT A FAIL, AND THIS LANE LEARNED IT THE EXPENSIVE WAY. A stray
# `*/` inside a block comment left run.ts uncompilable; ts-node exited 1; this script printed
# "comparator exit code: 1" and stopped - and 1 is the comparator's own code for FAIL. A whole pass
# was read as a verdict when nothing had been compared.
#
# So the exit code alone is no longer believed. The comparator's verdict is its REPORT'S `verdict`
# FIELD, read as JSON by node and never grepped out of the human half, and the two channels must
# agree. If there is no report at all, the tool did not run: that is CANNOT ANSWER (2), never 1.
if has compare; then
  rm -f "$OUT/comparator-report.json"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     --expected="$(winpath "$HERE/expected-differences-core-admin.json")" --report="$(winpath "$OUT/comparator-report.json")" ${M2_COMPARATOR_ARGS:-}) \
     > "$OUT/10-comparator.txt" 2>&1
  rc=$?
  say "comparator exit code: $rc"

  case " ${M2_COMPARATOR_ARGS:-} " in
    *" --record "*)
      # A recording run writes no report and exits 2 by construction; anything else is a fault.
      [ "$rc" -eq 2 ] || cannot "a --record run must exit 2 and this one exited $rc; see $OUT/10-comparator.txt"
      grep -q '^--record: wrote ' "$OUT/10-comparator.txt" \
        || cannot "a --record run did not say what it wrote, so the declaration was not rewritten; see $OUT/10-comparator.txt"
      # And this script exits 2 as well. A recording run that left the script saying
      # M2-CORE-ADMIN-PASS would be the one sentence a recording run must never produce.
      say "recording run: exit 2 as designed, and it named what it wrote. A RECORDING RUN IS NOT A VERDICT."
      exit 2
      ;;
    *)
      if [ ! -f "$OUT/comparator-report.json" ]; then
        cannot "the comparator produced NO report, so nothing was compared and exit $rc is not a verdict; see $OUT/10-comparator.txt"
      fi
      VERDICT=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).verdict))' "$OUT/comparator-report.json")
      vrc=$?
      [ "$vrc" -eq 0 ] || cannot "the comparator's report could not be read as JSON, so it states no verdict"
      case "$VERDICT:$rc" in
        PASS:0) say "comparator: report verdict PASS and exit code 0 - the two channels agree" ;;
        FAIL:1) say "comparator: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
        *) cannot "THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" ;;
      esac

      # THE DECLARED DRIFT. Three of this lane's read routes WRITE, so a pass moves the thing it
      # compares. That is a finding about the application - and it is only a finding, rather than an
      # excuse, while its SIZE is declared in advance and asserted afterwards. A drift that grew,
      # shrank, or appeared on an undeclared table fails here as loudly as an undeclared difference.
      node "$(winpath "$HERE/compare-row-counts.mjs")" --declared="$(winpath "$HERE/declared-drift.json")" \
        > "$OUT/11-declared-drift.txt" 2>&1
      drc=$?
      [ "$drc" -eq 0 ] || fail "the drift one pass caused is NOT the declared drift (exit $drc); see $OUT/11-declared-drift.txt"
      say "declared drift: exactly as declared, on exactly the declared table(s)"
      ;;
  esac
fi

say ""
say "M2-CORE-ADMIN-PASS: $STEPS"
exit 0
