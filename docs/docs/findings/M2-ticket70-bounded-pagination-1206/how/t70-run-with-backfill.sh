#!/usr/bin/env bash
# Ticket 70 - a port-66 reports lane (admin-reports / reports-manager) from nothing, PLANTED and
# BACKFILLED: ticket 78's own driver (retake-with-backfill.sh, its arm D), with ticket 69's plant
# including the Ownership arm. This is the form under which ticket 78 released occupancy-vacancy;
# the plain ticket-69 wrapper (t70-run-p66.sh) builds the plant WITHOUT the backfill and so meets
# F11 on GET /api/v1/admin/reports/occupancy (admin-reports/without-backfill/).
#   bash t70-run-with-backfill.sh <lane-short> <outdir> <dbpath> <mongoport> <replset> <pgdb> <hm> <hp>
set -u
SHORT="${1:?lane}"; OUT="${2:?outdir}"; DBPATH="${3:?dbpath}"; PORT="${4:?port}"; RS="${5:?replset}"; PGDB="${6:?pgdb}"; HM="${7:?hm}"; HP="${8:?hp}"
API=/c/dev/t70/apps/api
export P66_MONGO_PORT="$PORT" P66_REPLSET="$RS" P66_PG_DB="$PGDB" P66_DBPATH="$DBPATH"
export P66_HARNESS_MONGO_PORT="$HM" P66_HARNESS_PG_PORT="$HP" T69_PLANT_OWNERSHIP=1
mkdir -p "$OUT"; cd "$API" || exit 2
bash scripts/m2/retake-with-backfill.sh "scripts/m2/retake-$SHORT.sh" "$OUT" --plant plant-building-less-unit.mjs > "$OUT/driver.log" 2>&1
rc=$?; echo "WRAPPER $SHORT exit $rc" | tee "$OUT/WRAPPER-EXIT.txt"
exit $rc
