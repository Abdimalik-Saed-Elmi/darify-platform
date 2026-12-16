#!/usr/bin/env bash
# P3 F1: each index's test goes RED with that index removed from 0005.
#   plant-each-index.sh <postgres url of a scratch database>
# For each of the six CREATE UNIQUE INDEX statements of 0005: write 0005 without that one statement,
# run pg-money-guards.postgres.test.ts with the JSON reporter into plants/<index>.json, then put the
# original file back and REQUIRE its sha256 to equal the one taken before the plant (the run stops if
# not). plants/summary.json is the verdict, judged from the JSON reports alone (plant-verdict.mjs):
# PASS when every plant turned its own test red and nothing else failed but the recogniser test that
# reads that index's error. Exit 0 PASS, 1 FAIL, 2 cannot answer.
set -u
URL="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../../../apps/api" && pwd)"
MIG="$API/prisma/migrations-postgres/0005_money_guards_partial_unique.sql"
OUT="$HERE/plants"
mkdir -p "$OUT"
ORIG="$(mktemp)"
cp "$MIG" "$ORIG"
SHA="$(sha256sum "$MIG" | cut -d' ' -f1)"
restore() {
  cp "$ORIG" "$MIG"
  now="$(sha256sum "$MIG" | cut -d' ' -f1)"
  if [ "$now" != "$SHA" ]; then echo "RESTORE FAILED: 0005 sha256 $now != $SHA" >&2; exit 2; fi
}
trap restore EXIT
echo "{\"file\":\"apps/api/prisma/migrations-postgres/0005_money_guards_partial_unique.sql\",\"sha256\":\"$SHA\"}" > "$OUT/original-0005.json"

for index in financial_payment_company_id_gateway_reference_live_key financial_payment_company_id_receipt_number_live_key \
             utility_charge_company_id_unit_id_type_period_start_live_key pm_reservations_company_id_unit_id_held_key \
             one_active_mandate_per_unit one_live_bill_per_unit_period; do
  n="$(grep -c "^CREATE UNIQUE INDEX \"$index\"" "$ORIG")"
  [ "$n" = "1" ] || { echo "statement for $index found $n times" >&2; exit 2; }
  grep -v "^CREATE UNIQUE INDEX \"$index\"" "$ORIG" > "$MIG"
  ( cd "$API" && LEDGER_TOTALS_PG_URL="$URL" pnpm exec vitest run src/lib/pg-money-guards.postgres.test.ts \
      --reporter=json --outputFile="$(cygpath -m "$OUT/$index.json" 2>/dev/null || echo "$OUT/$index.json")" >/dev/null 2>&1 )
  echo "$index vitest exit $?"
  restore
done
trap - EXIT
rm -f "$ORIG"
node "$HERE/plant-verdict.mjs" "$OUT"
