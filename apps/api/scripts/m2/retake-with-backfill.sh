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
API_DIR="$(cd "$HERE/../.." && pwd)"
SRC_DB="m2_p66_$(printf '%s' "$SHORT" | tr '-' '_')_src"
LANE_URL="mongodb://127.0.0.1:$P66_MONGO_PORT"
say() { printf '%s\n' "$*" >&2; }

# WHICH CODE THIS ARM RAN, written down rather than left to prose. The review's finding 3: arms C
# and D differ ONLY by the F16 fix, and that bit existed nowhere in the committed evidence - a
# reader could not tell arm C from "arm D that failed for another reason". So the arm records the
# commit, whether the tree was dirty, and the sha256 AND git blob id of the files whose contents
# decide the difference. `git hash-object` on the WORKING file, never a timestamp and never
# `git status`: an mtime moves without content changing, and a same-length edit leaves status
# silent.
{
  printf 'arm: lane=%s plant=%s backfill=%s src=%s on %s\n' "$SHORT" "${PLANT:-none}" "$BACKFILL" "$SRC_DB" "$LANE_URL"
  printf 'HEAD=%s\n' "$(git -C "$HERE" rev-parse HEAD 2>/dev/null || echo UNKNOWN)"
  printf 'HEAD-subject=%s\n' "$(git -C "$HERE" log -1 --format=%s 2>/dev/null || echo UNKNOWN)"
  printf 'working-tree-dirty=%s\n' "$(if [ -n "$(git -C "$HERE" status --porcelain 2>/dev/null)" ]; then echo yes; else echo no; fi)"
  for f in src/utils/mongo-filters.ts scripts/m2/backfill-optional-nulls.mjs scripts/m2/audit-optional-scalars.mjs; do
    printf '%s sha256=%s working-blob=%s HEAD-blob=%s\n' "$f" \
      "$(node -e "const c=require('crypto'),fs=require('fs');process.stdout.write(c.createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex'))" "$API_DIR/$f" 2>/dev/null || echo UNREADABLE)" \
      "$(git -C "$HERE" hash-object "$API_DIR/$f" 2>/dev/null || echo UNKNOWN)" \
      "$(git -C "$HERE" rev-parse "HEAD:apps/api/$f" 2>/dev/null || echo UNKNOWN)"
  done
  printf 'notTrue carries a null arm on MongoDB (the F16 fix is IN this arm): %s\n' \
    "$(if grep -qF '{ [field]: false }, { [field]: null }, { [field]: { isSet: false } }' "$API_DIR/src/utils/mongo-filters.ts" 2>/dev/null; then echo YES; else echo NO; fi)"
} > "$OUT/t78-00-arm.txt"

# This driver backfills the copy itself, below, and its control arms run on a ragged copy on
# purpose - so the shared driver's fixture-state gate REPORTS here instead of enforcing. The
# exemption is named rather than silent, and the step still runs and still writes its report.
export P66_FIXTURE_GATE=report
bash "$HERE/$(basename "$WRAPPER")" "$OUT" mongod replset dropdbs source
rc=$?; say "STEP source: exit $rc"; echo "source exit $rc" >> "$OUT/t78-00-arm.txt"
[ "$rc" -eq 0 ] || exit "$rc"

# THE FIXTURE-STATE GATE on the lane's own copy of the source. The owner's ruling: the normalised
# state is a GATE, not a memory. It is REPORTED here rather than enforced, because this driver's
# whole job is to run arms with and without the backfill - an arm that has not backfilled yet is
# SUPPOSED to be red. The enforcement point for a lane that is not a ticket-78 arm is
# retake-port66-lane.sh's own `source` step.
node "$HERE/gate-fixture-normalised.mjs" "$LANE_URL" "$SRC_DB" "--report=$OUT/t78-01-fixture-gate-at-source.json" > /dev/null 2>&1
rc=$?; say "STEP t78-fixture-gate (reported, not enforced, in this driver): exit $rc"; echo "fixture-gate-at-source exit $rc" >> "$OUT/t78-00-arm.txt"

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
