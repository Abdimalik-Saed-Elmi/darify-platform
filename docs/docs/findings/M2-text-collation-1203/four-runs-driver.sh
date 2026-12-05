#!/usr/bin/env bash
# Ticket 64 - the four lane runs that are the committed proof. Each FROM NOTHING, on this
# ticket's own resources: mongod 27432, dbpaths under C:/dev/t64-dbs, t64_* in sukaan-pg,
# harness 4795/4796. Sequential, so one set of ports serves all four.
#
#   control-main-code  origin/main's CODE (a separate worktree, its own node_modules), UNPLANTED,
#                      main's own expectations file. The control for ticket 58's tie class: does
#                      the tie still claim where no column collates "C"?
#   run-unplanted      this branch, UNPLANTED - the acceptance criterion's "lane 51 re-run with
#                      its 3 collation classes deleted, status- and content-clean"
#   run1, run2         this branch, PLANTED, twice from nothing - the brief's proof
set -u
export MSYS_NO_PATHCONV=1
OUTBASE=C:/dev/t64-wt/.m2out
export M2_MNT_MONGO_PORT=27432
export M2_MNT_HARNESS_MONGO_PORT=4795
export M2_MNT_HARNESS_PG_PORT=4796

run() {
  local name="$1" api="$2" dbpath="$3" pgdb="$4"; shift 4
  local steps="$*"
  rm -rf "$dbpath" "$OUTBASE/$name"
  mkdir -p "$OUTBASE/$name"
  export M2_MNT_DBPATH="$dbpath"
  export M2_MNT_PG_DB="$pgdb"
  echo "=================== $name  (code: $api, db: $pgdb) ==================="
  bash "$api/scripts/m2/retake-maintenance-suppliers.sh" "$OUTBASE/$name" $steps > "$OUTBASE/$name/RETAKE.log" 2>&1
  local rc=$?
  echo "RETAKE-EXIT-CODE[$name]=$rc"
  grep -E "A/B comparator verdict|comparator run . exit code|stale class" "$OUTBASE/$name/RETAKE.log" | tail -4
}

FIX=C:/dev/t64-wt/apps/api
MAIN=C:/dev/t64-main-wt/apps/api
ALL="mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift moneytables stop"
PLANTED="mongod replset dropdbs source plant pgdb ddl lane serve compare compare2 drift moneytables stop"

# main's code has no `plant` step and no overrides at all, so it is driven with the retake's own
# defaults for everything except what env it does read - which is nothing. Its resources are
# therefore the LANE'S defaults (27391 / C:/dev/m2-mnt-mongo / m2_maintenance_pg / 4791-4792),
# and this script must not touch those. Instead the control is run from a COPY of main's retake
# script with this ticket's resources patched in, written next to it.
MAINRETAKE="$MAIN/scripts/m2/retake-t64-control.sh"
sed -e 's|^MONGO_PORT=27391$|MONGO_PORT=27432|' \
    -e 's|^DBPATH="C:/dev/m2-mnt-mongo"$|DBPATH="C:/dev/t64-dbs/mainctl"|' \
    -e 's|^PG_DB=m2_maintenance_pg$|PG_DB=t64_mainctl_pg|' \
    -e 's|^HARNESS_MONGO_PORT=4791$|HARNESS_MONGO_PORT=4795|' \
    -e 's|^HARNESS_PG_PORT=4792$|HARNESS_PG_PORT=4796|' \
    "$MAIN/scripts/m2/retake-maintenance-suppliers.sh" > "$MAINRETAKE"
echo "--- the control script's patched resource lines (main's code, this ticket's resources) ---"
grep -nE "^MONGO_PORT=|^DBPATH=|^PG_DB=|^HARNESS_MONGO_PORT=|^HARNESS_PG_PORT=" "$MAINRETAKE"

rm -rf C:/dev/t64-dbs/mainctl "$OUTBASE/control-main-code"
mkdir -p "$OUTBASE/control-main-code"
echo "=================== control-main-code  (code: $MAIN, db: t64_mainctl_pg) ==================="
bash "$MAINRETAKE" "$OUTBASE/control-main-code" $ALL > "$OUTBASE/control-main-code/RETAKE.log" 2>&1
echo "RETAKE-EXIT-CODE[control-main-code]=$?"
grep -E "A/B comparator verdict|comparator run . exit code|stale class" "$OUTBASE/control-main-code/RETAKE.log" | tail -4

run run-unplanted "$FIX" C:/dev/t64-dbs/unpl t64_unpl_pg $ALL
run run1         "$FIX" C:/dev/t64-dbs/r1   t64_r1_pg   $PLANTED
run run2         "$FIX" C:/dev/t64-dbs/r2   t64_r2_pg   $PLANTED
echo "ALL FOUR RUNS DONE"
