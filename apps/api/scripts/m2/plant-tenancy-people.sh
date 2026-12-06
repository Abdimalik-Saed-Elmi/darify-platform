#!/usr/bin/env bash
# M2 lane `m2-tenancy-people` - THE PLANT, ON THE SIDE OF THE CLAIM (plant-core-manager.sh's method,
# this lane's database and table).
#
# The claim is "THESE TWO DATABASES ANSWER THE SAME", so the plant changes a value IN POSTGRESQL, not
# in the comparator. It then:
#   1. ASSERTS THE PLANT LANDED: the value read back differs, and unit_type's in-PostgreSQL checksum MOVED;
#   2. runs the lane's comparator (retake-tenancy-people.sh's `compare` step against the harness that
#      is already serving) and requires EXIT 1 with the report saying FAIL, and requires the report to
#      NAME the planted pointer (`name`) on the unit-type routes;
#   3. REVERTS, requires the checksum back to EXACTLY the pre-plant value, and requires exit 0 / PASS again.
#
# No verdict is read through a pipe: every exit code is captured into a variable on its own line.
#
# Usage: bash apps/api/scripts/m2/plant-tenancy-people.sh <outdir> <unit_type legacy_id>
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: plant-tenancy-people.sh <outdir> <unit_type legacy_id>}"
LEGACY="${2:?usage: plant-tenancy-people.sh <outdir> <unit_type legacy_id>}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
# #121: m2-tenancy-people is split; the planted UnitType is read by the module half's unit-type routes.
export RETAKE_LANE="${RETAKE_LANE:-m2-tenancy-people-module}"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=m2_tenancy_pg

say() { printf '%s\n' "$*" >&2; }
fail() { say "M2-PLANT-FAIL: $*"; exit 1; }
cannot() { say "M2-PLANT-CANNOT-ANSWER: $*"; exit 2; }
psq() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }
sumq() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c \
  "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM unit_type t) s"; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

# -- 0. the clean state, recorded BEFORE anything is touched --------------------------
BEFORE=$(psq "SELECT name FROM unit_type WHERE legacy_id = '$LEGACY'")
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read unit_type $LEGACY (exit $rc)"
[ -n "$BEFORE" ] || cannot "no unit_type row has legacy_id = $LEGACY"
SUM_BEFORE=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read the unit_type checksum (exit $rc)"
say "clean: unit_type $LEGACY name = $BEFORE ; unit_type checksum = $SUM_BEFORE"
printf 'legacy_id=%s\nname=%s\nunit_type_checksum=%s\n' "$LEGACY" "$BEFORE" "$SUM_BEFORE" > "$OUT/plant-00-clean.txt"

# -- 1. plant, and ASSERT IT LANDED ---------------------------------------------------
psq "UPDATE unit_type SET name = name || ' PLANTED' WHERE legacy_id = '$LEGACY'" > /dev/null
rc=$?
[ "$rc" -eq 0 ] || fail "the plant UPDATE failed (exit $rc)"
READBACK=$(psq "SELECT name FROM unit_type WHERE legacy_id = '$LEGACY'")
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the planted value back (exit $rc)"
[ "$READBACK" != "$BEFORE" ] || fail "THE PLANT DID NOT LAND: name still reads $READBACK"
SUM_PLANTED=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the checksum after the plant (exit $rc)"
[ "$SUM_PLANTED" != "$SUM_BEFORE" ] || fail "THE PLANT DID NOT LAND: the unit_type checksum did not move"
say "PLANT LANDED: name '$BEFORE' -> '$READBACK' ; checksum $SUM_BEFORE -> $SUM_PLANTED"
printf 'name=%s\nunit_type_checksum=%s\n' "$READBACK" "$SUM_PLANTED" > "$OUT/plant-01-planted.txt"

revert() { psq "UPDATE unit_type SET name = \$q\$$BEFORE\$q\$ WHERE legacy_id = '$LEGACY'" > /dev/null; }

# -- 2. the comparator must go RED (exit 1, report FAIL), and must name the pointer ----
bash "$HERE/retake-tenancy-people.sh" "$OUT/planted" compare > "$OUT/plant-02-comparator.log" 2>&1
prc=$?
say "comparator with the plant in place: exit $prc"
printf 'exit=%s\n' "$prc" > "$OUT/plant-02-exit.txt"
if [ "$prc" -ne 1 ]; then
  revert
  [ "$prc" -eq 0 ] && fail "THE PLANT DID NOT REDDEN THE COMPARATOR (exit 0): it is not watching this field"
  cannot "the planted run could not answer (exit $prc); see $OUT/plant-02-comparator.log"
fi
node -e '
const fs = require("fs");
const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const hits = r.differences.filter((d) => /\/name$/.test(d.pointer) && /unit-types/.test(d.key));
console.log("report verdict=" + r.verdict);
console.log("differences naming /name on a unit-types route: " + hits.length);
for (const x of [...new Set(hits.map((d) => d.key.split(" | ")[0]))]) console.log("  route " + x);
for (const d of hits.slice(0, 6)) console.log("  " + d.key + "  left=" + JSON.stringify(d.left) + " right=" + JSON.stringify(d.right));
process.exit(r.verdict === "FAIL" && hits.length > 0 ? 0 : 1);
' "$(winpath "$OUT/planted/comparator-report-run1.json")" > "$OUT/plant-03-pointers.txt" 2>&1
rc=$?
cat "$OUT/plant-03-pointers.txt" >&2
if [ "$rc" -ne 0 ]; then revert; fail "the comparator went red but its report did not say FAIL naming the planted /name pointer"; fi

# -- 3. revert, and ASSERT THE REVERT LANDED ------------------------------------------
revert
rc=$?
[ "$rc" -eq 0 ] || fail "the revert UPDATE failed (exit $rc)"
SUM_AFTER=$(sumq)
rc=$?
[ "$rc" -eq 0 ] || fail "could not read the checksum after the revert (exit $rc)"
[ "$SUM_AFTER" = "$SUM_BEFORE" ] || fail "THE REVERT DID NOT LAND: checksum is $SUM_AFTER and the clean value was $SUM_BEFORE"
say "REVERT LANDED: the unit_type checksum is back to $SUM_AFTER"
printf 'unit_type_checksum=%s\n' "$SUM_AFTER" > "$OUT/plant-04-reverted.txt"

# -- 4. the clean verdict must come back ----------------------------------------------
bash "$HERE/retake-tenancy-people.sh" "$OUT/reverted" compare > "$OUT/plant-05-comparator.log" 2>&1
rc=$?
say "comparator after the revert: exit $rc"
printf 'exit=%s\n' "$rc" > "$OUT/plant-05-exit.txt"
[ "$rc" -eq 0 ] || fail "the clean verdict did NOT come back after the revert (exit $rc); see $OUT/plant-05-comparator.log"

say ""
say "M2-PLANT-PASS: planted in PostgreSQL, asserted landed by value AND checksum, the comparator exited 1"
say "with a FAIL report naming /name on the unit-type routes, and exit 0 / PASS returned on revert."
exit 0
