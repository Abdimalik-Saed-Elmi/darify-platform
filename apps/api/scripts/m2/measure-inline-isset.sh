#!/usr/bin/env bash
# M2 ticket 59 - THE COLUMN MEASUREMENTS THAT GATE THE INLINE isSet PORT, on a lane copy.
# Resources: mongod 27411, replica set m2iis, dbpath C:/dev/m2-iis-mongo, PostgreSQL m2_iis_pg.
#
# The step shape is retake-global-platform.sh's, cut to what a measurement needs:
#   mongod replset dropdbs source plant pgdb ddl load measure
# - source:  the model set's collections copied out of sukaan_b23_test (read-only) into m2_iis_src;
# - plant:   plant-isset-source.mjs copies m2_iis_src to m2_iis_plant_src and makes the first
#            documents of each measured collection hold ABSENT / NULL / value, asserted by value
#            (the fixture holds no document lacking any of the four ticket columns);
# - load:    fixture-lane.ts from the PLANTED copy into an emptied m2_iis_pg (baseline + raw DDL);
# - measure: measure-isset-fields.mjs --only=<the columns of this ticket>.
#
#   bash apps/api/scripts/m2/measure-inline-isset.sh <outdir> [step ...]
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = every column CLEAN, 1 = a step answered FAIL/STOP,
# 2 = a step could not answer.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: measure-inline-isset.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset dropdbs source plant pgdb ddl load measure}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

MONGO_PORT=27411
REPLSET=m2iis
DBPATH="C:/dev/m2-iis-mongo"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=m2_iis_pg
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"
LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"

# Load order: a parent before anything that points at it. The closure of the measured models' REQUIRED
# relations, plus the targets of the measured foreign keys (LedgerAccount, UnitOfMeasure) so a set id
# stays set instead of being nulled as "outside the fixture".
MODELS="Company,User,Person,LedgerAccount,ExpenseCategory,UnitOfMeasure,InventoryCategory,InventoryItem,SaleProductCategory,SaleProduct,UnitType,Building,Unit,Tenant,PosSale,ReservationLink"
ONLY="ExpenseCategory.ledgerAccountId,SaleProduct.baseUnitId,InventoryItem.baseUnitId,PosSale.status,ReservationLink.usedAt,ReservationLink.revokedAt,Company.currentPlanId"

export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_iis_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"
export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_iis_plant_src?replicaSet=$REPLSET"
export AB_SOURCE_MONGO_DB="m2_iis_plant_src"
export AB_MONGO_DB="m2_iis_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_iis_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
export AB_FIXTURE_MODELS="$MODELS"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
say() { printf '%s\n' "$*" >&2; }
fail() { say "MEASURE-INLINE-ISSET-FAIL: $*"; exit 1; }
cannot() { say "MEASURE-INLINE-ISSET-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/inline-isset-opaque-ids.json")"

if has mongod; then
  [ -e "$DBPATH" ] && cannot "$DBPATH already exists; this step starts from a dbpath that did not"
  mkdir -p "$DBPATH"
  "$MONGOD" --port "$MONGO_PORT" --replSet "$REPLSET" --dbpath "$DBPATH" --bind_ip 127.0.0.1 \
    --logpath "$DBPATH/mongod.log" > "$OUT/01-mongod.log" 2>&1 &
  ok=0
  for _ in $(seq 1 60); do
    if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then ok=1; break; fi
    sleep 1
  done
  [ "$ok" -eq 1 ] || cannot "mongod never listened on $MONGO_PORT; see $DBPATH/mongod.log"
  say "mongod listening on $MONGO_PORT, dbpath $DBPATH"
fi

if has replset; then
  node "$(winpath "$HERE/init-lane-replica-set.mjs")" > "$OUT/02-replset.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the lane mongod did not become PRIMARY of $REPLSET (exit $rc); see $OUT/02-replset.log"
fi

if has dropdbs; then
  M2_DROP_PREFIX=m2_iis_ node "$(winpath "$HERE/drop-lane-databases.mjs")" m2_iis_src m2_iis_plant_src m2_iis_mongo > "$OUT/02b-dropdbs.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop the lane's databases (exit $rc); see $OUT/02b-dropdbs.log"
fi

if has source; then
  node "$(winpath "$HERE/mongo-collections-of-models.mjs")" $(printf '%s' "$MODELS" | tr ',' ' ') > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not read the collection names (exit $rc); see $OUT/03-collections.err"
  node "$(winpath "$HERE/copy-source-collections.mjs")" $(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ') > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land for every collection (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s) landed"
fi

if has plant; then
  node "$(winpath "$HERE/plant-isset-source.mjs")" "--url=$LANE_MONGO/?replicaSet=$REPLSET" --from=m2_iis_src --to=m2_iis_plant_src \
    "--out=$(winpath "$OUT/05-plant-source.json")" "--only=$ONLY" > "$OUT/05-plant.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "a plant did not land by value (exit $rc); see $OUT/05-plant.log"
  say "plants landed by value"
fi

if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/06-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/06-pgdb.log"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/m2iis-0001.sql" > /dev/null 2>&1 || cannot "could not copy the baseline"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/m2iis-0001.sql > "$OUT/06-baseline.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the baseline did not apply (exit $rc); see $OUT/06-baseline.log"
fi

if has ddl; then
  node "$(winpath "$API/scripts/postgres-boot/apply-raw-ddl.js")" "--report=$(winpath "$OUT/07-raw-ddl.json")" > "$OUT/07-raw-ddl.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the raw DDL did not apply (exit $rc); see $OUT/07-raw-ddl.log"
fi

if has load; then
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) > "$OUT/08-load.json" 2> "$OUT/08-load.err"
  rc=$?
  [ "$rc" -eq 0 ] || { tail -5 "$OUT/08-load.err" >&2; fail "the load failed (exit $rc); see $OUT/08-load.err"; }
  say "loaded from the planted copy"
fi

if has measure; then
  node "$(winpath "$HERE/measure-isset-fields.mjs")" "--mongo=$LANE_MONGO/m2_iis_plant_src?replicaSet=$REPLSET" "--pg=$PG_DB" \
    "--out=$(winpath "$OUT/09-isset-measure.json")" "--only=$ONLY" > "$OUT/09-isset-measure.log" 2>&1
  rc=$?
  cat "$OUT/09-isset-measure.log" >&2
  say "measure-isset-fields exit $rc"
  exit "$rc"
fi
exit 0
