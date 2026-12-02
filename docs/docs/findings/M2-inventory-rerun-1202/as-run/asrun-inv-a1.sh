#!/usr/bin/env bash
# M2 - THE m2-inventory LANE, FROM NOTHING, WITH ITS REPORT DESTINED FOR GIT.
#
# The 18 GET routes of admin/inventory and manager/inventory, taken in the step structure of
# retake-core-admin.sh: a mongod that did not exist, a source copy out of sukaan_b23_test (counts
# read back per collection), a PostgreSQL database dropped and created from empty, the committed
# baseline and raw DDL, the money gate, the migration TWICE with an in-PostgreSQL measurement after
# each (row counts + sha256 over to_jsonb(row)), the two harness sides each stating its identity from
# its live connection, and the comparator - run TWICE against the same databases.
#
#   bash apps/api/scripts/m2/retake-inventory.sh <outdir> [step ...]
#
# Steps: mongod replset source pgdb ddl money lane serve compare compare2 drift stop
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed the line, 1 = a step answered FAIL, 2 = a step
# could not answer. Every exit code is captured on its own line after the command that produced it.
set -u
export MSYS_NO_PATHCONV=1

HERE="/c/dev/m2-rrw-wt/apps/api/scripts/m2"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-inventory.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset source pgdb ddl money lane serve compare compare2 drift stop}"
mkdir -p "$OUT"

# ---- THIS LANE'S OWN RESOURCES -------------------------------------------------------------
MONGO_PORT=27441
REPLSET=rrwinv
DBPATH="C:/dev/m2-rrw-inv-a1-mongo"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=rrw_inv_a1_pg
HARNESS_MONGO_PORT=4841
HARNESS_PG_PORT=4842
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
# copy-source-collections.mjs: the shared fixture is READ, the lane's own mongod is written.
export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_inventory_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"
# migrate-inventory.mjs reads the LANE'S COPY (never the shared fixture) and writes both sides.
MIG_SOURCE_URL="$LANE_MONGO/?replicaSet=$REPLSET"
MIG_SOURCE_DB="m2_inventory_src"
export M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET"
export M2_MONGO_DB="m2_inventory_mongo"

export AB_MONGO_URL="$LANE_MONGO/m2_inventory_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_LANE=m2-inventory
export HARNESS_LANE=m2-inventory
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-INVENTORY-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-INVENTORY-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

SET_JSON="$HERE/model-set-inventory.json"
MODELS="$(node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).models.join(' '))" "$(winpath "$SET_JSON")")"
rc=$?
[ "$rc" -eq 0 ] || cannot "could not read the model set out of $SET_JSON"

# -- 1. a mongod that did not exist ----------------------------------------------------------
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
  say "mongod is PRIMARY of $REPLSET"
fi

# -- 2. the source, copied out of sukaan_b23_test, counts read back from the target ------------
if has source; then
  node "$(winpath "$HERE/mongo-collections-of-models.mjs")" $MODELS > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not read the MongoDB collection names out of the DMMF (exit $rc); see $OUT/03-collections.err"
  COLS="$(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ')"
  node "$(winpath "$HERE/copy-source-collections.mjs")" $COLS > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land for every collection (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s) landed"
fi

# -- 3. PostgreSQL from empty, then the committed baseline and the raw DDL ----------------------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/05-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/05-pgdb.log"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/rrw-inv-a1-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc)"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/rrw-inv-a1-0001.sql > "$OUT/06-baseline.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the baseline did not apply (exit $rc); see $OUT/06-baseline.log"
  say "$PG_DB dropped, created from empty, baseline applied"
fi

if has ddl; then
  node "$(winpath "$API/scripts/postgres-boot/apply-raw-ddl.js")" "--report=$(winpath "$OUT/07-raw-ddl.json")" > "$OUT/07-raw-ddl.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the raw DDL did not apply (exit $rc); see $OUT/07-raw-ddl.log"
  say "raw DDL applied"
fi

# -- 4. the money gate: every Float of every loaded model carries its verdict --------------------
if has money; then
  node "$(winpath "$HERE/assert-money-verdicts.mjs")" $MODELS > "$OUT/08-money-verdicts.json" 2> "$OUT/08-money-verdicts.err"
  rc=$?
  [ "$rc" -eq 2 ] && cannot "the money gate could not answer; see $OUT/08-money-verdicts.err"
  [ "$rc" -eq 0 ] || fail "a Float in the model set has no money verdict (exit $rc); see $OUT/08-money-verdicts.json"
  say "money gate: every Float carries its verdict"
fi

