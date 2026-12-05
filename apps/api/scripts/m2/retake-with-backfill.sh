#!/usr/bin/env bash
# TICKET 78 - A LANE'S FROM-NOTHING RETAKE WITH AN OPTIONAL PLANT AND AN OPTIONAL BACKFILL, so that
# a comparator report with the backfill and one without it differ BY THE BACKFILL AND BY NOTHING
# ELSE. The control and the treatment are the same script with one flag changed; that is the point
# of it being one script.
#
# WHERE THE BACKFILL GOES, and why that place and no other. The port-66 driver's steps are
#   mongod replset dropdbs source | pgdb ddl lane ... serve compare
# `source` copies the lane's collections out of sukaan_b23_test into the lane's OWN mongod
# (m2_p66_<short>_src); `lane` loads PostgreSQL from that copy and makes the MongoDB side a document
# copy of it. So a plant and a backfill run on the SOURCE COPY, after `source` and before `pgdb`,
# are carried into BOTH compared sides by the loader - exactly as ticket 79's `plant` step is.
# Backfilling the MongoDB side alone would compare normalised MongoDB against ragged PostgreSQL and
# prove nothing.
#
# THE PLANT RUNS BEFORE THE AUDIT, and this order is load-bearing rather than tidy. Ticket 69's
# plant is a Unit whose `buildingId` KEY IS ABSENT, and `sukaan_b23_test` holds no such Unit, so
# `Unit.buildingId` is FULLY PRESENT in the audit of the unplanted copy and is NOT in the
# backfill's scope. Audit first and the backfill would leave the planted Unit ragged - the one
# document the whole F11 proof turns on. The audit is re-run here, against the lane's own copy as
# the plant left it, and the backfill reads that audit's output: the scope is measured, never
# spelled.
#
#   bash apps/api/scripts/m2/retake-with-backfill.sh <retake-wrapper.sh> <outdir> \
#        [--plant <script.mjs>] [--no-backfill]
#
# Every step's exit code is reported on its own line; the verdict is this script's exit code:
# 0 = crossed, 1 = a step answered FAIL, 2 = a step could not answer.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WRAPPER=""; OUT=""; PLANT=""; BACKFILL=1
while [ $# -gt 0 ]; do
  case "$1" in
    --plant) PLANT="$2"; shift 2 ;;
    --no-backfill) BACKFILL=0; shift ;;
    *) if [ -z "$WRAPPER" ]; then WRAPPER="$1"; elif [ -z "$OUT" ]; then OUT="$1"; fi; shift ;;
  esac
done
[ -n "$WRAPPER" ] && [ -n "$OUT" ] || { echo "usage: retake-with-backfill.sh <retake-wrapper.sh> <outdir> [--plant <script.mjs>] [--no-backfill]" >&2; exit 2; }
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"

: "${P66_MONGO_PORT:?set P66_MONGO_PORT so this arm owns its own mongod}"
SHORT="$(basename "$WRAPPER" | sed -E 's/^retake-//; s/\.sh$//')"
SRC_DB="m2_p66_$(printf '%s' "$SHORT" | tr '-' '_')_src"
LANE_URL="mongodb://127.0.0.1:$P66_MONGO_PORT"
say() { printf '%s\n' "$*" >&2; }

printf 'arm: lane=%s plant=%s backfill=%s src=%s on %s\n' "$SHORT" "${PLANT:-none}" "$BACKFILL" "$SRC_DB" "$LANE_URL" > "$OUT/t78-00-arm.txt"

bash "$HERE/$(basename "$WRAPPER")" "$OUT" mongod replset dropdbs source
rc=$?; say "STEP source: exit $rc"; echo "source exit $rc" >> "$OUT/t78-00-arm.txt"
[ "$rc" -eq 0 ] || exit "$rc"

if [ -n "$PLANT" ]; then
  # The plant writes M2_LANE_MONGO_SRC_DB on M2_LANE_MONGO_URI, which the wrapper exported; it
  # reads no M2_SOURCE_* variable and so cannot reach the shared fixture.
  M2_LANE_MONGO_URI="$LANE_URL" M2_LANE_MONGO_SRC_DB="$SRC_DB" \
    node "$HERE/$(basename "$PLANT")" > "$OUT/t78-01-plant.json" 2> "$OUT/t78-01-plant.err"
  rc=$?; say "STEP t78-plant: exit $rc"; echo "plant exit $rc" >> "$OUT/t78-00-arm.txt"
  [ "$rc" -eq 0 ] || { say "the plant did not land; see $OUT/t78-01-plant.err"; exit "$rc"; }
fi

# The audit runs in BOTH arms, planted or not, backfilled or not: the control's own audit is what
# says what the treatment's backfill had to normalise, and both are committed.
node "$HERE/audit-optional-scalars.mjs" "$LANE_URL" "$SRC_DB" "$OUT/t78-02-audit-before.json"
rc=$?; say "STEP t78-audit: exit $rc"; echo "audit exit $rc" >> "$OUT/t78-00-arm.txt"
[ "$rc" -eq 0 ] || exit 2

if [ "$BACKFILL" = "1" ]; then
  node "$HERE/backfill-optional-nulls.mjs" "$LANE_URL" "$SRC_DB" "$OUT/t78-02-audit-before.json" --dry-run "$OUT/t78-03-dry-run.json"
  rc=$?; say "STEP t78-dry-run: exit $rc"; echo "dry-run exit $rc" >> "$OUT/t78-00-arm.txt"
  [ "$rc" -eq 0 ] || exit "$rc"
  node "$HERE/backfill-optional-nulls.mjs" "$LANE_URL" "$SRC_DB" "$OUT/t78-02-audit-before.json" --apply "$OUT/t78-04-journal.json"
  rc=$?; say "STEP t78-apply: exit $rc"; echo "apply exit $rc" >> "$OUT/t78-00-arm.txt"
  [ "$rc" -eq 0 ] || exit "$rc"
  node "$HERE/audit-optional-scalars.mjs" "$LANE_URL" "$SRC_DB" "$OUT/t78-05-audit-after.json"
  rc=$?; say "STEP t78-audit-after: exit $rc"; echo "audit-after exit $rc" >> "$OUT/t78-00-arm.txt"
  [ "$rc" -eq 0 ] || exit 2
fi

bash "$HERE/$(basename "$WRAPPER")" "$OUT" pgdb ddl lane readback serve compare compare2 drift stop
rc=$?; say "STEP rest-of-lane: exit $rc"; echo "rest-of-lane exit $rc" >> "$OUT/t78-00-arm.txt"
exit "$rc"
