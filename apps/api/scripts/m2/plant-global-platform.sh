#!/usr/bin/env bash
# M2 m2-global-platform (ticket 49) - THE OPENING PROOF THAT THE COMPARATOR BITES.
#
#   bash apps/api/scripts/m2/plant-global-platform.sh <outdir> plant|revert
#
# plant:  one cent on the PostgreSQL side of a MONEY value a platform route returns -
#         SubscriptionPlanVersion legacy 6afd58db6fda605c2360ae58 (the Enterprise plan's version 1, the
#         plan the fixture's one Company is on) monthly_price 399 -> 399.01. Writes plant-landed.txt:
#         the UPDATE's own RETURNING, the value read back, and the diff of the full in-PostgreSQL
#         measurement against measure-run2.txt (exactly one table checksum must move).
# revert: sets the LITERAL 399 back (never "minus 0.01"), then requires the full measurement to equal
#         measure-run2.txt byte for byte (cmp exit 0). Writes plant-reverted.txt.
#
# Exit 0 = the step did what it says and proved it; 1 = it did not; 2 = could not answer.
set -u
export MSYS_NO_PATHCONV=1
OUT="${1:?usage: plant-global-platform.sh <outdir> plant|revert}"
STEP="${2:?usage: plant-global-platform.sh <outdir> plant|revert}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=m2_global_pg
LEGACY=6afd58db6fda605c2360ae58
mkdir -p "$OUT/plant"
psqlc() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 "$@"; }
measure() { psqlc -f /tmp/m2glp-measure.sql > "$1" 2> "$1.err"; }

case "$STEP" in
  plant)
    F="$OUT/plant/plant-landed.txt"
    psqlc -c "UPDATE subscription_plan_version SET monthly_price = 399.01 WHERE legacy_id = '$LEGACY' AND monthly_price = 399 RETURNING legacy_id, monthly_price" > "$F" 2>&1
    rc=$?; [ "$rc" -eq 0 ] || { cat "$F" >&2; exit 2; }
    grep -q "^$LEGACY|399.01$" "$F" || { echo "PLANT DID NOT LAND (no RETURNING row 399.01)" >&2; cat "$F" >&2; exit 1; }
    psqlc -c "SELECT legacy_id, monthly_price FROM subscription_plan_version WHERE legacy_id = '$LEGACY'" >> "$F" 2>&1
    measure "$OUT/plant/measure-planted.txt" || exit 2
    diff "$OUT/measure-run2.txt" "$OUT/plant/measure-planted.txt" >> "$F"
    moved=$(diff "$OUT/measure-run2.txt" "$OUT/plant/measure-planted.txt" | grep -c '^>')
    printf 'table checksums moved: %s (exactly 1 required)\n' "$moved" >> "$F"
    cat "$F"
    [ "$moved" -eq 1 ] || exit 1
    grep -q '^> subscription_plan_version|' "$F" || exit 1
    exit 0 ;;
  revert)
    F="$OUT/plant/plant-reverted.txt"
    psqlc -c "UPDATE subscription_plan_version SET monthly_price = 399 WHERE legacy_id = '$LEGACY' RETURNING legacy_id, monthly_price" > "$F" 2>&1
    rc=$?; [ "$rc" -eq 0 ] || { cat "$F" >&2; exit 2; }
    measure "$OUT/plant/measure-reverted.txt" || exit 2
    cmp "$OUT/measure-run2.txt" "$OUT/plant/measure-reverted.txt" >> "$F" 2>&1
    crc=$?
    printf 'cmp measure-run2.txt plant/measure-reverted.txt exit=%s\n' "$crc" >> "$F"
    cat "$F"
    [ "$crc" -eq 0 ] || exit 1
    exit 0 ;;
  *) echo "unknown step $STEP" >&2; exit 2 ;;
esac
