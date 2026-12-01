#!/usr/bin/env bash
# M2 lane `m2-tenancy-people` - THE LOAD-ORDER CONTROL (review of PR #24, finding 4b).
#
# The lane loads ManagementMandate BEFORE UnitFeeSettings. The claim is that the opposite order nulls
# UnitFeeSettings.mandateId on 41 rows. This runs the lane's own loader ONCE in the OLD order into a
# SCRATCH pair of databases - never the compared ones - and keeps the loader's report. The committed
# model-set-tenancy-people.txt is never edited: the old order exists only in AB_FIXTURE_MODELS here.
#
#   bash apps/api/scripts/m2/control-load-order-tenancy-people.sh <outdir>   (the lane mongod must be up)
#   exit 0 = the old order nulled UnitFeeSettings.mandateId (the claim holds); 1 = it did not; 2 = could not run
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: control-load-order-tenancy-people.sh <outdir>}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
cannot() { printf 'CONTROL-CANNOT-ANSWER: %s\n' "$*" >&2; exit 2; }

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
SCRATCH_PG=m2_tenancy_scratch_pg
LANE_MONGO="mongodb://127.0.0.1:27341"
export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_tenancy_src?replicaSet=m2ten"
export AB_SOURCE_MONGO_DB="m2_tenancy_src"
export AB_MONGO_DB="m2_tenancy_scratch_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_tenancy_scratch_mongo?replicaSet=m2ten"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$SCRATCH_PG"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/tenancy-people-opaque-ids.json")"

COMMITTED="$(tr -d '\r' < "$HERE/model-set-tenancy-people.txt" | grep -v '^#' | grep -v '^$' | paste -sd, -)"
case ",$COMMITTED," in *",ManagementMandate,UnitFeeSettings,"*) ;; *) cannot "the committed order is not ManagementMandate,UnitFeeSettings: $COMMITTED" ;; esac
OLD="${COMMITTED/ManagementMandate,UnitFeeSettings/UnitFeeSettings,ManagementMandate}"
export AB_FIXTURE_MODELS="$OLD"
printf 'committed order: %s\nold order (this run only): %s\n' "$COMMITTED" "$OLD" > "$OUT/order.txt"

docker exec "$PG_CONTAINER" psql -U sukaan -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $SCRATCH_PG WITH (FORCE)" -c "CREATE DATABASE $SCRATCH_PG" > "$OUT/pgdb.log" 2>&1 || cannot "could not create $SCRATCH_PG"
docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/m2ten-scratch-0001.sql" > /dev/null 2>&1 || cannot "could not copy the baseline"
docker exec "$PG_CONTAINER" psql -U sukaan -d "$SCRATCH_PG" -v ON_ERROR_STOP=1 -f /tmp/m2ten-scratch-0001.sql > "$OUT/baseline.log" 2>&1 || cannot "the baseline did not apply"
node "$(winpath "$API/scripts/postgres-boot/apply-raw-ddl.js")" "--report=$(winpath "$OUT/raw-ddl.json")" > "$OUT/raw-ddl.log" 2>&1 || cannot "the raw DDL did not apply"
(cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) > "$OUT/load-old-order.json" 2> "$OUT/load-old-order.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "the loader failed in the old order (exit $rc); see $OUT/load-old-order.err"
node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const hit = (r.nulledForeignKeys || []).find((n) => n.model === "UnitFeeSettings" && n.field === "mandateId");
console.log("nulledForeignKeys in the OLD order: " + JSON.stringify(r.nulledForeignKeys));
console.log(hit ? `UnitFeeSettings.mandateId NULLED on ${hit.rows} row(s) when ManagementMandate loads after it` : "UnitFeeSettings.mandateId was NOT nulled");
process.exit(hit ? 0 : 1);
' "$(winpath "$OUT/load-old-order.json")" > "$OUT/verdict.txt" 2>&1
vrc=$?
cat "$OUT/verdict.txt"
docker exec "$PG_CONTAINER" psql -U sukaan -d postgres -c "DROP DATABASE IF EXISTS $SCRATCH_PG WITH (FORCE)" > /dev/null 2>&1
(cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1]);await c.connect();await c.db('m2_tenancy_scratch_mongo').dropDatabase();await c.close()})()" "$LANE_MONGO/?replicaSet=m2ten") > /dev/null 2>&1
printf 'scratch databases dropped: %s, m2_tenancy_scratch_mongo\n' "$SCRATCH_PG" >> "$OUT/verdict.txt"
exit "$vrc"
