#!/usr/bin/env bash
# M2 (worker `m2-admin-reports`) - THE PLANT, IN THE DATABASE, ON A FIELD A TOTAL IS COMPUTED FROM.
#
# plant-admin-reports.sh with the table and the column named by the caller instead of written in, so
# that one script plants every arm this lane needs. The discipline is that script's, unchanged:
#
#   - the plant changes A VALUE IN THE POSTGRESQL DATABASE, never a line in the comparator;
#   - it is asserted LANDED twice, by the value read back AND by the table checksum MOVING, the
#     checksum being sha256 over every row's to_jsonb(row)::text computed INSIDE PostgreSQL;
#   - the revert is asserted twice too: the value, and the checksum returning to EXACTLY the digest
#     the clean table had. A revert that restores the row and not the table fails.
#
# The row is named by legacy_id, so the plant hits the same row whatever its surrogate id is.
#
#   M2_PLANT_TABLE=invoice M2_PLANT_COLUMN=balance M2_PLANT_LEGACY_ID=<hex> \
#     bash apps/api/scripts/m2/plant-admin-reports.sh <outdir> plant|revert|show
#
# WHICH FIELD IS THE POINT. A report sums; it does not echo. The financial-manager lane planted
# invoice.total_amount and the KPIs did not move at all, because they sum `balance`. So this lane
# plants `invoice.balance` - what OUTSTANDING and OVERDUE are computed from - and plants
# `invoice.total_amount` beside it as the control arm, to MEASURE which reports each one reaches.
set -u
export MSYS_NO_PATHCONV=1

OUT="${1:?usage: plant-admin-reports.sh <outdir> plant|revert|show}"
ACTION="${2:?usage: plant-admin-reports.sh <outdir> plant|revert|show}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_reports_admin_pg}"
TABLE="${M2_PLANT_TABLE:?M2_PLANT_TABLE must name the table}"
COLUMN="${M2_PLANT_COLUMN:?M2_PLANT_COLUMN must name the column}"
case "$TABLE$COLUMN" in *[!a-z0-9_]*) printf "PLANT-CANNOT-ANSWER: a table or column name this script will not interpolate
" >&2; exit 2 ;; esac

# The row is named by its legacy_id, so the plant hits the same row whatever the surrogate id is.
LEGACY_ID="${M2_PLANT_LEGACY_ID:?M2_PLANT_LEGACY_ID must name the row by its legacy_id}"
DELTA="${M2_PLANT_DELTA:-0.01}"

say() { printf '%s\n' "$*" >&2; }
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }

read_back() { q "SELECT $COLUMN FROM $TABLE WHERE legacy_id = '$LEGACY_ID'" | tr -d '[:space:]'; }
# The same statement render-measure.mjs renders, for this one table.
checksum() {
  q "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM \"$TABLE\" t) s" | tr -d '[:space:]'
}

case "$ACTION" in
  show)
    say "$TABLE legacy_id=$LEGACY_ID $COLUMN=$(read_back) ${TABLE}_checksum=$(checksum)"
    exit 0
    ;;
  plant)
    before="$(read_back)"
    [ -n "$before" ] || { say "PLANT-CANNOT-ANSWER: no $TABLE row carries legacy_id $LEGACY_ID"; exit 2; }
    printf '%s' "$before" > "$OUT/plant-clean-value.txt"
    checksum > "$OUT/plant-clean-checksum.txt"
    want="$(q "SELECT ($before + $DELTA)::text" | tr -d '[:space:]')"
    q "UPDATE $TABLE SET $COLUMN = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  revert)
    want="$(cat "$OUT/plant-clean-value.txt" 2> /dev/null)"
    [ -n "$want" ] || { say "PLANT-CANNOT-ANSWER: the clean value is not known; $OUT/plant-clean-value.txt is missing"; exit 2; }
    q "UPDATE $TABLE SET $COLUMN = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  *)
    say "usage: plant-admin-reports.sh <outdir> plant|revert|show"
    exit 2
    ;;
esac

# -- THE ASSERTIONS. Nothing below is believed until the DATABASE says so. --------------------
got="$(read_back)"
if [ "$(q "SELECT ($got = $want)::text" | tr -d '[:space:]')" != "true" ]; then
  say "PLANT-FAIL: asked for $COLUMN=$want and the database reads back $got, so the $ACTION DID NOT LAND"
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
  say "  by value:    $TABLE legacy_id=$LEGACY_ID $COLUMN $(cat "$OUT/plant-clean-value.txt") -> $got"
  say "  by checksum: $TABLE $clean -> $now (MOVED)"
  exit 0
fi

if [ "$now" != "$clean" ]; then
  say "PLANT-FAIL: the value is back to $got but the $TABLE checksum is $now and the clean run's"
  say "            was $clean. The revert did not restore the TABLE, only the row."
  exit 1
fi
say "REVERT LANDED, asserted twice:"
say "  by value:    $TABLE legacy_id=$LEGACY_ID $COLUMN = $got"
say "  by checksum: $TABLE $now, which is EXACTLY the clean run's digest"
exit 0
