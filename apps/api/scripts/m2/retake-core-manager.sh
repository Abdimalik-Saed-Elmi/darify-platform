#!/usr/bin/env bash
# M2 - THE m2-core-manager LANE (27 read routes), FROM NOTHING, as ONE committed driver (ticket 53).
#
# Until now this lane was taken by hand, from a transcript (M2-core-manager-order-control-0618/
# HOW-THIS-WAS-RUN.sh on m2-cm-order-control-lane3). This is that transcript's step order, unchanged,
# made a script with retake-utility-billing.sh's verdict discipline, on resources no other lane holds:
# mongod 27253, replica set m2cm53, dbpath C:/dev/m2-cm53-mongo (must not exist), MongoDB db
# m2_core_manager_mongo_t53, PostgreSQL db m2_core_manager_pg_t53 (dropped and created from empty),
# harness 4791/4792.
#
#   bash apps/api/scripts/m2/retake-core-manager.sh <outdir> [step ...]
#
# Ticket 58: every resource above can be overridden (M2_CM_MONGO_PORT, M2_CM_REPLSET, M2_CM_DBPATH,
# M2_CM_MONGO_DB, M2_CM_PG_DB, M2_CM_HARNESS_MONGO_PORT, M2_CM_HARNESS_PG_PORT) so two from-nothing
# builds can be taken side by side; unset, the driver uses exactly the resources it always did.
#
# Steps: mongod replset pgdb ddl migrate serve compare compare2 stop
#   migrate  = the lane's OWN runner, run-core-manager.sh (migration twice, measured in PostgreSQL,
#              cmp run 1 vs run 2, legacy_id coverage) - its exit code is that step's verdict
#   compare  = the lane's OWN comparator runner, run-comparator-core-manager.sh
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed, 1 = a step answered FAIL, 2 = a step could not
# answer. Every exit code is captured into a variable on its own line.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-core-manager.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset pgdb ddl migrate serve compare compare2 stop}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

MONGO_PORT="${M2_CM_MONGO_PORT:-27253}"
REPLSET="${M2_CM_REPLSET:-m2cm53}"
DBPATH="${M2_CM_DBPATH:-C:/dev/m2-cm53-mongo}"
MDB="${M2_CM_MONGO_DB:-m2_core_manager_mongo_t53}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_CM_PG_DB:-m2_core_manager_pg_t53}"
HARNESS_MONGO_PORT="${M2_CM_HARNESS_MONGO_PORT:-4791}"
HARNESS_PG_PORT="${M2_CM_HARNESS_PG_PORT:-4792}"
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT" M2_LANE_REPLSET="$REPLSET"
# run-core-manager.sh / migrate-core-manager.mjs: the shared fixture is READ, this lane's mongod written.
# Ticket 69: both overridable, so a PLANTED re-run can read a LANE-LOCAL copy of the fixture (the
# plant writes the copy, never the shared fixture). Unset, the driver reads the shared fixture as always.
export M2_SOURCE_MONGO_URL="${M2_CM_SOURCE_MONGO_URL:-mongodb://127.0.0.1:27017}" M2_SOURCE_MONGO_DB="${M2_CM_SOURCE_MONGO_DB:-sukaan_b23_test}"
export M2_MONGO_URL="mongodb://127.0.0.1:$MONGO_PORT/?replicaSet=$REPLSET" M2_MONGO_DB="$MDB"
export M2_PG_DB="$PG_DB"
export DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
# run-comparator-core-manager.sh honours these; the JWT secret is its own default, so both agree.
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT" AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export AB_MONGO_URL="mongodb://127.0.0.1:$MONGO_PORT/$MDB?replicaSet=$REPLSET"
export AB_POSTGRES_URL="$DATABASE_URL_POSTGRES"
export JWT_SECRET_KEY="m2-core-manager-harness-jwt-secret-key-not-a-real-one"
# serve-aggregate.ts mounts by HARNESS_LANE (default m1c); serve-both.sh only sets HARNESS_MOUNTS.
# #121: m2-core-manager is SPLIT (scripts/postgres-boot/lanes/): m2-core-manager-module mounts the buildings/core module's
# routers and nothing else, m2-core-manager-rest the rest. A from-nothing retake takes ONE half, named by
# RETAKE_LANE; the declarations file is the old lane's, and the comparator sets aside the other half's.
case "${RETAKE_LANE:-}" in
  m2-core-manager-module|m2-core-manager-rest) ;;
  *) printf '%s\n' "RETAKE-CORE-MANAGER-CANNOT-ANSWER: set RETAKE_LANE=m2-core-manager-module or m2-core-manager-rest (#121 split m2-core-manager; got '${RETAKE_LANE:-}')" >&2; exit 2 ;;
