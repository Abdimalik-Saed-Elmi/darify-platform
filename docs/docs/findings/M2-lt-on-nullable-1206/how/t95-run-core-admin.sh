#!/usr/bin/env bash
# Ticket 95 - one m2-core-admin build from nothing on this ticket's own resources (ticket 70's form:
# run-post-backfill-wave.sh retake-core-admin.sh; the plant is a default step since ticket 92).
#   bash t95-run-core-admin.sh <outdir> <dbpath> <mongoport> <replset> <pgdb> <hm> <hp>
set -u
OUT="${1:?outdir}"; DBPATH="${2:?dbpath}"; PORT="${3:?port}"; RS="${4:?replset}"; PGDB="${5:?pgdb}"; HM="${6:?hm}"; HP="${7:?hp}"
export P66_MONGO_PORT="$PORT" P66_REPLSET="$RS" P66_PG_DB="$PGDB" P66_DBPATH="$DBPATH" P66_HARNESS_MONGO_PORT="$HM" P66_HARNESS_PG_PORT="$HP"
cd /c/dev/t95/apps/api || exit 2
bash scripts/m2/run-post-backfill-wave.sh scripts/m2/retake-core-admin.sh "$OUT" "$DBPATH"
