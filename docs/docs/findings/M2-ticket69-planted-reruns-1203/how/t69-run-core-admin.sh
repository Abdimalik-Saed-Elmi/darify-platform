#!/usr/bin/env bash
# Ticket 69 - ONE PLANTED FROM-NOTHING BUILD of the m2-core-admin lane (retake-core-admin.sh),
# with the plant inserted between the retake's `source` and `pgdb` steps, as ticket 68 ran it.
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 the build crossed, 1 a step answered FAIL,
# 2 a step could not answer (a --record build exits 2 BY DESIGN - a recording run is not a verdict).
set -u
OUT="${1:?usage: t69-run.sh <outdir> <dbpath> [comparator args...]}"
DBPATH="${2:?dbpath}"
shift 2
CMP_ARGS="${*:-}"
API=/c/dev/t69-wt/apps/api
export P66_MONGO_PORT=27421 P66_REPLSET=t69ca P66_PG_DB=t69_core_admin_pg
export P66_HARNESS_MONGO_PORT=4871 P66_HARNESS_PG_PORT=4872
export P66_DBPATH="$DBPATH"
mkdir -p "$OUT"
cd "$API" || exit 2
R=scripts/m2/retake-core-admin.sh

bash $R "$OUT" mongod replset dropdbs source > "$OUT/step-a-source.log" 2>&1
rc=$?; echo "STEP a (mongod replset dropdbs source) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

T69_PLANT_OWNERSHIP=1 M2_LANE_MONGO_URI=mongodb://127.0.0.1:27421 M2_LANE_MONGO_SRC_DB=m2_p66_core_admin_src \
  node scripts/m2/plant-building-less-unit.mjs > "$OUT/plant-building-less-unit.json" 2>&1
rc=$?; echo "STEP b (plant, T69_PLANT_OWNERSHIP=1) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

bash $R "$OUT" pgdb ddl lane serve > "$OUT/step-c-lane-serve.log" 2>&1
rc=$?; echo "STEP c (pgdb ddl lane serve) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

M2_COMPARATOR_ARGS="$CMP_ARGS" bash $R "$OUT" compare drift > "$OUT/step-d-compare.log" 2>&1
rc=$?; echo "STEP d (compare drift, args: $CMP_ARGS) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"

bash $R "$OUT" stop > "$OUT/step-e-stop.log" 2>&1
echo "STEP e (stop) exit $?" | tee -a "$OUT/STEP-EXIT-CODES.txt"
exit $rc
