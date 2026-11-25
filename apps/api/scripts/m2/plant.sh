#!/usr/bin/env bash
# M2 (m2-core-admin) — THE PLANT, ON THE SIDE OF THE CLAIM.
#
# The claim this lane makes is "these two databases answer the same". So the plant changes A VALUE
# IN A DATABASE, not a line in the comparator: a comparator that cannot be made to redden by a
# changed row is not measuring the databases at all.
#
# The field: `lease.rent_amount` on ONE Lease row of the PostgreSQL side. It is a MONEY field by
# MONEY-VERDICTS.md, it is one of the money pointers this lane declares, and it reaches the body of
# GET /admin/units/:unitId/leases. M1c's plant was `unit.monthly_rent` 350 -> 350.01 and reddened
# two routes by pointer; this is the same shape on a field of this lane's own groups.
#
#   bash apps/api/scripts/m2/plant.sh <outdir> plant     change it, and ASSERT IT LANDED by reading
#                                                        the row back before any result is believed
#   bash apps/api/scripts/m2/plant.sh <outdir> revert    put it back, and assert that landed too
#   bash apps/api/scripts/m2/plant.sh <outdir> show      print the row as the database holds it now
#
# Exit 0 only when the value read back out of PostgreSQL is the value asked for.
set -u
export MSYS_NO_PATHCONV=1

OUT="${1:?usage: plant.sh <outdir> plant|revert|show}"
ACTION="${2:?usage: plant.sh <outdir> plant|revert|show}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_core_admin_pg}"

# The row is named by its legacy_id, so the plant hits the same row whatever the surrogate id is.
LEGACY_ID="${M2_PLANT_LEGACY_ID:-6afd593acb73743928a01f5a}"
CLEAN="${M2_PLANT_CLEAN_VALUE:-}"
PLANTED="${M2_PLANT_VALUE:-0.01}"

say() { printf '%s\n' "$*" >&2; }
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -v ON_ERROR_STOP=1 -c "$1"; }

read_back() { q "SELECT rent_amount FROM lease WHERE legacy_id = '$LEGACY_ID'" | tr -d '[:space:]'; }

case "$ACTION" in
  show)
    say "lease legacy_id=$LEGACY_ID rent_amount=$(read_back)"
    exit 0
    ;;
  plant)
    before="$(read_back)"
    [ -n "$before" ] || { say "PLANT-CANNOT-ANSWER: no lease row carries legacy_id $LEGACY_ID"; exit 2; }
    printf '%s' "$before" > "$OUT/plant-clean-value.txt"
    want="$(q "SELECT ($before + $PLANTED)::text" | tr -d '[:space:]')"
    q "UPDATE lease SET rent_amount = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  revert)
    want="${CLEAN:-$(cat "$OUT/plant-clean-value.txt" 2> /dev/null)}"
    [ -n "$want" ] || { say "PLANT-CANNOT-ANSWER: the clean value is not known; $OUT/plant-clean-value.txt is missing"; exit 2; }
    q "UPDATE lease SET rent_amount = $want WHERE legacy_id = '$LEGACY_ID'" > /dev/null
    rc=$?
    [ "$rc" -eq 0 ] || { say "PLANT-FAIL: the UPDATE did not run (exit $rc)"; exit 1; }
    ;;
  *)
    say "usage: plant.sh <outdir> plant|revert|show"
    exit 2
    ;;
esac

# THE ASSERTION. Nothing below this line is believed until the database says the value is there.
got="$(read_back)"
if [ "$(q "SELECT ($got = $want)::text" | tr -d '[:space:]')" != "true" ]; then
  say "PLANT-FAIL: asked for rent_amount=$want and the database reads back $got, so the $ACTION DID NOT LAND"
  exit 1
fi
say "$ACTION landed and was asserted by reading the row back: lease legacy_id=$LEGACY_ID rent_amount=$got"
exit 0
