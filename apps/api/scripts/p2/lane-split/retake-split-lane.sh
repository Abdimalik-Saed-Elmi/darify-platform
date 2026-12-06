#!/usr/bin/env bash
# #121 - ONE HALF OF A SPLIT LANE, FROM NOTHING, on resources of its own (so halves and runs can be taken
# side by side), through the lane's own unchanged retake driver.
#
#   bash apps/api/scripts/p2/lane-split/retake-split-lane.sh <lane> <slot 0-9> <outdir>
#
#   <lane>  m2-core-admin-module | m2-core-admin-rest | m2-core-manager-module | m2-core-manager-rest |
#           m2-tenancy-people-module | m2-tenancy-people-rest | m2-hrm-branches-module | m2-hrm-branches-rest
#   <slot>  picks the resources: mongod 278<slot>0, dbpath C:/dev/i121-dbs/<lane>-s<slot> (must not exist),
#           PostgreSQL database i121_s<slot>, harness ports 49<slot>1/49<slot>2. Two runs at once need two slots.
#
# The driver's own steps and verdict discipline are unchanged; its exit code is this script's, and is
# written to <outdir>/verdict.txt beside the driver's own log. 0 = crossed, 1 = FAIL, 2 = could not answer.
set -u
export MSYS_NO_PATHCONV=1
LANE="${1:?usage: retake-split-lane.sh <lane> <slot> <outdir>}"
SLOT="${2:?slot 0-9}"
OUT="${3:?outdir}"
case "$SLOT" in [0-9]) ;; *) echo "slot must be 0-9" >&2; exit 2 ;; esac
HERE="$(cd "$(dirname "$0")" && pwd)"
M2="$(cd "$HERE/../../m2" && pwd)"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

MPORT="278${SLOT}0"
DBP="C:/dev/i121-dbs/$LANE-s$SLOT"
PGDB="i121_s$SLOT"
HM="49${SLOT}1"
HP="49${SLOT}2"
export RETAKE_LANE="$LANE"
case "$LANE" in
  m2-core-admin-*)
    DRIVER="$M2/retake-core-admin.sh"
    export P66_MONGO_PORT="$MPORT" P66_REPLSET="i121s$SLOT" P66_DBPATH="$DBP" P66_PG_DB="$PGDB" P66_HARNESS_MONGO_PORT="$HM" P66_HARNESS_PG_PORT="$HP" ;;
  m2-hrm-branches-*)
    DRIVER="$M2/retake-hrm-branches.sh"
    export P66_MONGO_PORT="$MPORT" P66_REPLSET="i121s$SLOT" P66_DBPATH="$DBP" P66_PG_DB="$PGDB" P66_HARNESS_MONGO_PORT="$HM" P66_HARNESS_PG_PORT="$HP" ;;
  m2-core-manager-*)
    DRIVER="$M2/retake-core-manager.sh"
    export M2_CM_MONGO_PORT="$MPORT" M2_CM_REPLSET="i121s$SLOT" M2_CM_DBPATH="$DBP" M2_CM_PG_DB="$PGDB" M2_CM_HARNESS_MONGO_PORT="$HM" M2_CM_HARNESS_PG_PORT="$HP" ;;
  m2-tenancy-people-*)
    DRIVER="$M2/retake-tenancy-people.sh"
    export M2_TEN_MONGO_PORT="$MPORT" M2_TEN_DBPATH="$DBP" M2_TEN_PG_DB="$PGDB" M2_TEN_HARNESS_MONGO_PORT="$HM" M2_TEN_HARNESS_PG_PORT="$HP" ;;
  *) echo "not a split lane half: $LANE" >&2; exit 2 ;;
esac
{
  echo "lane $LANE, slot $SLOT: mongod $MPORT dbpath $DBP, PostgreSQL $PGDB, harness $HM/$HP"
  echo "driver $(basename "$DRIVER") at $(cd "$HERE" && git rev-parse HEAD)"
  echo "started $(date -u +%Y-%m-%dT%H:%M:%SZ)"
} > "$OUT/verdict.txt"
bash "$DRIVER" "$OUT" > "$OUT/retake.log" 2>&1
rc=$?
{
  echo "finished $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "RETAKE-EXIT-CODE: $rc"
} >> "$OUT/verdict.txt"
cat "$OUT/verdict.txt"
exit "$rc"
