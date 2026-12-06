#!/usr/bin/env bash
# M2 ticket 66 - THE m2-core-admin LANE, FROM NOTHING, ported from origin/m2-core-admin-retake-0735
# (6002c6a3): the 34 read routes of admin/buildings (9, incl. buildings/:buildingId/businesses),
# admin/units (9, incl. units/:unitId/reservations/links), global/company (7), admin/owners (5),
# global/companies (3) and admin/units-of-measure (1).
#
# THIS IS retake-owner-tenant-financials.sh, unchanged in its steps and its verdict discipline, on
# ticket 66's resources and this lane's own declarations, with ONE step substituted: `drift` is the
# lane's OWN declared-drift check (compare-row-counts.mjs --declared=declared-drift-core-admin.json),
# not the reads-wrote-nothing probe, because THREE OF THIS LANE'S READ ROUTES WRITE (the occupancy
# cache and the unit event log - the branch's declared-drift.json, carried forward byte-for-byte) and a
# probe that requires no write would fail by design. The loader is main's fixture-lane.ts, which is
# that branch's own fixture.ts plus two opt-in additions this lane does not declare.
#
# Carried byte-for-byte from the branch (git hash-object = branch blob):
#   ../ab-comparator/lane-m2-core-admin.ts  6331189f (+ a marked ticket-66 adapter APPENDED below it)
#   core-admin-opaque-ids.json  e023b294 · expected-differences-core-admin.json  aa0f12ac
#   difference-reasons-core-admin.json (branch difference-reasons.json) · declared-drift-core-admin.json (branch declared-drift.json)
#
#   bash apps/api/scripts/m2/retake-core-admin.sh <outdir> [step ...]
#
# Steps: mongod replset dropdbs source plant pgdb ddl lane serve compare drift stop
#
# TICKET 92: `plant` IS A DEFAULT STEP. expected-differences-core-admin.json was RECORDED by ticket 69
# on a build carrying plant-building-less-unit.mjs (T69_PLANT_OWNERSHIP=1), and ticket 69 ran that
# plant from a wrapper beside its evidence, not from this driver. The ticket-78 post-backfill wave ran
# this driver as it stood, so it built the lane WITHOUT the plant and every one of the 33 order classes
# on GET /api/v1/admin/units came back with exactly the membersSha it had BEFORE ticket 69 re-recorded
# it (measured: docs/docs/findings/M2-ticket92-post-backfill-chart-and-units/units/). A driver that
# can be run without the state its declarations were recorded on is the defect; the step is now here.
#
# ONE COMPARATOR PASS PER FROM-NOTHING RETAKE, as the branch ran it (its retake-core-admin.sh:30): the
# lane's reads WRITE (93 UnitEvent rows on PostgreSQL in one pass, the declared drift), so a second pass
# over the same databases finds the starting point gone and CANNOT ANSWER (measured at ticket 66:
# "UnitEvent mongo=109 postgres=202"). Stability is proved instead by TWO FROM-NOTHING RETAKES whose
# reports compare-two-reports.mjs finds identical. `compare2` stays available as a step, not a default.
# THE REFUSAL IS STRUCTURAL, not only measured: UnitEvent is in this lane's model set, and run.ts refuses to
# compare when any fixture model's counts differ between the sides (run.ts:453-457, "the two sides do not hold
# the same starting point") - so ANY pass that writes a UnitEvent guarantees the next pass cannot answer. The
# one measurement quoted above was taken by hand at ticket 66 and is NOT a committed artifact.
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed, 1 = a step answered FAIL, 2 = a step could
# not answer. Every exit code is captured into a variable on its own line; 2 is never reported as 1.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-core-admin.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset dropdbs source plant pgdb ddl lane serve compare drift stop}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

# ---- THIS LANE'S OWN RESOURCES -----------------------------------------------------------------
MONGO_PORT="${P66_MONGO_PORT:-27451}"
REPLSET="${P66_REPLSET:-m2p66}"
DBPATH="${P66_DBPATH:-C:/dev/m2-p66-core-admin-mongo}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${P66_PG_DB:-m2_p66_core_admin_pg}"  # ticket 69: overridable, so a planted re-run can hold its own PostgreSQL database (t69_*) beside the lane's own
HARNESS_MONGO_PORT="${P66_HARNESS_MONGO_PORT:-4851}"
HARNESS_PG_PORT="${P66_HARNESS_PG_PORT:-4852}"
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
# copy-source-collections.mjs: the shared fixture is READ, the lane's own mongod is written.
# P66_SOURCE_MONGO_URI: the shared fixture, unless it is down (2 Dec 2026: a read-only copy of its dbpath, see the ticket-66 README).
export M2_SOURCE_MONGO_URI="${P66_SOURCE_MONGO_URI:-mongodb://127.0.0.1:27017}"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_p66_core_admin_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"
export M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET"

