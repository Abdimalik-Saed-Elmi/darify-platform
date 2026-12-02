#!/usr/bin/env bash
# Ticket 66 FOLLOW-UP runner. It calls retake-<lane>.sh with this worker's own resources and tees the
# driver's verdict lines and its exit code into the outdir (follow-up contract point 2).
# Own resources: the 27461+ mongod block, harness ports 4861/4862, replset m2p66b, and dbpath
# C:/dev/m2-p66b-<lane>-mongo, which is removed after the run (disk hygiene).
#
#   bash run-port66-followup.sh <lane> boot <outdir>    mongod replset dropdbs source pgdb ddl lane serve stop
#   bash run-port66-followup.sh <lane> full <outdir> [step ...]   the wrapper's default steps (or the ones given)
#
# The exit code is the driver's: 0 crossed, 1 FAIL, 2 cannot answer.
set -u
LANE="${1:?lane}"; MODE="${2:?boot|full}"; OUT="${3:?outdir}"; shift 3
HERE="$(cd "$(dirname "$0")" && pwd)"
export P66_MONGO_PORT="${P66_MONGO_PORT:-27461}" P66_REPLSET="${P66_REPLSET:-m2p66b}"
export P66_HARNESS_MONGO_PORT="${P66_HARNESS_MONGO_PORT:-4861}" P66_HARNESS_PG_PORT="${P66_HARNESS_PG_PORT:-4862}"
export P66_DBPATH="C:/dev/m2-p66b-$LANE-mongo"
BOOT_STEPS="mongod replset dropdbs source pgdb ddl lane serve stop"
if [ "$LANE" = core-manager ]; then
  # retake-core-manager.sh predates the port66 driver: its own M2_CM_* names and steps (no source/lane step).
  export M2_CM_MONGO_PORT="$P66_MONGO_PORT" M2_CM_REPLSET="$P66_REPLSET" M2_CM_DBPATH="$P66_DBPATH" \
    M2_CM_HARNESS_MONGO_PORT="$P66_HARNESS_MONGO_PORT" M2_CM_HARNESS_PG_PORT="$P66_HARNESS_PG_PORT" \
    M2_CM_MONGO_DB=m2_p66b_core_manager_mongo M2_CM_PG_DB=m2_p66b_core_manager_pg
  BOOT_STEPS="mongod replset pgdb ddl migrate serve stop"
fi
mkdir -p "$OUT"
if [ "$MODE" = boot ]; then STEPS="$BOOT_STEPS"; LOG="$OUT/boot-retake.log"; KEY=BOOT-EXIT-CODE
else STEPS="$*"; LOG="$OUT/retake-verdict.log"; KEY=RETAKE-EXIT-CODE; fi
{
  echo "lane $LANE, mode $MODE, at $(git -C "$HERE" rev-parse --short HEAD), $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "bash apps/api/scripts/m2/retake-$LANE.sh <outdir> ${STEPS:-(default steps)}   (dbpath $P66_DBPATH, mongod $P66_MONGO_PORT, harness $P66_HARNESS_MONGO_PORT/$P66_HARNESS_PG_PORT)"
  echo
} > "$LOG"
# shellcheck disable=SC2086
bash "$HERE/retake-$LANE.sh" "$OUT" $STEPS 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
echo "$KEY $rc" | tee -a "$LOG"
# A driver that exits early (FAIL / CANNOT-ANSWER) skips its stop step: run it, then give the disk back.
if (exec 3<>/dev/tcp/127.0.0.1/$P66_MONGO_PORT) 2>/dev/null; then
  echo "driver exited before stop; running its stop step" | tee -a "$LOG"
  bash "$HERE/retake-$LANE.sh" "$OUT" stop 2>&1 | tee -a "$LOG"
fi
if (exec 3<>/dev/tcp/127.0.0.1/$P66_MONGO_PORT) 2>/dev/null; then
  echo "lane mongod still listening on $P66_MONGO_PORT; dbpath kept" | tee -a "$LOG"
else
  rm -rf "$P66_DBPATH" && echo "dbpath $P66_DBPATH removed" | tee -a "$LOG"
fi
exit "$rc"
