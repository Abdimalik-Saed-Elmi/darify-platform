#!/usr/bin/env bash
# Ticket 70 (copied from ticket 69's how/t69-run-core-manager.sh; only API changed) - ONE PLANTED FROM-NOTHING BUILD of the m2-core-manager lane (retake-core-manager.sh).
#
# This lane's driver migrates STRAIGHT OUT of the shared fixture (no intermediate lane copy), and
# the shared fixture is READ-ONLY, so the plant cannot be written where the lane reads. The build
# therefore makes the lane copy itself - copy-source-collections.mjs, the same script every
# port-66 lane uses, from sukaan_b23_test into a database on THIS BUILD'S OWN mongod - plants in
# that copy, and points the lane's migration at it through retake-core-manager.sh's ticket-69
# M2_CM_SOURCE_MONGO_URL / M2_CM_SOURCE_MONGO_DB overrides.
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 crossed, 1 FAIL, 2 could not answer (--record: 2).
set -u
OUT="${1:?usage: t69-run-cm.sh <outdir> <dbpath> <mongoport> <replset> <mongodb> <pgdb> <hm> <hp> [comparator args...]}"
DBPATH="${2:?dbpath}"; PORT="${3:?port}"; RS="${4:?replset}"; MDB="${5:?mongo db}"; PGDB="${6:?pgdb}"; HM="${7:?hm}"; HP="${8:?hp}"
shift 8
CMP_ARGS="${*:-}"
API=/c/dev/t70/apps/api
SRC_DB="${MDB}_src"
export M2_CM_MONGO_PORT="$PORT" M2_CM_REPLSET="$RS" M2_CM_DBPATH="$DBPATH" M2_CM_MONGO_DB="$MDB" M2_CM_PG_DB="$PGDB"
export M2_CM_HARNESS_MONGO_PORT="$HM" M2_CM_HARNESS_PG_PORT="$HP"
# TICKET 70: the fixture-state gate (ticket 78, added to this driver after ticket 69 ran) measures the
# PLANTED copy and finds exactly one ragged site - Unit.buildingId, 1 of 49, the plant itself (its
# buildingId is REMOVED on purpose: the missing-field shape MongoDB's own writers leave, as in the
# core-admin lane, whose gate runs before its plant). Measured, then REPORTED rather than enforced;
# each run's 04b-fixture-gate.json is committed and names that one site and no other.
export M2_CM_FIXTURE_GATE=report
export M2_CM_SOURCE_MONGO_URL="mongodb://127.0.0.1:$PORT/?replicaSet=$RS" M2_CM_SOURCE_MONGO_DB="$SRC_DB"
mkdir -p "$OUT"; cd "$API" || exit 2
R=scripts/m2/retake-core-manager.sh

bash $R "$OUT" mongod replset > "$OUT/step-a-mongod.log" 2>&1
rc=$?; echo "STEP a (mongod replset) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

MODELS="$(node -e 'const s=require("./scripts/m2/model-set-core-manager.json");const d=s.derivedTables||{};process.stdout.write(s.models.filter(m=>!(m in d)).join(" "))')"
[ -n "$MODELS" ] || { echo "STEP b0: could not read the model set" | tee -a "$OUT/STEP-EXIT-CODES.txt"; exit 2; }
node scripts/m2/mongo-collections-of-models.mjs $MODELS > "$OUT/collections.txt" 2> "$OUT/collections.err"
rc=$?; echo "STEP b0 (collections out of the DMMF) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit 2
COLS="$(tr -d '\r' < "$OUT/collections.txt" | tr '\n' ' ')"

M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017" M2_SOURCE_MONGO_DB="sukaan_b23_test" \
M2_LANE_MONGO_URI="mongodb://127.0.0.1:$PORT" M2_LANE_MONGO_SRC_DB="$SRC_DB" \
  node scripts/m2/copy-source-collections.mjs $COLS > "$OUT/step-b1-source-copy.txt" 2>&1
rc=$?; echo "STEP b1 (lane copy of the fixture into $SRC_DB) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

T69_PLANT_OWNERSHIP=1 M2_LANE_MONGO_URI="mongodb://127.0.0.1:$PORT" M2_LANE_MONGO_SRC_DB="$SRC_DB" \
  node scripts/m2/plant-building-less-unit.mjs > "$OUT/plant-building-less-unit.json" 2>&1
rc=$?; echo "STEP b2 (plant, T69_PLANT_OWNERSHIP=1, db $SRC_DB) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || exit $rc

bash $R "$OUT" pgdb ddl migrate serve > "$OUT/step-c-migrate-serve.log" 2>&1
rc=$?; echo "STEP c (pgdb ddl migrate serve) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"
[ $rc -eq 0 ] || { bash $R "$OUT" stop >> "$OUT/step-e-stop.log" 2>&1; exit $rc; }

M2_COMPARATOR_ARGS="$CMP_ARGS" bash $R "$OUT" compare compare2 > "$OUT/step-d-compare.log" 2>&1
rc=$?; echo "STEP d (compare compare2, args: $CMP_ARGS) exit $rc" | tee -a "$OUT/STEP-EXIT-CODES.txt"

bash $R "$OUT" stop > "$OUT/step-e-stop.log" 2>&1
echo "STEP e (stop) exit $?" | tee -a "$OUT/STEP-EXIT-CODES.txt"
exit $rc
