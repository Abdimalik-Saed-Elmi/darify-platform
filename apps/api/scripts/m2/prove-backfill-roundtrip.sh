#!/usr/bin/env bash
# TICKET 78 - THE STANDALONE PROOF: take a lane copy of the fixture, then dry-run, apply, apply
# again, measure, reverse, and measure again - with EVERY EXIT CODE CAPTURED ON ITS OWN LINE into
# exit-codes.txt. A transcribed exit code is not an exit code; this file is the channel.
#
# The six things it proves, each by a command's own exit code and a committed JSON report:
#   1 the lane copy reproduces the committed audit's 247 sites exactly      audit exit 0 + compare
#   2 the dry-run writes NOTHING                                            sha256 identical
#   3 the apply writes exactly the audited count, per field                 backfill exit 0
#   4 a SECOND apply writes 0                                               backfill exit 0, 0 writes
#   5 the backfill touched only the collections it claims                   compare exit 0
#   6 the down script restores the before-state BYTE-IDENTICALLY            85 of 85 sha256 equal
#
# It READS the shared fixture to take its copy and WRITES only its own database. The backfill's own
# positive refusal (port 27017, `sukaan_b23_test`) is the guard, not this script's good intentions.
#
#   bash apps/api/scripts/m2/prove-backfill-roundtrip.sh <outdir> <lane-mongo-url> <lane-db>
#
# Verdict is this script's exit code: 0 all six crossed, 1 one did not, 2 a step could not answer.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: prove-backfill-roundtrip.sh <outdir> <lane-mongo-url> <lane-db>}"
URL="${2:?lane mongo url}"
DB="${3:?lane db}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
EX="$OUT/exit-codes.txt"
: > "$EX"
bad=0
run() { # run <name> <expected-exit> <cmd...>
  local name="$1" want="$2"; shift 2
  "$@"; local rc=$?
  printf '%-44s exit %s (expected %s)%s\n' "$name" "$rc" "$want" "$([ "$rc" = "$want" ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
  [ "$rc" = "$want" ] || bad=$((bad+1))
  return 0
}

COLLS="$(node "$HERE/list-source-collections.mjs")"
run "00 take the lane copy" 0 env M2_LANE_MONGO_URI="$URL" M2_LANE_MONGO_SRC_DB="$DB" node "$HERE/copy-source-collections.mjs" $COLLS
run "01 audit the lane copy" 0 node "$HERE/audit-optional-scalars.mjs" "$URL" "$DB" "$OUT/01-audit-before.json"
run "02 sha256 before" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/02-sha-before.json"
run "03 dry run" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/01-audit-before.json" --dry-run "$OUT/03-dry-run.json"
# The dry-run neutrality check compares against a journal that claims NO collection, so any moved
# sha256 at all is an unclaimed change and the comparator exits 1.
printf '{"sites":[]}
' > "$OUT/05-claims-nothing.json"
run "04 sha256 after the dry run" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/04-sha-after-dry-run.json"
run "05 the dry run wrote nothing" 0 node "$HERE/compare-collection-sha256.mjs" "$OUT/02-sha-before.json" "$OUT/04-sha-after-dry-run.json" "$OUT/05-claims-nothing.json" "$OUT/05-dry-run-wrote-nothing.json"
run "06 apply" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/01-audit-before.json" --apply "$OUT/06-journal-run1.json"
run "07 apply again (idempotency)" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/01-audit-before.json" --apply "$OUT/07-journal-run2.json"
run "08 audit after" 0 node "$HERE/audit-optional-scalars.mjs" "$URL" "$DB" "$OUT/08-audit-after.json"
run "09 sha256 after" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/09-sha-after.json"
run "10 only the claimed collections changed" 0 node "$HERE/compare-collection-sha256.mjs" "$OUT/02-sha-before.json" "$OUT/09-sha-after.json" "$OUT/06-journal-run1.json" "$OUT/10-untouched-verdict.json"
run "11 filter arms after" 0 node "$HERE/probe-filter-arms-under-backfill.mjs" "$URL" "$DB" after-backfill "$OUT/11-arms-after.json"
run "12 down" 0 node "$HERE/backfill-optional-nulls-down.mjs" "$URL" "$DB" "$OUT/06-journal-run1.json" "$OUT/12-down.json"
run "13 sha256 after down" 0 node "$HERE/sha256-collections.mjs" "$URL" "$DB" "$OUT/13-sha-after-down.json"
run "14 audit after down" 0 node "$HERE/audit-optional-scalars.mjs" "$URL" "$DB" "$OUT/14-audit-after-down.json"
run "15 filter arms before" 0 node "$HERE/probe-filter-arms-under-backfill.mjs" "$URL" "$DB" before-backfill "$OUT/15-arms-before.json"

# The judgements a JSON reporter cannot make for itself, each its own exit code.
node "$HERE/judge-backfill-roundtrip.mjs" "$OUT" >> "$EX" 2> "$OUT/16-judge.err"
rc=$?
printf '%-44s exit %s (expected 0)%s\n' "16 the round-trip judge" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

cat "$EX" >&2
if [ "$bad" -gt 0 ]; then echo "PROVE-BACKFILL-ROUNDTRIP FAIL: $bad step(s) did not answer as expected" >&2; exit 1; fi
echo "PROVE-BACKFILL-ROUNDTRIP PASS: every step answered as expected" >&2
exit 0
