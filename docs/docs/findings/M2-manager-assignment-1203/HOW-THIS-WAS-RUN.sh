#!/usr/bin/env bash
# Ticket 73 - the two FROM-NOTHING core-manager retakes that measure the fix, on resources no other
# lane or worker holds. Run from the repo root of the worktree.
#
#   bash docs/docs/findings/M2-manager-assignment-1203/HOW-THIS-WAS-RUN.sh <run1|run2>
#
# THE VERDICT IS retake-core-manager.sh's EXIT CODE, captured into a variable on its own line and
# written to the run's own RETAKE-EXIT-CODE file. Nothing here is read out of prose.
set -u
export MSYS_NO_PATHCONV=1

WHICH="${1:?usage: HOW-THIS-WAS-RUN.sh <run1|run2>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
OUT="$HERE/retake/$WHICH"

case "$WHICH" in
  run1)
    export M2_CM_MONGO_PORT=27401 M2_CM_REPLSET=asg73a M2_CM_DBPATH=C:/dev/asg-dbs/r1-mongo
    export M2_CM_MONGO_DB=asg_core_manager_mongo_r1 M2_CM_PG_DB=asg_core_manager_pg_r1
    export M2_CM_HARNESS_MONGO_PORT=4881 M2_CM_HARNESS_PG_PORT=4882
    ;;
  run2)
    export M2_CM_MONGO_PORT=27402 M2_CM_REPLSET=asg73b M2_CM_DBPATH=C:/dev/asg-dbs/r2-mongo
    export M2_CM_MONGO_DB=asg_core_manager_mongo_r2 M2_CM_PG_DB=asg_core_manager_pg_r2
    export M2_CM_HARNESS_MONGO_PORT=4883 M2_CM_HARNESS_PG_PORT=4884
    ;;
  *) echo "unknown run: $WHICH" >&2; exit 2 ;;
esac

mkdir -p "$OUT"
printf 'lane core-manager (ticket 73, %s), mode full, at %s, %s\n' \
  "$WHICH" "$(cd "$ROOT" && git rev-parse --short HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  > "$OUT/retake-verdict.log"
printf 'mongod %s replset %s dbpath %s | mongo db %s | pg db %s | harness %s/%s\n\n' \
  "$M2_CM_MONGO_PORT" "$M2_CM_REPLSET" "$M2_CM_DBPATH" "$M2_CM_MONGO_DB" "$M2_CM_PG_DB" \
  "$M2_CM_HARNESS_MONGO_PORT" "$M2_CM_HARNESS_PG_PORT" >> "$OUT/retake-verdict.log"

bash "$ROOT/apps/api/scripts/m2/retake-core-manager.sh" "$OUT" >> "$OUT/retake-verdict.log" 2>&1
rc=$?
printf '\nRETAKE-EXIT-CODE %s\n' "$rc" | tee -a "$OUT/retake-verdict.log"
printf '%s\n' "$rc" > "$OUT/RETAKE-EXIT-CODE"
exit "$rc"