esac
export HARNESS_LANE="$RETAKE_LANE"
export AB_LANE="$RETAKE_LANE"  # run-comparator-core-manager.sh compares the same half

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-CORE-MANAGER-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-CORE-MANAGER-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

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
  [ "$ok" -eq 1 ] || cannot "mongod never listened on $MONGO_PORT"
  say "mongod listening on $MONGO_PORT, dbpath $DBPATH"
fi
if has replset; then
  node "$(winpath "$HERE/init-lane-replica-set.mjs")" > "$OUT/02-replset.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the lane mongod did not become PRIMARY of $REPLSET (exit $rc)"
  say "mongod is PRIMARY of $REPLSET"
fi
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/03-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc)"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/$PG_DB-0001.sql" > /dev/null 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline (exit $rc)"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -q -f "/tmp/$PG_DB-0001.sql" > "$OUT/03-baseline.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the baseline did not apply (exit $rc)"
  say "$PG_DB dropped, created from empty, baseline applied"
fi
if has ddl; then
  (cd "$API" && node scripts/postgres-boot/apply-raw-ddl.js "--report=$(winpath "$OUT/raw-ddl.json")") > "$OUT/04-raw-ddl.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the raw DDL did not apply (exit $rc)"
  say "raw DDL applied"
fi
# TICKET 78's FIXTURE-STATE GATE, on whatever source this driver is pointed at.
#
# THE REVIEW OF PR #67 FOUND THE ONE DRIVER THE GATE COULD NOT SEE. Every other lane takes its copy
# through scripts/m2/copy-source-collections.mjs, which refuses a ragged copy; this one is its own
# body and migrate-core-manager.mjs reads M2_SOURCE_MONGO_* DIRECTLY, so it never passes through
# that check. No live defect - unset, it reads the shared fixture, which is normalised - but ticket
# 69's own override (M2_CM_SOURCE_MONGO_DB, for a planted lane-local copy) would go UNGATED, and a
# planted copy taken from a stale dump is exactly the case the owner's ruling is about.
#
# So the gate is asked here, against the source this run will actually read, before it reads it.
if has migrate; then
  node "$(winpath "$HERE/gate-fixture-normalised.mjs")" "$M2_SOURCE_MONGO_URL" "$M2_SOURCE_MONGO_DB"     "--report=$(winpath "$OUT/04b-fixture-gate.json")" > "$OUT/04b-fixture-gate.log" 2>&1
  rc=$?
  [ "$rc" -eq 2 ] && cannot "the fixture-state gate could not answer for $M2_SOURCE_MONGO_DB (exit 2); see $OUT/04b-fixture-gate.log"
  if [ "${M2_CM_FIXTURE_GATE:-enforce}" = "report" ]; then
    say "fixture state of $M2_SOURCE_MONGO_DB: exit $rc, REPORTED AND NOT ENFORCED (M2_CM_FIXTURE_GATE=report)"
  elif [ "$rc" -ne 0 ]; then
    tail -14 "$OUT/04b-fixture-gate.log" >&2
    fail "THE SOURCE THIS LANE READS ($M2_SOURCE_MONGO_DB) IS NOT NORMALISED (exit $rc). A missing field and an explicit null are not the same thing in it, so a { field: null } filter answers differently on the two engines and this lane's declarations cannot be read. Run ticket 78's backfill on it (scripts/m2/backfill-optional-nulls.mjs, reversible by its journal); see $OUT/04b-fixture-gate.json."
  else
    say "fixture state of $M2_SOURCE_MONGO_DB: NORMALISED (exit 0)"
  fi