# -- 5. the migration twice, measured inside PostgreSQL after each, compared byte for byte -------
if has lane; then
  node "$(winpath "$HERE/render-measure-inventory.mjs")" > "$OUT/measure-inventory.sql" 2> "$OUT/09-render.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "rendering the measurement SQL failed (exit $rc)"
  docker cp "$(winpath "$OUT/measure-inventory.sql")" "$PG_CONTAINER:/tmp/rrw-inv-a1-measure.sql" > /dev/null 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER"
  for N in 1 2; do
    M2_SOURCE_MONGO_URL="$MIG_SOURCE_URL" M2_SOURCE_MONGO_DB="$MIG_SOURCE_DB" \
      node "$(winpath "$HERE/migrate-inventory.mjs")" "--report=$(winpath "$OUT/migrate-run$N.json")" > "$OUT/10-migrate-run$N.log" 2>&1
    rc=$?
    [ "$rc" -eq 0 ] || fail "migration run $N failed (exit $rc); see $OUT/10-migrate-run$N.log"
    docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -f /tmp/rrw-inv-a1-measure.sql > "$OUT/measure-run$N.txt" 2> "$OUT/measure-run$N.err"
    rc=$?
    [ "$rc" -eq 0 ] || fail "measuring after run $N failed (exit $rc)"
    say "load $N applied and measured"
  done
  cmp "$OUT/measure-run1.txt" "$OUT/measure-run2.txt" > "$OUT/byte-identical-cmp.txt" 2>&1
  rc=$?
  printf 'cmp measure-run1.txt measure-run2.txt -> exit %s, %s byte(s) of diff output above this line\n' "$rc" "$(wc -c < "$OUT/byte-identical-cmp.txt" | tr -d ' ')" >> "$OUT/byte-identical-cmp.txt"
  [ "$rc" -eq 0 ] || fail "load 2 did not reproduce load 1; see $OUT/byte-identical-cmp.txt"
  node "$(winpath "$HERE/coverage-inventory.mjs")" "$(winpath "$SET_JSON")" "$(winpath "$OUT/migrate-run2.json")" "$(winpath "$OUT/measure-run2.txt")" > "$OUT/11-coverage.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "legacy_id coverage does not equal the source; see $OUT/11-coverage.txt"
  say "lane: load 1 and load 2 agree byte for byte (counts and in-PostgreSQL checksums), legacy_id covers every source row"
fi

# -- 6. the two harness sides, each stating its identity from its live connection --------------
if has serve; then
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/12-serve.log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then tail -30 "$OUT/12-serve.log" >&2; cannot "a harness side never stated its identity (exit $rc)"; fi
  {
    printf 'mongo-side    %s/__harness/identity -> %s\n' "$AB_MONGO_BASE" "$(curl -s --max-time 5 "$AB_MONGO_BASE/__harness/identity")"
    printf 'postgres-side %s/__harness/identity -> %s\n' "$AB_POSTGRES_BASE" "$(curl -s --max-time 5 "$AB_POSTGRES_BASE/__harness/identity")"
    grep -h "live database identity\|lane: \|route table:" "$OUT/serve/harness-mongo.log" "$OUT/serve/harness-postgres.log"
  } > "$OUT/harness-identities.txt"
  cat "$OUT/harness-identities.txt" >&2
fi

# -- 7. the comparator, twice. Verdict = the report's own field AND the exit code, agreeing -----
compare_once() {
  local N="$1"
  local REPORT="$OUT/comparator-report-run$N.json"
  rm -f "$REPORT"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     "--expected=$(winpath "$HERE/expected-differences-inventory.json")" \
     "--report=$(winpath "$REPORT")" ${M2_COMPARATOR_ARGS:-}) > "$OUT/comparator-run$N.log" 2>&1
  local crc=$?
  say "comparator run $N exit code: $crc"
  [ -f "$REPORT" ] || { tail -25 "$OUT/comparator-run$N.log" >&2; cannot "comparator run $N produced NO report, so exit $crc is not a verdict"; }
  local V
  V=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$REPORT")")
  [ $? -eq 0 ] || cannot "comparator run $N report is not JSON"
  case "$V:$crc" in
    PASS:0) say "comparator run $N: report verdict PASS and exit code 0 - the two channels agree" ;;
    FAIL:1) tail -25 "$OUT/comparator-run$N.log" >&2; say "comparator run $N: FAIL and exit 1 - the channels agree"; exit 1 ;;
    *) cannot "comparator run $N: THE TWO CHANNELS DISAGREE: report says $V, exit code is $crc" ;;
  esac
}
if has compare; then compare_once 1; fi
if has compare2; then compare_once 2; fi

# -- 8. did the comparator's reads write anything? (the premise of run 2 being a stability proof) -
if has drift; then
  MSYS_NO_PATHCONV=1 docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -f /tmp/rrw-inv-a1-measure.sql > "$OUT/measure-after-comparator.txt" 2> "$OUT/measure-after-comparator.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not measure PostgreSQL after the comparator runs"
  cmp "$OUT/measure-run2.txt" "$OUT/measure-after-comparator.txt" > "$OUT/reads-wrote-nothing.txt" 2>&1
  prc=$?
  printf 'PostgreSQL: cmp measure-run2.txt measure-after-comparator.txt -> exit %s\n' "$prc" >> "$OUT/reads-wrote-nothing.txt"
  node "$(winpath "$HERE/reads-wrote-nothing-inventory.mjs")" >> "$OUT/reads-wrote-nothing.txt" 2>&1
  mrc=$?
  cat "$OUT/reads-wrote-nothing.txt" >&2
  [ "$mrc" -eq 2 ] && cannot "the MongoDB drift probe could not answer"
  [ "$prc" -eq 0 ] && [ "$mrc" -eq 0 ] || fail "the comparator's reads changed a database (postgres cmp $prc, mongo probe $mrc); see $OUT/reads-wrote-nothing.txt"
  say "drift: neither database was changed by the comparator's reads"
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/13-stop.log" 2>&1 || true
  cat "$OUT/13-stop.log" >&2 || true
  # and the lane's own mongod, by asking it to shut down (its port is then checked free)
  (cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1,force:true})}catch(e){}process.exit(0)})();setTimeout(()=>process.exit(0),15000)" "mongodb://127.0.0.1:$MONGO_PORT") >> "$OUT/13-stop.log" 2>&1
  sleep 3
  if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then say "the lane mongod on $MONGO_PORT is still listening"; else say "the lane mongod on $MONGO_PORT is stopped"; fi
fi

say ""
say "RETAKE-INVENTORY-PASS: $STEPS"
exit 0
