#!/usr/bin/env bash
# Ticket 71 runner - THE financial-admin UNPARK (3 December 2026), and the amended gate's
# backward-compatibility boot on an unaffected lane. It calls retake-<lane>.sh with THIS worker's
# own resources and tees the driver's verdict lines and exit code into the outdir, exactly as
# run-port66-followup.sh does for the follow-up's block.
# Own resources: the 27391+ mongod block, harness ports 4871/4872, replset fap66, dbpath under
# C:/dev/fa-dbs (removed after the run), and PostgreSQL databases prefixed fa_unpark_ in sukaan-pg.
#
#   bash run-fa-unpark.sh <lane> boot <outdir>    mongod replset dropdbs source pgdb ddl lane readback serve stop
#   bash run-fa-unpark.sh <lane> full <outdir> [step ...]   the wrapper's default steps (or the ones given)
#
# The exit code is the driver's: 0 crossed, 1 FAIL, 2 cannot answer.
set -u
LANE="${1:?lane}"; MODE="${2:?boot|full}"; OUT="${3:?outdir}"; shift 3
HERE="$(cd "$(dirname "$0")" && pwd)"
DBS="$(printf '%s' "$LANE" | tr '-' '_')"
export P66_MONGO_PORT="${P66_MONGO_PORT:-27391}" P66_REPLSET="${P66_REPLSET:-fap66}"
export P66_HARNESS_MONGO_PORT="${P66_HARNESS_MONGO_PORT:-4871}" P66_HARNESS_PG_PORT="${P66_HARNESS_PG_PORT:-4872}"
export P66_DBPATH="C:/dev/fa-dbs/fa-unpark-$LANE-mongo"
export P66_PG_DB="fa_unpark_${DBS}_pg"
mkdir -p "$OUT" C:/dev/fa-dbs
if [ "$MODE" = boot ]; then STEPS="mongod replset dropdbs source pgdb ddl lane readback serve stop"; LOG="$OUT/boot-retake.log"; KEY=BOOT-EXIT-CODE
else STEPS="$*"; LOG="$OUT/retake-verdict.log"; KEY=RETAKE-EXIT-CODE; fi
{
  echo "lane $LANE, mode $MODE, at $(git -C "$HERE" rev-parse --short HEAD), $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "bash apps/api/scripts/m2/retake-$LANE.sh <outdir> ${STEPS:-(default steps)}   (dbpath $P66_DBPATH, mongod $P66_MONGO_PORT, harness $P66_HARNESS_MONGO_PORT/$P66_HARNESS_PG_PORT, pg $P66_PG_DB)"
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
