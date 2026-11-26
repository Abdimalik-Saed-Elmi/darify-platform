#!/usr/bin/env bash
# M2 (worker `m2-hrm-branches`) - THE PLANT, IN THE DATABASE AND NEVER IN THE COMPARATOR.
#
# Taken from plant-accounting.sh and generalised over table and column, because this lane plants
# three different things and one script per plant is three copies of the same assertions:
#
#   a money COLUMN            M2_PLANT_TABLE=payroll_line M2_PLANT_COLUMN=net_salary
#   the field a total is      M2_PLANT_TABLE=allowance    M2_PLANT_COLUMN=amount
#   computed FROM
#   money INSIDE A JSON VALUE M2_PLANT_TABLE=payslip M2_PLANT_COLUMN=allowance_breakdown
#                             M2_PLANT_JSON_PATH='{0,amount}'
#
# The row is named by its legacy_id (M2_PLANT_LEGACY_ID), so the same MongoDB id names the same
# record on both sides.
#
# EVERY STEP IS ASSERTED TWICE, and a plant that did not land is exit 1, not a quiet no-op:
#   plant   the value reads back changed  AND the TABLE checksum moved
#   revert  the value reads back restored AND the TABLE checksum is EXACTLY the clean one
# The checksum is computed INSIDE PostgreSQL, over to_jsonb(row)::text of every row of the table.
#
#   bash scripts/m2/plant-hrm-branches.sh <outdir> plant|revert|show
#
# Exit 0 = the step landed, asserted both ways; 1 = it did not; 2 = it could not answer.
set -u
export MSYS_NO_PATHCONV=1

OUT="${1:?usage: plant-hrm-branches.sh <outdir> plant|revert|show}"
ACTION="${2:?usage: plant-hrm-branches.sh <outdir> plant|revert|show}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_hrm_branches_pg}"
TABLE="${M2_PLANT_TABLE:?M2_PLANT_TABLE must name the table}"
COLUMN="${M2_PLANT_COLUMN:?M2_PLANT_COLUMN must name the column}"
LEGACY_ID="${M2_PLANT_LEGACY_ID:?M2_PLANT_LEGACY_ID must name the row by its legacy_id}"
JSON_PATH="${M2_PLANT_JSON_PATH:-}"
DELTA="${M2_PLANT_DELTA:-0.01}"

case "$TABLE$COLUMN" in *[!a-z_]*) printf '%s\n' "PLANT-CANNOT-ANSWER: table and column must be plain snake_case names" >&2; exit 2 ;; esac

say() { printf '%s\n' "$*" >&2; }
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }

if [ -n "$JSON_PATH" ]; then
  WHAT="$TABLE.$COLUMN#>>$JSON_PATH"
  read_back() { q "SELECT \"$COLUMN\" #>> '$JSON_PATH' FROM \"$TABLE\" WHERE legacy_id = '$LEGACY_ID'" | tr -d '[:space:]'; }
  write() { q "UPDATE \"$TABLE\" SET \"$COLUMN\" = jsonb_set(\"$COLUMN\", '$JSON_PATH', '$1'::jsonb) WHERE legacy_id = '$LEGACY_ID'" > /dev/null; }
else
  WHAT="$TABLE.$COLUMN"
  read_back() { q "SELECT \"$COLUMN\" FROM \"$TABLE\" WHERE legacy_id = '$LEGACY_ID'" | tr -d '[:space:]'; }
  write() { q "UPDATE \"$TABLE\" SET \"$COLUMN\" = $1 WHERE legacy_id = '$LEGACY_ID'" > /dev/null; }
fi
checksum() {
  q "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM \"$TABLE\" t) s" | tr -d '[:space:]'
}

case "$ACTION" in
  show)
    say "$WHAT legacy_id=$LEGACY_ID value=$(read_back) ${TABLE}_checksum=$(checksum)"
    exit 0
    ;;
  plant)
    before="$(read_back)"
    [ -n "$before" ] || { say "PLANT-CANNOT-ANSWER: no $TABLE row carries legacy_id $LEGACY_ID, or $WHAT is null there"; exit 2; }
    if [ -f "$OUT/plant-clean-value.txt" ]; then
      say "PLANT-CANNOT-ANSWER: $OUT/plant-clean-value.txt already exists - a plant is already on record here and was not reverted"
      exit 2
    fi
    printf '%s' "$before" > "$OUT/plant-clean-value.txt"
    checksum > "$OUT/plant-clean-checksum.txt"
    want="$(q "SELECT ($before + $DELTA)::text" | tr -d '[:space:]')"
    write "$want"
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  revert)
    want="$(cat "$OUT/plant-clean-value.txt" 2> /dev/null)"
    [ -n "$want" ] || { say "PLANT-CANNOT-ANSWER: the clean value is not known; $OUT/plant-clean-value.txt is missing"; exit 2; }
    write "$want"
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  *)
    say "usage: plant-hrm-branches.sh <outdir> plant|revert|show"
    exit 2
    ;;
esac

got="$(read_back)"
if [ "$(q "SELECT ($got = $want)::text" | tr -d '[:space:]')" != "true" ]; then
  say "PLANT-FAIL: asked for $WHAT=$want and the database reads back $got, so the $ACTION DID NOT LAND"
  exit 1
fi
now="$(checksum)"
clean="$(cat "$OUT/plant-clean-checksum.txt" 2> /dev/null)"
[ -n "$clean" ] || { say "PLANT-CANNOT-ANSWER: the clean checksum is not on record"; exit 2; }

if [ "$ACTION" = "plant" ]; then
  if [ "$now" = "$clean" ]; then
    say "PLANT-FAIL: the value changed and the $TABLE CHECKSUM DID NOT MOVE ($now). A digest that"
    say "            cannot see one altered money field is not a digest this migration can be measured by."
    exit 1
  fi
  say "PLANT LANDED, asserted twice:"
  say "  by value:    $WHAT legacy_id=$LEGACY_ID  $(cat "$OUT/plant-clean-value.txt") -> $got"
  say "  by checksum: $TABLE $clean -> $now (MOVED)"
  exit 0
fi

if [ "$now" != "$clean" ]; then
  say "PLANT-FAIL: the value is back to $got but the $TABLE checksum is $now and the clean run's"
  say "            was $clean. The revert did not restore the TABLE, only the row."
  exit 1
fi
say "REVERT LANDED, asserted twice:"
say "  by value:    $WHAT legacy_id=$LEGACY_ID = $got"
say "  by checksum: $TABLE $now, which is EXACTLY the clean run's digest"
exit 0
