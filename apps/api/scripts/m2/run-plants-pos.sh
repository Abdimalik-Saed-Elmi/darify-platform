#!/usr/bin/env bash
# M2 (worker m2-pos) - THE PLANTS, ONE AT A TIME, IN THE POSTGRESQL DATABASE, each between two
# assertions (value AND table checksum, by plant-pos.sh) and each followed by a judged comparator
# pass against the servers the clean pass left up. The LAST step is a clean pass that must PASS.
#
#   A  stock_batch.cost_per_unit        the field a stock VALUE is computed FROM (expect FAIL)
#   B  pos_sale.amount_owed             a money COLUMN, and what the shop-account balance sums (expect FAIL)
#   C  pos_sale_line_item.total_cost    a money column every Sale response OMITS (expect PASS -
#                                       and that PASS is the finding: only the checksum sees it)
#
# Usage: bash scripts/m2/run-plants-pos.sh <outdir>     exit 0 = every step did what is written above
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: run-plants-pos.sh <outdir>}"
mkdir -p "$OUT"
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
say() { printf '%s\n' "$*" >&2; }
die() { say "PLANTS-POS-FAIL: $*"; bash "$HERE/stop-harness-port.sh" 4751 4752 >&2; exit 1; }

M2_KEEP_SERVERS=1 bash "$HERE/run-comparator-pos.sh" "$OUT/clean-before" > "$OUT/clean-before.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || die "the clean pass before the plants exited $rc, not 0"
say "clean pass before the plants: exit 0"

plant() { # name table column legacy_id expected_exit
  local name="$1" d="$OUT/plant$1"
  mkdir -p "$d"
  M2_PLANT_TABLE="$2" M2_PLANT_COLUMN="$3" M2_PLANT_LEGACY_ID="$4" bash "$HERE/plant-pos.sh" "$d" plant > "$d/landed-and-reverted.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || die "plant $name did not land (exit $rc); see $d/landed-and-reverted.txt"
  M2_KEEP_SERVERS=1 M2_REUSE_SERVERS=1 bash "$HERE/run-comparator-pos.sh" "$d" > "$d/runner.log" 2>&1
  rc=$?
  M2_PLANT_TABLE="$2" M2_PLANT_COLUMN="$3" M2_PLANT_LEGACY_ID="$4" bash "$HERE/plant-pos.sh" "$d" revert >> "$d/landed-and-reverted.txt" 2>&1
  rrc=$?
  [ "$rrc" -eq 0 ] || die "plant $name did NOT REVERT (exit $rrc); the database is dirty; see $d/landed-and-reverted.txt"
  node "$(winpath "$HERE/summarise-plant.mjs")" "$(winpath "$d/comparator-report.json")" "--out=$(winpath "$d/what-it-reddened.json")" > "$d/what-it-reddened.txt" 2>&1
  say "plant $name ($2.$3): comparator exit $rc, expected $5 - $(head -1 "$d/what-it-reddened.txt")"
  [ "$rc" -eq "$5" ] || die "plant $name: the comparator exited $rc and $5 was expected"
}
plant A stock_batch cost_per_unit 6afd593acb73743928a01f48 1
plant B pos_sale amount_owed 6afd598ef58987cef2a92d03 1
plant C pos_sale_line_item total_cost 6afd5948f58987cef2a92ce0 0

M2_REUSE_SERVERS=1 bash "$HERE/run-comparator-pos.sh" "$OUT/clean-after" > "$OUT/clean-after.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || die "the clean pass AFTER the plants exited $rc, not 0: PASS did not come back"
say "clean pass after the plants: exit 0 - PASS came back"
say "PLANTS-POS-PASS"
exit 0