# fixture-lane.ts reads the LANE'S COPY (never the shared fixture) and writes both compared sides.
export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_p66_core_admin_src?replicaSet=$REPLSET"
export AB_SOURCE_MONGO_DB="m2_p66_core_admin_src"
export AB_MONGO_DB="m2_p66_core_admin_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_p66_core_admin_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
# #121: m2-core-admin is SPLIT (scripts/postgres-boot/lanes/): m2-core-admin-module mounts the buildings/core module's
# routers and nothing else, m2-core-admin-rest the rest. A from-nothing retake takes ONE half, named by
# RETAKE_LANE; the declarations file is the old lane's, and the comparator sets aside the other half's.
case "${RETAKE_LANE:-}" in
  m2-core-admin-module|m2-core-admin-rest) ;;
  *) printf '%s\n' "RETAKE-CORE-ADMIN-CANNOT-ANSWER: set RETAKE_LANE=m2-core-admin-module or m2-core-admin-rest (#121 split m2-core-admin; got '${RETAKE_LANE:-}')" >&2; exit 2 ;;
esac
export AB_LANE="$RETAKE_LANE"
export HARNESS_LANE="$RETAKE_LANE"
# The drift ONE pass writes is per half: GET /units/:unitId/assignment (the rest) appends the UnitEvent
# corrections (declared-drift-core-admin.json, unchanged); the module half declares none.
case "$RETAKE_LANE" in
  m2-core-admin-module) DRIFT_DECLARED="declared-drift-core-admin-module.json" ;;
  *) DRIFT_DECLARED="declared-drift-core-admin.json" ;;
esac
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

AB_FIXTURE_MODELS="$(tr -d '\r' < "$HERE/model-set-core-admin.txt" | grep -v '^#' | grep -v '^$' | paste -sd, -)"
export AB_FIXTURE_MODELS

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/core-admin-opaque-ids.json")"

say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-CORE-ADMIN-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-CORE-ADMIN-CANNOT-ANSWER: $*"; exit 2; }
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
  M2_DROP_PREFIX=m2_p66_ node "$(winpath "$HERE/drop-lane-databases.mjs")" m2_p66_core_admin_src m2_p66_core_admin_mongo > "$OUT/02b-dropdbs.log" 2>&1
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

# -- 2b. ticket 69's building-less Unit, planted in the LANE COPY (ticket 92: a default step) -----
if has plant; then
  T69_PLANT_OWNERSHIP=1 node "$(winpath "$HERE/plant-building-less-unit.mjs")" > "$OUT/04c-plant-building-less-unit.json" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || { [ "$rc" -eq 2 ] && cannot "the plant could not answer (exit 2); see $OUT/04c-plant-building-less-unit.json"; fail "the plant did not land (exit $rc); see $OUT/04c-plant-building-less-unit.json"; }
  say "plant: ticket 69's building-less Unit landed in $M2_LANE_MONGO_SRC_DB (exit 0)"
fi

# -- 3. PostgreSQL from empty, then the committed baseline and the raw DDL ----------------------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/05-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/05-pgdb.log"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/m2p66-core-admin-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc)"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/m2p66-core-admin-0001.sql > "$OUT/06-baseline.log" 2>&1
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
    -f /tmp/m2p66-core-admin-measure.sql > "$OUT/$1" 2> "$OUT/$1.err"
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
  docker cp "$(winpath "$OUT/measure.sql")" "$PG_CONTAINER:/tmp/m2p66-core-admin-measure.sql" > /dev/null 2>&1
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
     "--expected=$(winpath "$HERE/expected-differences-core-admin.json")" \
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

# -- 7. THE DECLARED DRIFT: three of this lane's read routes write, so the drift must be EXACTLY the declared one --
if has drift; then
  (cd "$API" && node scripts/m2/compare-row-counts.mjs "--declared=$(winpath "$HERE/$DRIFT_DECLARED")") > "$OUT/row-counts-after-comparator.txt" 2>&1
  rc=$?
  cat "$OUT/row-counts-after-comparator.txt" >&2
  [ "$rc" -eq 2 ] && cannot "the declared-drift check could not answer; see $OUT/row-counts-after-comparator.txt"
  [ "$rc" -eq 0 ] || fail "the drift after the comparator is not the declared drift (exit $rc); see $OUT/row-counts-after-comparator.txt"
  say "drift: exactly the declared drift ($DRIFT_DECLARED)"
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/12-stop.log" 2>&1 || true
  cat "$OUT/12-stop.log" >&2 || true
  (cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1,force:true})}catch(e){}process.exit(0)})();setTimeout(()=>process.exit(0),15000)" "mongodb://127.0.0.1:$MONGO_PORT") >> "$OUT/12-stop.log" 2>&1
  sleep 3
  if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then say "the lane mongod on $MONGO_PORT is still listening"; else say "the lane mongod on $MONGO_PORT is stopped"; fi
fi

say ""
say "RETAKE-CORE-ADMIN-PASS: $STEPS"
exit 0
