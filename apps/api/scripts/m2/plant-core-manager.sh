#!/usr/bin/env bash
# M2 worker `m2-core-manager` - THE PLANT, ON THE SIDE OF THE CLAIM.
#
# The claim the comparator makes is "THESE TWO DATABASES ANSWER THE SAME". So the plant changes a
# value IN A DATABASE, not in the comparator: a comparator-side plant would only prove the
# comparator can print a difference, which nobody doubted. It then:
#
#   1. ASSERTS THE PLANT LANDED, by reading the value back out of PostgreSQL and by reading the
#      table's checksum back and requiring it to have MOVED. Until that is proved, a red run would
#      not be evidence of anything - it could be red for some other reason entirely.
#   2. runs the comparator and requires it to go RED, and requires the report to name the planted
#      pointer on the routes that read that row. A plant that reddens the run without naming the
#      field would be a weaker result than it looks.
#   3. REVERTS, asserts the revert landed by requiring the checksum to come back to EXACTLY the
#      pre-plant value, and runs the comparator again, requiring the clean verdict to return.
#
# No verdict is read through a pipe: every exit code is captured into a variable on its own line.
#
# Usage: bash apps/api/scripts/m2/plant-core-manager.sh <outdir> <unit legacy_id>
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: plant-core-manager.sh <outdir> <unit legacy_id>}"
LEGACY="${2:?usage: plant-core-manager.sh <outdir> <unit legacy_id>}"
mkdir -p "$OUT"

# #121: m2-core-manager is split; the planted Unit is read by the module half's /units routes.
export AB_LANE="${AB_LANE:-m2-core-manager-module}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_core_manager_pg}"

say() { printf '%s\n' "$*" >&2; }
fail() { say "M2-PLANT-FAIL: $*"; exit 1; }
cannot() { say "M2-PLANT-CANNOT-ANSWER: $*"; exit 2; }
psq() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }
sumq() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c \
  "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM unit t) s"; }

# -- 0. the clean state, recorded BEFORE anything is touched --------------------------
BEFORE=$(psq "SELECT monthly_rent FROM unit WHERE legacy_id = '$LEGACY'")
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read unit $LEGACY (exit $rc)"
[ -n "$BEFORE" ] || cannot "no unit row has legacy_id = $LEGACY"
SUM_BEFORE=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read the unit table's checksum (exit $rc)"
say "clean: unit $LEGACY monthly_rent = $BEFORE ; unit table checksum = $SUM_BEFORE"
printf 'legacy_id=%s\nmonthly_rent=%s\nunit_checksum=%s\n' "$LEGACY" "$BEFORE" "$SUM_BEFORE" > "$OUT/plant-00-clean.txt"

# -- 1. plant, and ASSERT IT LANDED ---------------------------------------------------
PLANTED=$(psq "UPDATE unit SET monthly_rent = monthly_rent + 0.01 WHERE legacy_id = '$LEGACY' RETURNING monthly_rent")
rc=$?
[ "$rc" -eq 0 ] || fail "the plant UPDATE failed (exit $rc)"
READBACK=$(psq "SELECT monthly_rent FROM unit WHERE legacy_id = '$LEGACY'")
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the planted value back (exit $rc)"
[ "$READBACK" != "$BEFORE" ] || fail "THE PLANT DID NOT LAND: monthly_rent still reads $READBACK"
SUM_PLANTED=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the checksum after the plant (exit $rc)"
[ "$SUM_PLANTED" != "$SUM_BEFORE" ] || fail "THE PLANT DID NOT LAND: the unit table's checksum did not move"
say "PLANT LANDED: monthly_rent $BEFORE -> $READBACK ; checksum $SUM_BEFORE -> $SUM_PLANTED"
printf 'monthly_rent=%s\nunit_checksum=%s\n' "$READBACK" "$SUM_PLANTED" > "$OUT/plant-01-planted.txt"

# -- 2. the comparator must go RED, and must name the pointer -------------------------
bash "$HERE/run-comparator-core-manager.sh" "$OUT/planted" > "$OUT/plant-02-comparator.log" 2>&1
rc=$?
say "comparator with the plant in place: exit $rc"
printf 'exit=%s\n' "$rc" > "$OUT/plant-02-exit.txt"
if [ "$rc" -eq 0 ]; then
  say "THE PLANT DID NOT REDDEN THE COMPARATOR, which means the comparator is not watching this field."
  psq "UPDATE unit SET monthly_rent = $BEFORE WHERE legacy_id = '$LEGACY'" > /dev/null 2>&1
  exit 1
fi

node -e '
const fs = require("fs");
const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const hits = r.differences.filter((d) => /monthlyRent/.test(d.pointer));
console.log("verdict=" + r.verdict);
console.log("differences naming monthlyRent: " + hits.length);
const routes = [...new Set(hits.map((d) => d.key.split(" | ")[0]))];
for (const x of routes) console.log("  route " + x);
for (const d of hits.slice(0, 6)) console.log("  " + d.key + "  left=" + JSON.stringify(d.left) + " right=" + JSON.stringify(d.right) + (d.money ? "  MONEY=" + d.money : ""));
process.exit(hits.length > 0 ? 0 : 1);
' "$OUT/planted/comparator-report.json" > "$OUT/plant-03-pointers.txt" 2>&1
rc=$?
cat "$OUT/plant-03-pointers.txt" >&2
[ "$rc" -eq 0 ] || fail "the comparator went red but NAMED NO monthlyRent POINTER, so what it reddened on is not established"

# -- 3. revert, and ASSERT THE REVERT LANDED ------------------------------------------
psq "UPDATE unit SET monthly_rent = $BEFORE WHERE legacy_id = '$LEGACY'" > /dev/null
rc=$?
[ "$rc" -eq 0 ] || fail "the revert UPDATE failed (exit $rc)"
SUM_AFTER=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the checksum after the revert (exit $rc)"
[ "$SUM_AFTER" = "$SUM_BEFORE" ] || fail "THE REVERT DID NOT LAND: checksum is $SUM_AFTER and the clean value was $SUM_BEFORE"
say "REVERT LANDED: the unit table's checksum is back to $SUM_AFTER"
printf 'unit_checksum=%s\n' "$SUM_AFTER" > "$OUT/plant-04-reverted.txt"

# -- 4. the clean verdict must come back ----------------------------------------------
bash "$HERE/run-comparator-core-manager.sh" "$OUT/reverted" > "$OUT/plant-05-comparator.log" 2>&1
rc=$?
say "comparator after the revert: exit $rc"
printf 'exit=%s\n' "$rc" > "$OUT/plant-05-exit.txt"
[ "$rc" -eq 0 ] || fail "the clean verdict did NOT come back after the revert (exit $rc); see $OUT/plant-05-comparator.log"

say ""
say "M2-PLANT-PASS: the plant went into the DATABASE, was asserted landed by value AND by checksum,"
say "reddened the comparator by the monthlyRent pointer, and the clean verdict returned on revert."
exit 0
