#!/usr/bin/env bash
# M2 - THE m2-tenancy-people LANE (tickets 46 and 61), FROM NOTHING: all 24 of the ticket's read routes
# compared (admin/ and manager/ tenants, users, unit-types, unit-assignments, facilities, admin/persons).
# Five manager reads MongoDB itself answers 500 are compared under the owner's ruling #25(a): their
# 500-vs-PostgreSQL difference is declared in expected-differences-tenancy-people.json (lane-mounts.ts says why).
#
# A copy of retake-leases.sh (PR #20) on this lane's own resources - mongod 27341, replica set m2ten,
# dbpath C:/dev/m2-ten-mongo, PostgreSQL m2_tenancy_pg, harness 4741/4742 - with nothing else changed
# but the lane's own files. The step structure, with the `drift` step (did the comparator's reads write anything?):
# a mongod on a dbpath that did not exist, the model set's collections copied out of sukaan_b23_test
# (counts read back), a PostgreSQL database dropped and created from empty, the committed baseline
# and the raw DDL, the money gate, the lane's loader TWICE with an in-PostgreSQL measurement after
# each (row counts + sha256 over to_jsonb(row)) compared with cmp, the two harness sides each stating
# its identity from its live connection (clock frozen on BOTH), and the comparator TWICE.
#
# No seed step: the source already holds what these routes read - 32 Tenants, 14 Users, 8 Persons,
# 4 UnitTypes, 48 Ownerships, 33 Leases. Premises that are MISSING are declared, not manufactured:
# the source holds 0 Facility rows and no Document attached to a Tenant (see the findings README).
#
#   bash apps/api/scripts/m2/retake-tenancy-people.sh <outdir> [step ...]
#
# Steps: mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift stop
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed, 1 = a step answered FAIL, 2 = a step could
# not answer. Every exit code is captured into a variable on its own line; 2 is never reported as 1.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-tenancy-people.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift stop}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

# ---- THIS LANE'S OWN RESOURCES -----------------------------------------------------------------
# Ticket 68 re-run: overridable the way retake-auth-audit.sh's M2_AUD_* are, so a worker can take
# this lane on ITS OWN resources (t68 used M2_TEN_MONGO_PORT=27371, dbpath under C:/dev/t68-dbs,
# M2_TEN_PG_DB=t68_tenancy_pg, harness 4875/4876) without touching the lane's defaults.
# The container temp files are now /tmp/${PG_DB}-0001.sql and /tmp/${PG_DB}-measure.sql - so with
# everything unset they are /tmp/m2_tenancy_pg-*.sql, not the old /tmp/m2ten-*.sql. INTENTIONAL
# and harmless: they are scratch copies inside the container, recreated by every run, and the
# per-database name is what stops two concurrent lanes overwriting each other's.
MONGO_PORT="${M2_TEN_MONGO_PORT:-27341}"
REPLSET=m2ten
DBPATH="${M2_TEN_DBPATH:-C:/dev/m2-ten-mongo}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_TEN_PG_DB:-m2_tenancy_pg}"
HARNESS_MONGO_PORT="${M2_TEN_HARNESS_MONGO_PORT:-4741}"
HARNESS_PG_PORT="${M2_TEN_HARNESS_PG_PORT:-4742}"
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
# copy-source-collections.mjs: the shared fixture is READ, the lane's own mongod is written.
export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_tenancy_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"
export M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET"

# fixture-lane.ts reads the LANE'S COPY (never the shared fixture) and writes both compared sides.
export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_tenancy_src?replicaSet=$REPLSET"
export AB_SOURCE_MONGO_DB="m2_tenancy_src"
export AB_MONGO_DB="m2_tenancy_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_tenancy_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
# #121: m2-tenancy-people is SPLIT (scripts/postgres-boot/lanes/): m2-tenancy-people-module mounts the buildings/core module's
# routers and nothing else, m2-tenancy-people-rest the rest. A from-nothing retake takes ONE half, named by
# RETAKE_LANE; the declarations file is the old lane's, and the comparator sets aside the other half's.
case "${RETAKE_LANE:-}" in
  m2-tenancy-people-module|m2-tenancy-people-rest) ;;
  *) printf '%s\n' "RETAKE-TENANCY-PEOPLE-CANNOT-ANSWER: set RETAKE_LANE=m2-tenancy-people-module or m2-tenancy-people-rest (#121 split m2-tenancy-people; got '${RETAKE_LANE:-}')" >&2; exit 2 ;;
esac
export AB_LANE="$RETAKE_LANE"
export HARNESS_LANE="$RETAKE_LANE"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

