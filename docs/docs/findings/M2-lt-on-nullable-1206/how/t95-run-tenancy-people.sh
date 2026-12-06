#!/usr/bin/env bash
# Ticket 95 (copied from ticket 70; only API changed) - ONE PLANTED FROM-NOTHING BUILD of the m2-tenancy-people lane (retake-tenancy-people.sh),
# with ticket 68's plant (a building-less Unit + its RentalProfile; no Ownership arm, as ticket 68
# ran this lane) inserted between the retake's `source` and `pgdb` steps.
# The lane carries admin+manager GET unit-assignments - UnitAssignmentController.listUnitAssignments.
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 the build crossed, 1 a step answered FAIL, 2 could not answer.
#   bash t70-run-tenancy-people.sh <outdir> <dbpath> <mongoport> <pgdb> <hm> <hp>
set -u
OUT="${1:?usage: t70-run-tenancy-people.sh <outdir> <dbpath> <mongoport> <pgdb> <hm> <hp>}"
DBPATH="${2:?dbpath}"; PORT="${3:?port}"; PGDB="${4:?pgdb}"; HM="${5:?hm}"; HP="${6:?hp}"
API=/c/dev/t95b/apps/api
export M2_TEN_MONGO_PORT="$PORT" M2_TEN_DBPATH="$DBPATH" M2_TEN_PG_DB="$PGDB"
export M2_TEN_HARNESS_MONGO_PORT="$HM" M2_TEN_HARNESS_PG_PORT="$HP"
mkdir -p "$OUT"; cd "$API" || exit 2
R=scripts/m2/retake-tenancy-people.sh

bash $R "$OUT" mongod replset dropdbs source > "$OUT/step-a-source.log" 2>&1
rc=$?; echo "STEP a (mongod replset dropdbs source) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

M2_LANE_MONGO_URI="mongodb://127.0.0.1:$PORT" M2_LANE_MONGO_SRC_DB=m2_tenancy_src \
  node scripts/m2/plant-building-less-unit.mjs > "$OUT/plant-building-less-unit.json" 2>&1
rc=$?; echo "STEP b (plant, ticket 68's form, db m2_tenancy_src) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

bash $R "$OUT" pgdb ddl lane serve > "$OUT/step-c-lane-serve.log" 2>&1
rc=$?; echo "STEP c (pgdb ddl lane serve) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

bash $R "$OUT" compare compare2 drift > "$OUT/step-d-compare.log" 2>&1
rc=$?; echo "STEP d (compare compare2 drift) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"

bash $R "$OUT" stop > "$OUT/step-e-stop.log" 2>&1
echo "STEP e (stop) exit $?" | tee -a "$OUT/STEP-EXIT-CODES.txt"
exit $rc
