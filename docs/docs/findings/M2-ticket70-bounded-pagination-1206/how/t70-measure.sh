#!/usr/bin/env bash
# Ticket 70 - the real-database measurement, on a planted m2-core-admin lane copy built by
#   P66_MONGO_PORT=27701 P66_REPLSET=t70m P66_PG_DB=t70_measure_pg P66_DBPATH=C:/dev/t70-dbs/measure \
#   bash scripts/m2/retake-core-admin.sh <dir> mongod replset dropdbs source plant pgdb ddl lane
# The two site files are swapped between origin/main's (BEFORE, ticket 68's whole-set fetch) and this
# branch's (AFTER, two blocks); every other file is this branch's. Order: mongo before, mongo after,
# mongo before again (the pin is A-B-A, so a write by the first pass cannot pass for the change),
# postgres before, postgres after. Clock frozen as ticket 68's pin froze it.
set -u
OUT="${1:?outdir}"; MAIN="${2:?dir with the origin-main site files}"; MINE="${3:?dir with the branch site files}"
API=/c/dev/t70/apps/api; cd "$API" || exit 2
SITES=src/controller/admin/owner
use() { cp "$1/UnitAssignmentController.ts" "$1/OwnerProfileController.ts" "$SITES/"; }
M="mongodb://127.0.0.1:27701/m2_p66_core_admin_mongo?replicaSet=t70m"
P="postgresql://sukaan:sukaan@localhost:5432/t70_measure_pg"
export NODE_OPTIONS="--require ./scripts/m2/freeze-clock.cjs" HARNESS_FROZEN_NOW=2026-12-01T12:00:00.000Z
cap() { # <name> <arm>
  if [ "$2" = postgres ]; then SUKAAN_DB=postgres DATABASE_URL="$M" DATABASE_URL_POSTGRES="$P" npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-bounded-missing-relation-pages.ts "$OUT/$1"
  else SUKAAN_DB= DATABASE_URL="$M" npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-bounded-missing-relation-pages.ts "$OUT/$1"; fi
  echo "capture $1 ($2) exit $?" | tee -a "$OUT/CAPTURE-EXIT-CODES.txt"
}
use "$MAIN"; cap mongo-before mongo
use "$MINE"; cap mongo-after mongo
use "$MAIN"; cap mongo-before-again mongo
use "$MAIN"; cap postgres-before postgres
use "$MINE"; cap postgres-after postgres
use "$MINE"
