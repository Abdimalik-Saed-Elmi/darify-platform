#!/usr/bin/env bash
# P2-12 (#110) - SalesInventoryItem.effectiveTo MEASURED BEFORE activeInventoryItem IS PORTED, on a lane copy.
# The step shape of apps/api/scripts/m2/measure-inline-isset.sh (ticket 59), cut to one column:
#   mongod replset source plant pgdb ddl load measure stop dropdbs
# - source:  the model set's collections copied out of sukaan_b23_test (READ ONLY) into p202_m110_src;
# - plant:   plant-sales-inventory-items.mjs inserts six documents into THAT COPY (the fixture holds 0):
#            2 with effectiveTo ABSENT, 1 explicit null, 3 dated - asserted by value with the raw driver;
# - load:    fixture-lane.ts from the planted copy into an emptied PostgreSQL database (baseline + raw DDL);
# - measure: measure-isset-fields.mjs --only=SalesInventoryItem.effectiveTo.
#
#   bash docs/docs/findings/P2-12-business-doors/measure/measure.sh <outdir> <scratch-dbpath> [step ...]
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = CLEAN, 1 = a step answered FAIL/STOP, 2 = a step could not answer.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../../.." && pwd)"
API="$ROOT/apps/api"
OUT="${1:?usage: measure.sh <outdir> <scratch-dbpath> [step ...]}"
DBPATH="${2:?usage: measure.sh <outdir> <scratch-dbpath> [step ...]}"
shift 2 || true
STEPS="${*:-mongod replset source plant pgdb ddl load measure stop dropdbs}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

MONGO_PORT=27829
REPLSET=p202m110
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=p202_m110_measure
SRC_DB=p202_m110_src
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"
LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
MODELS="Company,Building,UnitType,Unit,SalesInventoryItem"
ONLY="SalesInventoryItem.effectiveTo"

export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017" M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO/?replicaSet=$REPLSET" M2_LANE_MONGO_SRC_DB="$SRC_DB"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT" M2_LANE_REPLSET="$REPLSET"
export AB_SOURCE_MONGO_URL="$LANE_MONGO/$SRC_DB?replicaSet=$REPLSET" AB_SOURCE_MONGO_DB="$SRC_DB"
export AB_MONGO_DB="p202_m110_mongo" AB_MONGO_URL="$LANE_MONGO/p202_m110_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export DATABASE_URL="$AB_MONGO_URL" DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1 AB_FIXTURE_MODELS="$MODELS"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/opaque-ids.json")"
say() { printf '%s\n' "$*" >&2; }
fail() { say "P2-12-MEASURE-FAIL: $*"; exit 1; }
cannot() { say "P2-12-MEASURE-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
PIDS="$OUT/pids"
touch "$PIDS"

if has mongod; then
  [ -e "$DBPATH" ] && cannot "$DBPATH already exists; this step starts from a dbpath that did not"
  mkdir -p "$DBPATH"
  # The PID goes through a FILE (run-lane.sh's start_recorded): a Git-Bash $! is not a Windows PID.
  powershell.exe -NoProfile -Command "\$p = Start-Process -FilePath '$(winpath "$MONGOD")' -ArgumentList '--port','$MONGO_PORT','--replSet','$REPLSET','--dbpath','$(winpath "$DBPATH")','--bind_ip','127.0.0.1','--logpath','$(winpath "$DBPATH/mongod.log")' -RedirectStandardOutput '$(winpath "$OUT/01-mongod.out")' -RedirectStandardError '$(winpath "$OUT/01-mongod.err")' -PassThru; \$p.Id" > "$OUT/.pid" 2>&1 < /dev/null
  pid="$(tr -d '\r' < "$OUT/.pid" | grep -E '^[0-9]+$' | head -1)"
  [ -n "$pid" ] || cannot "mongod did not start: $(cat "$OUT/.pid")"
  rm -f "$OUT/.pid"
  printf '%s mongod\n' "$pid" >> "$PIDS"
  ok=0
  for _ in $(seq 1 60); do if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then ok=1; break; fi; sleep 1; done
  [ "$ok" -eq 1 ] || cannot "mongod never listened on $MONGO_PORT"
  say "mongod PID $pid on $MONGO_PORT"
fi
if has replset; then
  (cd "$API" && node scripts/m2/init-lane-replica-set.mjs) > "$OUT/02-replset.log" 2>&1 || cannot "the mongod did not become PRIMARY of $REPLSET"
fi
if has source; then
  (cd "$API" && node scripts/m2/mongo-collections-of-models.mjs $(printf '%s' "$MODELS" | tr ',' ' ')) > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err" || cannot "collection names"
  (cd "$API" && node scripts/m2/copy-source-collections.mjs $(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ')) > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land (exit $rc); see $OUT/04-source-copy.txt"
fi
if has plant; then
  (cd "$API" && node scripts/m2/plant-sales-inventory-items.mjs "--url=$LANE_MONGO/?replicaSet=$REPLSET" "--db=$SRC_DB" "--out=$(winpath "$OUT/05-plant.json")") > "$OUT/05-plant.log" 2>&1
  rc=$?
  cat "$OUT/05-plant.log" >&2
  [ "$rc" -eq 0 ] || fail "the plant did not land by value (exit $rc)"
fi
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/06-pgdb.log" 2>&1 || cannot "could not create $PG_DB"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/${PG_DB}-0001.sql" > /dev/null 2>&1 || cannot "baseline copy"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -q -f "/tmp/${PG_DB}-0001.sql" > "$OUT/06-baseline.log" 2>&1 || cannot "the baseline did not apply"
fi
if has ddl; then
  (cd "$API" && node scripts/postgres-boot/apply-raw-ddl.js "--report=$(winpath "$OUT/07-raw-ddl.json")") > "$OUT/07-raw-ddl.log" 2>&1 || fail "the raw DDL did not apply"
fi
if has load; then
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) > "$OUT/08-load.json" 2> "$OUT/08-load.err"
  rc=$?
  [ "$rc" -eq 0 ] || { tail -5 "$OUT/08-load.err" >&2; fail "the load failed (exit $rc)"; }
fi
MEASURE_RC=0
if has measure; then
  (cd "$API" && node scripts/m2/measure-isset-fields.mjs "--mongo=$LANE_MONGO/$SRC_DB?replicaSet=$REPLSET" "--pg=$PG_DB" "--out=$(winpath "$OUT/isset-salesinventoryitem-effective-to.json")" "--only=$ONLY") > "$OUT/09-isset-measure.log" 2>&1
  MEASURE_RC=$?
  cat "$OUT/09-isset-measure.log" >&2
  say "measure-isset-fields exit $MEASURE_RC"
fi
if has stop; then
  while read -r pid label; do
    [ -n "$pid" ] || continue
    powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null
    say "stopped $label (PID $pid)"
  done < "$PIDS"
  : > "$PIDS"
fi
if has dropdbs; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" > "$OUT/10-dropdb.log" 2>&1
fi
exit "$MEASURE_RC"
