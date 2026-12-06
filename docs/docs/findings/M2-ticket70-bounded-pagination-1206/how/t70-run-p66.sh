#!/usr/bin/env bash
# Ticket 70 (copied from ticket 69's how/t69-run-p66.sh; only API changed) - ONE PLANTED FROM-NOTHING BUILD of a retake-port66-lane.sh lane (m2-admin-reports /
# m2-reports-manager), with the plant inserted between the retake's `source` and `pgdb` steps.
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 crossed, 1 a step answered FAIL, 2 could not answer
# (a --record build exits 2 by design).
set -u
SHORT="${1:?usage: t69-run-p66.sh <lane-short> <outdir> <dbpath> <mongoport> <replset> <pgdb> <hm> <hp> [comparator args...]}"
OUT="${2:?outdir}"; DBPATH="${3:?dbpath}"; PORT="${4:?port}"; RS="${5:?replset}"; PGDB="${6:?pgdb}"; HM="${7:?harness mongo port}"; HP="${8:?harness pg port}"
shift 8
CMP_ARGS="${*:-}"
API=/c/dev/t70/apps/api
export P66_MONGO_PORT="$PORT" P66_REPLSET="$RS" P66_PG_DB="$PGDB" P66_DBPATH="$DBPATH"
export P66_HARNESS_MONGO_PORT="$HM" P66_HARNESS_PG_PORT="$HP"
SRC_DB="m2_p66_$(printf '%s' "$SHORT" | tr '-' '_')_src"
mkdir -p "$OUT"; cd "$API" || exit 2
R="scripts/m2/retake-$SHORT.sh"

bash $R "$OUT" mongod replset dropdbs source > "$OUT/step-a-source.log" 2>&1
rc=$?; echo "STEP a (mongod replset dropdbs source) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

T69_PLANT_OWNERSHIP=1 M2_LANE_MONGO_URI="mongodb://127.0.0.1:$PORT" M2_LANE_MONGO_SRC_DB="$SRC_DB" \
  node scripts/m2/plant-building-less-unit.mjs > "$OUT/plant-building-less-unit.json" 2>&1
rc=$?; echo "STEP b (plant, T69_PLANT_OWNERSHIP=1, db $SRC_DB) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

bash $R "$OUT" pgdb ddl lane readback serve > "$OUT/step-c-lane-serve.log" 2>&1
rc=$?; echo "STEP c (pgdb ddl lane readback serve) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

M2_COMPARATOR_ARGS="$CMP_ARGS" bash $R "$OUT" compare compare2 drift > "$OUT/step-d-compare.log" 2>&1
rc=$?; echo "STEP d (compare compare2 drift, args: $CMP_ARGS) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"

bash $R "$OUT" stop > "$OUT/step-e-stop.log" 2>&1
echo "STEP e (stop) exit $?" | tee -a "$OUT/STEP-EXIT-CODES.txt"
exit $rc
