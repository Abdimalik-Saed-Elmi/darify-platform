#!/usr/bin/env bash
# M2 worker `m2-sales-settings` - THE PLANT: change MONEY in the PostgreSQL DATABASE, never in the
# comparator, and prove the comparator reddens exactly where a person would expect and nowhere it
# is not tagged money.
#
# THREE PLANTS, one per shape this lane's money has, all in one planted pass because the three
# redden disjoint routes:
#
#   A  sales_listings.asking_price_minor       +1 minor unit   money as an INTEGER COLUMN, which is
#      (the listing named by legacy_id)                        ALSO the source of money as TEXT:
#                                                              `askingPrice` is formatMoney(minor/100)
#                                                              computed on every read.
#   B  sales_deals.deposit_minor               +1 minor unit   the holding deposit: the figure the
#      (the deal named by legacy_id)                           books posted.
#   C  company_pdf_settings.pdf_bank_details   $25.00 -> $25.01   money as STORED TEXT in a settings
#                                                              row, reached through three pointers on
#                                                              two routes.
#
# EACH plant is asserted to have LANDED twice - by reading the value back, and by the table's
# checksum (computed INSIDE PostgreSQL over to_jsonb(row)::text) having MOVED - and each revert is
# asserted twice: the value is back AND the table's checksum is EXACTLY the clean digest.
#
#   bash scripts/m2/plant-sales-settings.sh <outdir> plant|revert|show
#
# Exit 0 = the action landed, asserted both ways for all three. 1 = it did not. 2 = cannot answer.
set -u
export MSYS_NO_PATHCONV=1

OUT="${1:?usage: plant-sales-settings.sh <outdir> plant|revert|show}"
ACTION="${2:?usage: plant-sales-settings.sh <outdir> plant|revert|show}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_sales_settings_pg}"
LISTING_LEGACY_ID="${M2_PLANT_LISTING_LEGACY_ID:?M2_PLANT_LISTING_LEGACY_ID must name the sales_listings row by its legacy_id}"
DEAL_LEGACY_ID="${M2_PLANT_DEAL_LEGACY_ID:?M2_PLANT_DEAL_LEGACY_ID must name the sales_deals row by its legacy_id}"

say() { printf '%s\n' "$*" >&2; }
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }
checksum() {
  q "SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex') FROM (SELECT to_jsonb(t.*)::text AS sig FROM \"$1\" t) s" | tr -d '[:space:]'
}

# name | table | read-back SQL | planted-value SQL (from the clean value in :clean)
read_A() { q "SELECT asking_price_minor FROM sales_listings WHERE legacy_id = '$LISTING_LEGACY_ID'" | tr -d '[:space:]'; }
read_B() { q "SELECT deposit_minor FROM sales_deals WHERE legacy_id = '$DEAL_LEGACY_ID'" | tr -d '[:space:]'; }
read_C() { q "SELECT pdf_bank_details FROM company_pdf_settings" | tr -d '\r\n'; }
write_A() { q "UPDATE sales_listings SET asking_price_minor = $1 WHERE legacy_id = '$LISTING_LEGACY_ID'" > /dev/null; }
write_B() { q "UPDATE sales_deals SET deposit_minor = $1 WHERE legacy_id = '$DEAL_LEGACY_ID'" > /dev/null; }
write_C() { q "UPDATE company_pdf_settings SET pdf_bank_details = \$m2\$$1\$m2\$" > /dev/null; }
table_of() { case "$1" in A) echo sales_listings ;; B) echo sales_deals ;; C) echo company_pdf_settings ;; esac; }

if [ "$ACTION" = "show" ]; then
  for p in A B C; do say "$p $(table_of $p) value=$(read_$p) checksum=$(checksum "$(table_of $p)")"; done
  exit 0
fi

bad=0
for p in A B C; do
  t="$(table_of $p)"
  case "$ACTION" in
    plant)
      clean="$(read_$p)"
      [ -n "$clean" ] || { say "PLANT-CANNOT-ANSWER: plant $p found no row to plant on in $t"; exit 2; }
      printf '%s' "$clean" > "$OUT/plant-$p-clean-value.txt"
      checksum "$t" > "$OUT/plant-$p-clean-checksum.txt"
      case "$p" in
        A | B) want="$((clean + 1))" ;;
        C)
          case "$clean" in
            *'$25.00'*) want="${clean/\$25.00/\$25.01}" ;;
            *) say "PLANT-CANNOT-ANSWER: plant C expected the bank line to carry \$25.00 and it reads: $clean"; exit 2 ;;
          esac
          ;;
      esac
      ;;
    revert)
      want="$(cat "$OUT/plant-$p-clean-value.txt" 2> /dev/null)"
      [ -n "$want" ] || { say "PLANT-CANNOT-ANSWER: plant $p's clean value is not on record in $OUT"; exit 2; }
      ;;
    *)
      say "usage: plant-sales-settings.sh <outdir> plant|revert|show"
      exit 2
      ;;
  esac
  write_$p "$want"
  rc=$?
  [ "$rc" -eq 0 ] || { say "PLANT-FAIL: plant $p's UPDATE did not run (exit $rc)"; exit 1; }
  got="$(read_$p)"
  if [ "$got" != "$want" ]; then
    say "PLANT-FAIL: plant $p asked for [$want] and $t reads back [$got], so the $ACTION DID NOT LAND"
    bad=1
    continue
  fi
  now="$(checksum "$t")"
  clean_sum="$(cat "$OUT/plant-$p-clean-checksum.txt" 2> /dev/null)"
  [ -n "$clean_sum" ] || { say "PLANT-CANNOT-ANSWER: plant $p's clean checksum is not on record"; exit 2; }
  if [ "$ACTION" = "plant" ]; then
    if [ "$now" = "$clean_sum" ]; then
      say "PLANT-FAIL: plant $p changed the value and the $t CHECKSUM DID NOT MOVE ($now)"
      bad=1
      continue
    fi
    say "PLANT $p LANDED, asserted twice:"
    say "  by value:    $t [$(cat "$OUT/plant-$p-clean-value.txt")] -> [$got]"
    say "  by checksum: $t $clean_sum -> $now (MOVED)"
  else
    if [ "$now" != "$clean_sum" ]; then
      say "PLANT-FAIL: plant $p's value is back to [$got] but the $t checksum is $now and the clean one was $clean_sum"
      bad=1
      continue
    fi
    say "REVERT $p LANDED, asserted twice:"
    say "  by value:    $t = [$got]"
    say "  by checksum: $t $now, which is EXACTLY the clean digest"
  fi
done
exit "$bad"