fi

if has migrate; then
  bash "$HERE/run-core-manager.sh" "$(winpath "$OUT/migrate")" > "$OUT/05-migrate.log" 2>&1
  rc=$?
  cat "$OUT/05-migrate.log" >&2
  [ "$rc" -eq 0 ] || { [ "$rc" -eq 2 ] && cannot "run-core-manager.sh could not answer"; fail "run-core-manager.sh exit $rc"; }
  say "migration: run-core-manager.sh exit 0 (run 1 = run 2, legacy_id coverage)"
fi
if has serve; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/06-prestop.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "a harness port was held before serving and would not free"
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" HARNESS_MOUNTS="$HARNESS_LANE" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/06-serve.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || { tail -30 "$OUT/06-serve.log" >&2; cannot "a harness side never stated its identity (exit $rc)"; }
  : > "$OUT/harness-identities.txt"
  for p in "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT"; do
    curl -s --max-time 5 "http://127.0.0.1:$p/__harness/identity" >> "$OUT/harness-identities.txt"
    rc=$?
    [ "$rc" -eq 0 ] || cannot "harness $p would not state its identity (curl exit $rc)"
    printf '\n' >> "$OUT/harness-identities.txt"
  done
  grep -h 'live database identity\|lane: \|route table:' "$OUT/serve/harness-mongo.log" "$OUT/serve/harness-postgres.log" >> "$OUT/harness-identities.txt"
  cat "$OUT/harness-identities.txt" >&2
fi
compare_once() {
  local N="$1" D="$OUT/compare$1"
  bash "$HERE/run-comparator-core-manager.sh" "$(winpath "$D")" ${M2_COMPARATOR_ARGS:-} > "$OUT/07-compare$N.log" 2>&1
  local crc=$?
  say "comparator run $N exit code: $crc"
  case " ${M2_COMPARATOR_ARGS:-} " in *" --record "*) [ "$crc" -eq 2 ] || cannot "a --record run must exit 2"; say "recording run: NOT A VERDICT"; exit 2 ;; esac
  [ -f "$D/comparator-report.json" ] || cannot "comparator run $N produced NO report, so exit $crc is not a verdict"
  local V
  V=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$D/comparator-report.json")")
  case "$V:$crc" in
    PASS:0) say "comparator run $N: report verdict PASS and exit code 0 - the two channels agree" ;;
    FAIL:1) tail -25 "$D/comparator.log" >&2; say "comparator run $N: FAIL and exit 1"; exit 1 ;;
    *) cannot "comparator run $N: THE TWO CHANNELS DISAGREE: report says $V, exit code is $crc" ;;
  esac
}
if has compare; then compare_once 1; fi
if has compare2; then
  compare_once 2
  node "$(winpath "$HERE/compare-two-reports.mjs")" "$(winpath "$OUT/compare1/comparator-report.json")" "$(winpath "$OUT/compare2/comparator-report.json")" > "$OUT/stability.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the verdict is not stable across two runs (exit $rc)"
  cat "$OUT/stability.txt" >&2
fi
if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/09-stop.log" 2>&1 || true
  (cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1,force:true})}catch(e){}process.exit(0)})();setTimeout(()=>process.exit(0),15000)" "mongodb://127.0.0.1:$MONGO_PORT") >> "$OUT/09-stop.log" 2>&1
  sleep 3
  if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then say "the lane mongod on $MONGO_PORT is still listening"; else say "the lane mongod on $MONGO_PORT is stopped"; fi
fi
say ""
say "RETAKE-CORE-MANAGER-PASS: $STEPS"
exit 0