AB_FIXTURE_MODELS="$(tr -d '\r' < "$HERE/model-set-tenancy-people.txt" | grep -v '^#' | grep -v '^$' | paste -sd, -)"
export AB_FIXTURE_MODELS

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/tenancy-people-opaque-ids.json")"

say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-TENANCY-PEOPLE-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-TENANCY-PEOPLE-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
MODEL_ARGS="$(printf '%s' "$AB_FIXTURE_MODELS" | tr ',' ' ')"

# -- 1. a mongod that did not exist, on a dbpath that did not exist -----------------------------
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

# -- 1b. both lane databases DROPPED, on the lane's own mongod only --------------------------
if has dropdbs; then
  M2_DROP_PREFIX=m2_tenancy_ node "$(winpath "$HERE/drop-lane-databases.mjs")" m2_tenancy_src m2_tenancy_mongo > "$OUT/02b-dropdbs.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop the lane's databases (exit $rc); see $OUT/02b-dropdbs.log"
  say "lane databases: $(tr '\n' ' ' < "$OUT/02b-dropdbs.log")"
fi

# -- 2. the source: the model set's collections of sukaan_b23_test, counts read back ------------
if has source; then
  node "$(winpath "$HERE/mongo-collections-of-models.mjs")" $MODEL_ARGS > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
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
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/${PG_DB}-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc)"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/${PG_DB}-0001.sql > "$OUT/06-baseline.log" 2>&1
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

# -- 4. the lane: the money gate, two loads, two measurements inside PostgreSQL, cmp -------------
load() {
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) \
    > "$OUT/08-load$1.json" 2> "$OUT/08-load$1.err"
}
measure() {
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 \
    -f /tmp/${PG_DB}-measure.sql > "$OUT/$1" 2> "$OUT/$1.err"
}
if has lane; then
  node "$(winpath "$HERE/assert-money-verdicts.mjs")" $MODEL_ARGS > "$OUT/08-money-verdicts.json" 2> "$OUT/08-money-verdicts.err"
  rc=$?
  [ "$rc" -eq 2 ] && cannot "the money gate could not answer; see $OUT/08-money-verdicts.err"
  [ "$rc" -eq 0 ] || fail "a Float in the model set has no money verdict (exit $rc); see $OUT/08-money-verdicts.json"
  say "money gate: every Float carried by this lane has a verdict, and none is transformed"
  node "$(winpath "$HERE/render-measure-sql.mjs")" $MODEL_ARGS > "$OUT/measure.sql" 2> "$OUT/measure-render.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "rendering the measurement SQL failed (exit $rc); see $OUT/measure-render.err"
  docker cp "$(winpath "$OUT/measure.sql")" "$PG_CONTAINER:/tmp/${PG_DB}-measure.sql" > /dev/null 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER"
  for N in 1 2; do
    load "$N"
    rc=$?
    if [ "$rc" -ne 0 ]; then tail -5 "$OUT/08-load$N.err" >&2; fail "load $N failed (exit $rc); see $OUT/08-load$N.err"; fi
    measure "measure-run$N.txt"
    rc=$?
    [ "$rc" -eq 0 ] || cannot "measuring after load $N failed (exit $rc); see $OUT/measure-run$N.txt.err"
    say "load $N applied and measured"
  done
  cmp "$OUT/measure-run1.txt" "$OUT/measure-run2.txt" > "$OUT/byte-identical-cmp.txt" 2>&1
  rc=$?
  printf 'cmp measure-run1.txt measure-run2.txt -> exit %s, %s byte(s) of diff output above this line\n' "$rc" "$(wc -c < "$OUT/byte-identical-cmp.txt" | tr -d ' ')" >> "$OUT/byte-identical-cmp.txt"
  [ "$rc" -eq 0 ] || fail "load 2 did not reproduce load 1; see $OUT/byte-identical-cmp.txt"
  say "load 1 and load 2 agree on every row count AND every in-PostgreSQL checksum"
fi

