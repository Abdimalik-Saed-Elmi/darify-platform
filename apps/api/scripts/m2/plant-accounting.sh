#!/usr/bin/env bash
# M2 (worker `m2-accounting`) - THE PLANT, ON THE SIDE OF THE CLAIM, ON A FIELD THE TOTALS ARE
# COMPUTED FROM.
#
# The claim this lane makes is "these two databases answer the same". So the plant changes A VALUE
# IN A DATABASE, never a line in the comparator: a comparator that cannot be made to redden by a
# changed row is not measuring the databases at all.
#
# THE FIELD, and the choice is the point of this plant. `journal_line.debit` on ONE JournalLine row
# of the PostgreSQL side:
#
#   - it is MONEY by docs/scripts/money-verdicts/verdicts.json (JournalLine.debit - MONEY), and the
#     verdict is what the migration carries it under, unscaled;
#   - it is NOT ECHOED. It is SUMMED. The trial balance is these lines grouped by account, the
#     balance sheet and the profit and loss are those groups rolled up, and the account history
#     carries a running balance over them. So the plant tests the thing the brief asks for: whether
#     the comparator sees a difference THAT ARITHMETIC CARRIES, several aggregations away from the
#     row that moved, rather than a field a handler copies into the body;
#   - 0.01, because that is the size a money defect actually comes in. M1c's plant was
#     `unit.monthly_rent` 350 -> 350.01 and reddened two routes by pointer; a balance sheet out by a
#     cent is the version of that which looks like a rounding artefact.
#
#   bash apps/api/scripts/m2/plant-accounting.sh <outdir> plant    change it, and ASSERT IT LANDED
#                                                                  by VALUE and by the TABLE
#                                                                  CHECKSUM MOVING
#   bash apps/api/scripts/m2/plant-accounting.sh <outdir> revert    put it back, and assert BOTH
#                                                                  again - the value and the
#                                                                  checksum returning to the one
#                                                                  the clean run had
#   bash apps/api/scripts/m2/plant-accounting.sh <outdir> show      print the row and the checksum
#
# WHY THE CHECKSUM AND NOT ONLY THE VALUE. A value read back proves the UPDATE touched the row this
# script named. The table checksum - sha256 over every row's `to_jsonb(row)::text`, computed INSIDE
# PostgreSQL, the same statement `render-measure.mjs` writes - proves the TABLE moved, and after the
# revert that it moved back to exactly where it was. A plant reverted "by value" on one row can
# still have left the table different; the digest cannot be fooled that way.
set -u
export MSYS_NO_PATHCONV=1

OUT="${1:?usage: plant-accounting.sh <outdir> plant|revert|show}"
ACTION="${2:?usage: plant-accounting.sh <outdir> plant|revert|show}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_accounting_pg}"

# The row is named by its legacy_id, so the plant hits the same row whatever the surrogate id is.
# The default is the first line of the OPENING_BALANCES entry, which every report rolls up.
LEGACY_ID="${M2_PLANT_LEGACY_ID:?M2_PLANT_LEGACY_ID must name the journal_line row by its legacy_id}"
DELTA="${M2_PLANT_DELTA:-0.01}"

say() { printf '%s\n' "$*" >&2; }
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }

read_back() { q "SELECT debit FROM journal_line WHERE legacy_id = '$LEGACY_ID'" | tr -d '[:space:]'; }
# The same statement render-measure.mjs renders, for this one table.
checksum() {
  q "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM \"journal_line\" t) s" | tr -d '[:space:]'
}

case "$ACTION" in
  show)
    say "journal_line legacy_id=$LEGACY_ID debit=$(read_back) journal_line_checksum=$(checksum)"
    exit 0
    ;;
  plant)
    before="$(read_back)"
    [ -n "$before" ] || { say "PLANT-CANNOT-ANSWER: no journal_line row carries legacy_id $LEGACY_ID"; exit 2; }
    printf '%s' "$before" > "$OUT/plant-clean-value.txt"
    checksum > "$OUT/plant-clean-checksum.txt"
    want="$(q "SELECT ($before + $DELTA)::text" | tr -d '[:space:]')"
    q "UPDATE journal_line SET debit = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  revert)
    want="$(cat "$OUT/plant-clean-value.txt" 2> /dev/null)"
    [ -n "$want" ] || { say "PLANT-CANNOT-ANSWER: the clean value is not known; $OUT/plant-clean-value.txt is missing"; exit 2; }
    q "UPDATE journal_line SET debit = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  *)
    say "usage: plant-accounting.sh <outdir> plant|revert|show"
    exit 2
    ;;
esac

# -- THE ASSERTIONS. Nothing below is believed until the DATABASE says so. --------------------
got="$(read_back)"
if [ "$(q "SELECT ($got = $want)::text" | tr -d '[:space:]')" != "true" ]; then
  say "PLANT-FAIL: asked for debit=$want and the database reads back $got, so the $ACTION DID NOT LAND"
  exit 1
fi
now="$(checksum)"
clean="$(cat "$OUT/plant-clean-checksum.txt" 2> /dev/null)"
[ -n "$clean" ] || { say "PLANT-CANNOT-ANSWER: the clean checksum is not on record"; exit 2; }

if [ "$ACTION" = "plant" ]; then
  if [ "$now" = "$clean" ]; then
    say "PLANT-FAIL: the value changed and the journal_line CHECKSUM DID NOT MOVE ($now). A digest that"
    say "            cannot see one altered money field is not a digest this migration can be measured by."
    exit 1
  fi
  say "PLANT LANDED, asserted twice:"
  say "  by value:    journal_line legacy_id=$LEGACY_ID debit $(cat "$OUT/plant-clean-value.txt") -> $got"
  say "  by checksum: journal_line $clean -> $now (MOVED)"
  exit 0
fi

if [ "$now" != "$clean" ]; then
  say "PLANT-FAIL: the value is back to $got but the journal_line checksum is $now and the clean run's"
  say "            was $clean. The revert did not restore the TABLE, only the row."
  exit 1
fi
say "REVERT LANDED, asserted twice:"
say "  by value:    journal_line legacy_id=$LEGACY_ID debit = $got"
say "  by checksum: journal_line $now, which is EXACTLY the clean run's digest"
exit 0
