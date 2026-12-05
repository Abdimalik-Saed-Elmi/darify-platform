#!/usr/bin/env bash
set -u
export MSYS_NO_PATHCONV=1
NAME="$1"; DBPATH="$2"; PGDB="$3"; shift 3
OUTBASE=C:/dev/t64c-out
API=C:/dev/t64c-wt/apps/api
export M2_MNT_MONGO_PORT=27461
export M2_MNT_HARNESS_MONGO_PORT=4815
export M2_MNT_HARNESS_PG_PORT=4816
export M2_MNT_DBPATH="$DBPATH"
export M2_MNT_PG_DB="$PGDB"
rm -rf "$DBPATH" "$OUTBASE/$NAME"
mkdir -p "$OUTBASE/$NAME"
echo "=================== $NAME  (db: $PGDB, dbpath: $DBPATH) ==================="
bash "$API/scripts/m2/retake-maintenance-suppliers.sh" "$OUTBASE/$NAME" "$@" > "$OUTBASE/$NAME/RETAKE.log" 2>&1
rc=$?
echo "RETAKE-EXIT-CODE[$NAME]=$rc"
grep -E "A/B comparator verdict|comparator run . exit code|report verdict PASS|FAIL and exit|stale class|UNDECLARED" "$OUTBASE/$NAME/RETAKE.log" | tail -8
exit $rc