# -- 5. the two harness sides, each stating its identity from its live connection --------------
if has serve; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/09-prestop.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "a harness port was held before serving and would not free; see $OUT/09-prestop.log"
  # THE CLOCK, frozen on BOTH sides at one declared instant (freeze-clock.cjs says why). Harness only.
  HARNESS_FROZEN_NOW="${HARNESS_FROZEN_NOW:-2026-12-01T12:00:00.000Z}" \
  NODE_OPTIONS="--require $(winpath "$HERE/freeze-clock.cjs")" \
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" HARNESS_MOUNTS="$HARNESS_LANE" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/09-serve.log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then tail -30 "$OUT/09-serve.log" >&2; cannot "a harness side never stated its identity (exit $rc)"; fi
  : > "$OUT/harness-identities.txt"
  for side in "mongo:$HARNESS_MONGO_PORT" "postgres:$HARNESS_PG_PORT"; do
    printf '%s side, http://127.0.0.1:%s/__harness/identity, read from its live connection before any request:\n' "${side%%:*}" "${side##*:}" >> "$OUT/harness-identities.txt"
    curl -s --max-time 5 "http://127.0.0.1:${side##*:}/__harness/identity" >> "$OUT/harness-identities.txt"
    rc=$?
    [ "$rc" -eq 0 ] || cannot "the ${side%%:*} side would not state its identity (curl exit $rc)"
    printf '\n' >> "$OUT/harness-identities.txt"
  done
  grep -h 'live database identity\|lane: \|route table:' "$OUT/serve/harness-mongo.log" "$OUT/serve/harness-postgres.log" >> "$OUT/harness-identities.txt"
  printf 'harness clock on both sides: Date.now() and new Date() frozen at %s by scripts/m2/freeze-clock.cjs (NODE_OPTIONS --require); harness only.\n' "${HARNESS_FROZEN_NOW:-2026-12-01T12:00:00.000Z}" >> "$OUT/harness-identities.txt"
  cat "$OUT/harness-identities.txt" >&2
fi

# -- 6. the comparator, twice. Verdict = the report's own field AND the exit code, agreeing -----
compare_once() {
  local N="$1"
  local REPORT="$OUT/comparator-report-run$N.json"
  rm -f "$REPORT"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     "--expected=$(winpath "$HERE/expected-differences-tenancy-people.json")" \
     "--report=$(winpath "$REPORT")" ${M2_COMPARATOR_ARGS:-}) > "$OUT/comparator-run$N.log" 2>&1
  local crc=$?
  say "comparator run $N exit code: $crc"
  case " ${M2_COMPARATOR_ARGS:-} " in
    *" --record "*)
      [ "$crc" -eq 2 ] || cannot "a --record run must exit 2 and this one exited $crc"
      say "recording run: exit 2 as designed. A RECORDING RUN IS NOT A VERDICT."
      exit 2 ;;
  esac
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
if has compare2; then
  compare_once 2
  node "$(winpath "$HERE/compare-two-reports.mjs")" "$(winpath "$OUT/comparator-report-run1.json")" "$(winpath "$OUT/comparator-report-run2.json")" \
    > "$OUT/11-stability.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the verdict is not stable across two runs (exit $rc); see $OUT/11-stability.txt"
  cat "$OUT/11-stability.txt" >&2
fi

# -- 7. did the comparator's reads write anything? (the premise of run 2 being a stability proof) -
if has drift; then
  measure "measure-after-comparator.txt"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not measure PostgreSQL after the comparator runs"
  cmp "$OUT/measure-run2.txt" "$OUT/measure-after-comparator.txt" > "$OUT/reads-wrote-nothing.txt" 2>&1
  prc=$?
  printf 'PostgreSQL: cmp measure-run2.txt measure-after-comparator.txt -> exit %s\n' "$prc" >> "$OUT/reads-wrote-nothing.txt"
  node "$(winpath "$HERE/reads-wrote-nothing-tenancy-people.mjs")" >> "$OUT/reads-wrote-nothing.txt" 2>&1
  mrc=$?
  cat "$OUT/reads-wrote-nothing.txt" >&2
  [ "$mrc" -eq 2 ] && cannot "the MongoDB drift probe could not answer"
  [ "$prc" -eq 0 ] && [ "$mrc" -eq 0 ] || fail "the comparator's reads changed a database (postgres cmp $prc, mongo probe $mrc); see $OUT/reads-wrote-nothing.txt"
  say "drift: neither database was changed by the comparator's reads"
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/12-stop.log" 2>&1 || true
  cat "$OUT/12-stop.log" >&2 || true
  (cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1,force:true})}catch(e){}process.exit(0)})();setTimeout(()=>process.exit(0),15000)" "mongodb://127.0.0.1:$MONGO_PORT") >> "$OUT/12-stop.log" 2>&1
  sleep 3
  if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then say "the lane mongod on $MONGO_PORT is still listening"; else say "the lane mongod on $MONGO_PORT is stopped"; fi
fi

say ""
say "RETAKE-TENANCY-PEOPLE-PASS: $STEPS"
exit 0
