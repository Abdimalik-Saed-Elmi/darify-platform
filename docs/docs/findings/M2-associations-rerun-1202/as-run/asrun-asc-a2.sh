#!/usr/bin/env bash
# M2 - THE m2-associations LANE, FROM NOTHING: 16 read routes of admin/associations and admin/assoc.
#
# The shape is retake-core-admin.sh's (origin/m2-core-admin-retake-0735), step for step, on this
# lane's own resources. One step is new, `seed`, and the reason is a measurement, not a preference:
#
#   THE SOURCE HOLDS NO ASSOCIATION. sukaan_b23_test has every assoc_* collection EMPTY, and the
#   Company's `assoc` Entitlement is `suspended`, which current-use.ts reads as use "none". A faithful
#   copy therefore answers `403 MODULE_DISABLED` on all 16 routes on both sides - an identical answer
#   that reaches no handler and proves nothing about the association services.
#
# So `seedlive` writes an association graph INTO THIS LANE'S OWN SOURCE COPY (never the shared
# source), through THE APPLICATION'S OWN WRITE ROUTES served from the MongoDB provider, and captures
# every document it wrote into seed-delta-associations.ejson. The application mints fresh ObjectIds
# and timestamps on every run, and those ids are in request names and in the declared differences,
# so the seed was run ONCE and every run since APPLIES THE CAPTURED DELTA (`seeddelta`), read back
# document for document. Both sides are then loaded from that one copy: one starting point.
#
#   bash apps/api/scripts/m2/retake-associations.sh <outdir> [step ...]
#
# Steps: mongod replset dropdbs source seedlive seeddelta pgdb ddl lane serve compare compare2
#        moneytables stop
# The default is the from-nothing run on a running lane mongod: both lane databases DROPPED, the
# source copied again, the delta applied, PostgreSQL dropped and created, two loads, two harnesses,
# two comparator runs, the money tables. (`mongod replset` first when the mongod is not running.)
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed, 1 = a step answered FAIL, 2 = a step could
# not answer. Every exit code is captured into a variable on its own line; 2 is never reported as 1.
set -u
export MSYS_NO_PATHCONV=1

HERE="/c/dev/m2-rrw-wt/apps/api/scripts/m2"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-associations.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-dropdbs source seeddelta pgdb ddl lane serve compare compare2 moneytables}"
mkdir -p "$OUT"
# Absolute, because serve-both.sh and the loaders `cd` into apps/api and a relative OUT then names
# a directory that does not exist (measured: the first serve wrote no pid and no log at all).
OUT="$(cd "$OUT" && pwd)"

# ---- THIS LANE'S OWN RESOURCES -----------------------------------------------------------------
MONGO_PORT=27443
REPLSET=rrwasc
DBPATH="C:/dev/m2-rrw-asc-a2-mongo"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=rrw_asc_a2_pg
HARNESS_MONGO_PORT=4843
HARNESS_PG_PORT=4844
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_associations_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"

export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_associations_src?replicaSet=$REPLSET"
export AB_SOURCE_MONGO_DB="m2_associations_src"
export AB_MONGO_DB="m2_associations_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_associations_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
export AB_LANE=m2-associations
export HARNESS_LANE=m2-associations
# Layer 0 of the module gate (module-access.ts isReleased): this deployment releases `assoc`. Declared.
export ENABLED_MODULES=assoc
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

# The model set, in load order (a parent before anything that points at it): model-set-associations.txt.
AB_FIXTURE_MODELS="$(tr -d '\r' < "$HERE/model-set-associations.txt" | grep -v '^#' | grep -v '^$' | paste -sd, -)"
export AB_FIXTURE_MODELS

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/associations-opaque-ids.json")"

say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-ASSOCIATIONS-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-ASSOCIATIONS-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
MODEL_ARGS="$(printf '%s' "$AB_FIXTURE_MODELS" | tr ',' ' ')"

# -- 1. a mongod that did not exist, on a dbpath that did not exist -----------------------------
if has mongod; then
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
  [ "$rc" -eq 0 ] || cannot "the lane's mongod did not become PRIMARY of $REPLSET (exit $rc); see $OUT/02-replset.log"
  say "mongod is PRIMARY of $REPLSET"
fi

# -- 1b. both lane databases DROPPED, on the lane's own mongod only --------------------------
if has dropdbs; then
  node "$(winpath "$HERE/drop-lane-databases.mjs")" m2_associations_src m2_associations_mongo > "$OUT/02b-dropdbs.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop the lane's databases (exit $rc); see $OUT/02b-dropdbs.log"
  say "lane databases: $(cat "$OUT/02b-dropdbs.log")"
fi

# -- 2. the source: EVERY collection of sukaan_b23_test, copied, counts read back from the target --
if has source; then
  node "$(winpath "$HERE/list-source-collections.mjs")" > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not list the source's collections (exit $rc); see $OUT/03-collections.err"
  COLS="$(tr '\r\n' '  ' < "$OUT/03-collections.txt")"
  node "$(winpath "$HERE/copy-source-collections.mjs")" $COLS > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land for every collection (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s) landed"
fi

# -- 3. the seed, through the application's own write routes, into THIS LANE'S source copy only --
if has seedlive; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" > /dev/null 2>&1 || true
  (cd "$API" && HARNESS_LANE=m2-associations-seed SUKAAN_DB=mongo DATABASE_URL="$AB_SOURCE_MONGO_URL" HARNESS_PORT="$HARNESS_MONGO_PORT" \
     npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts) \
     > "$OUT/05-seed-harness.log" 2>&1 &
  node "$(winpath "$HERE/seed-associations.mjs")" "--base=http://127.0.0.1:$HARNESS_MONGO_PORT" \
    "--report=$(winpath "$OUT/05-seed-report.json")" > "$OUT/05-seed.log" 2>&1
  rc=$?
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" > "$OUT/05-seed-stop.log" 2>&1
  src=$?
  if [ "$rc" -ne 0 ]; then
    tail -30 "$OUT/05-seed.log" >&2
    [ "$rc" -eq 2 ] && cannot "the seed could not answer; see $OUT/05-seed.log"
    fail "the seed failed (exit $rc); see $OUT/05-seed.log"
  fi
  [ "$src" -eq 0 ] || cannot "the seed harness on $HARNESS_MONGO_PORT would not stop; see $OUT/05-seed-stop.log"
  say "seed: written through the application's own write routes; report at $OUT/05-seed-report.json"
  node "$(winpath "$HERE/seed-delta-associations.mjs")" capture "$(winpath "$HERE/seed-delta-associations.ejson")" > "$OUT/05-seed-capture.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the seed could not be captured (exit $rc); see $OUT/05-seed-capture.txt"
  say "seed captured: $(tail -1 "$OUT/05-seed-capture.txt")"
fi

# -- 3b. the captured seed, applied and read back document for document --------------------------
if has seeddelta; then
  node "$(winpath "$HERE/seed-delta-associations.mjs")" apply "$(winpath "$HERE/seed-delta-associations.ejson")" > "$OUT/05-seed-delta-apply.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || { [ "$rc" -eq 2 ] && cannot "the seed delta could not be applied; see $OUT/05-seed-delta-apply.txt"; fail "the seed delta did not land (exit $rc); see $OUT/05-seed-delta-apply.txt"; }
  say "seed delta: $(tail -1 "$OUT/05-seed-delta-apply.txt")"
fi

# -- 4. a PostgreSQL database dropped and created from empty, then the schema ---------------------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" \
    > "$OUT/06-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/06-pgdb.log"
  say "$PG_DB dropped and created from empty"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" \
    "$PG_CONTAINER:/tmp/rrw-asc-a2-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc); see $OUT/06-cp.log"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/rrw-asc-a2-0001.sql \
    > "$OUT/06-baseline.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the baseline did not apply (exit $rc); see $OUT/06-baseline.log"
  say "the PostgreSQL baseline is applied"
fi

if has ddl; then
  node "$(winpath "$API/scripts/postgres-boot/apply-raw-ddl.js")" "--report=$(winpath "$OUT/07-raw-ddl.json")" \
    > "$OUT/07-raw-ddl.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the raw DDL did not apply (exit $rc); see $OUT/07-raw-ddl.log"
  say "raw DDL applied, report at $OUT/07-raw-ddl.json"
fi

# -- 5. the lane: the money gate, two loads, two measurements inside PostgreSQL, cmp -------------
load() {
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) \
    > "$OUT/08-load$1.json" 2> "$OUT/08-load$1.err"
}
measure() {
  node "$(winpath "$HERE/render-measure-sql.mjs")" $MODEL_ARGS > "$OUT/measure.sql" 2> "$OUT/measure-render.err" || return 2
  docker cp "$(winpath "$OUT/measure.sql")" "$PG_CONTAINER:/tmp/rrw-asc-a2-measure.sql" > /dev/null 2>&1 || return 2
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 \
    -f /tmp/rrw-asc-a2-measure.sql > "$OUT/08-measure$1.txt" 2> "$OUT/08-measure$1.err"
}
if has lane; then
  node "$(winpath "$HERE/assert-money-verdicts.mjs")" $MODEL_ARGS > "$OUT/08-money-verdicts.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the money gate did not pass (exit $rc); see $OUT/08-money-verdicts.txt"
  say "money: every Float carried by this lane has a verdict, and none is transformed"
  for N in 1 2; do
    load "$N"
    rc=$?
    if [ "$rc" -ne 0 ]; then tail -5 "$OUT/08-load$N.err" >&2; fail "load $N failed (exit $rc); see $OUT/08-load$N.err"; fi
    measure "$N"
    rc=$?
    [ "$rc" -eq 0 ] || cannot "measuring after load $N failed (exit $rc); see $OUT/08-measure$N.err"
    say "load $N applied and measured"
  done
  cmp "$OUT/08-measure1.txt" "$OUT/08-measure2.txt" > "$OUT/08-cmp.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "load 2 did not match load 1: $(cat "$OUT/08-cmp.txt")"
  say "load 1 and load 2 agree on every row count AND every in-PostgreSQL checksum (cmp output: $(wc -c < "$OUT/08-cmp.txt") byte(s))"
fi

# -- 6. the two harness servers, each stating its own database identity from its live connection -
if has serve; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/09-prestop.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "a harness port was held before serving and would not free; see $OUT/09-prestop.log"
  # THE CLOCK, frozen on BOTH sides at one declared instant (freeze-clock.cjs says why). Harness only:
  # the seed and the loads above ran on the real clock.
  HARNESS_FROZEN_NOW="${HARNESS_FROZEN_NOW:-2026-12-01T12:00:00.000Z}" \
  NODE_OPTIONS="--require $(winpath "$HERE/freeze-clock.cjs")" \
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" HARNESS_MOUNTS="$HARNESS_LANE" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/09-serve.log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then
    tail -30 "$OUT/09-serve.log" >&2
    cannot "a harness side never stated its identity (exit $rc); see $OUT/09-serve.log"
  fi
  : > "$OUT/harness-identities.txt"
  for side in "mongo:$HARNESS_MONGO_PORT" "postgres:$HARNESS_PG_PORT"; do
    printf '%s side, http://127.0.0.1:%s/__harness/identity, read from its live connection before any request:\n' "${side%%:*}" "${side##*:}" >> "$OUT/harness-identities.txt"
    curl -s --max-time 5 "http://127.0.0.1:${side##*:}/__harness/identity" >> "$OUT/harness-identities.txt"
    rc=$?
    [ "$rc" -eq 0 ] || cannot "the ${side%%:*} side would not state its identity (curl exit $rc)"
    printf '\n' >> "$OUT/harness-identities.txt"
  done
  grep -h 'live database identity\|lane:' "$OUT/serve/harness-mongo.log" "$OUT/serve/harness-postgres.log" >> "$OUT/harness-identities.txt"
  printf 'harness clock on both sides: Date.now() and new Date() frozen at %s by scripts/m2/freeze-clock.cjs (NODE_OPTIONS --require); harness only.\n' "${HARNESS_FROZEN_NOW:-2026-12-01T12:00:00.000Z}" >> "$OUT/harness-identities.txt"
  cat "$OUT/harness-identities.txt" >&2
fi

# -- 7. the comparator, twice. The verdict is the report's own field AND the exit code ------------
compare() {
  N="$1"
  rm -f "$OUT/comparator-report-run$N.json"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     "--expected=$(winpath "$HERE/expected-differences-associations.json")" \
     "--report=$(winpath "$OUT/comparator-report-run$N.json")" ${M2_COMPARATOR_ARGS:-}) \
     > "$OUT/10-comparator-run$N.txt" 2>&1
  crc=$?
  say "comparator run $N exit code: $crc"
  case " ${M2_COMPARATOR_ARGS:-} " in
    *" --record "*)
      [ "$crc" -eq 2 ] || cannot "a --record run must exit 2 and this one exited $crc"
      say "recording run: exit 2 as designed. A RECORDING RUN IS NOT A VERDICT."
      exit 2 ;;
  esac
  if [ ! -f "$OUT/comparator-report-run$N.json" ]; then
    tail -25 "$OUT/10-comparator-run$N.txt" >&2
    cannot "comparator run $N produced NO report, so nothing was compared and exit $crc is not a verdict"
  fi
  VERDICT=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$OUT/comparator-report-run$N.json")")
  vrc=$?
  [ "$vrc" -eq 0 ] || cannot "comparator run $N's report could not be read as JSON, so it states no verdict"
  case "$VERDICT:$crc" in
    PASS:0) say "comparator run $N: report verdict PASS and exit code 0 - the two channels agree" ;;
    FAIL:1) tail -25 "$OUT/10-comparator-run$N.txt" >&2; say "comparator run $N: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
    *) cannot "THE TWO CHANNELS DISAGREE on run $N: the report says $VERDICT and the exit code is $crc" ;;
  esac
}
if has compare; then compare 1; fi
if has compare2; then
  compare 2
  node "$(winpath "$HERE/compare-two-reports.mjs")" "$(winpath "$OUT/comparator-report-run1.json")" "$(winpath "$OUT/comparator-report-run2.json")" \
    > "$OUT/11-stability.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the verdict is not stable across two runs (exit $rc); see $OUT/11-stability.txt"
  cat "$OUT/11-stability.txt" >&2
fi

# -- 8. money the comparator cannot see, table by table, both arms -------------------------------
if has moneytables; then
  (cd "$API" && node scripts/m2/compare-money-tables.mjs "--report=$(winpath "$OUT/money-tables-undeclared.json")") > "$OUT/13-money-tables-undeclared.txt" 2>&1
  rc=$?
  # The red arm FIRST: with no declaration the one known value must fail the check, or the check
  # cannot fail at all and its green arm proves nothing.
  [ "$rc" -eq 1 ] || cannot "the money-table check did not go red with its declarations withheld (exit $rc); see $OUT/13-money-tables-undeclared.txt"
  (cd "$API" && node scripts/m2/compare-money-tables.mjs "--report=$(winpath "$OUT/money-tables.json")"      "--declared=$(winpath "$HERE/money-tables-declared-associations.json")") > "$OUT/13-money-tables.txt" 2>&1
  rc=$?
  cat "$OUT/13-money-tables-undeclared.txt" "$OUT/13-money-tables.txt" >&2
  [ "$rc" -eq 0 ] || { [ "$rc" -eq 2 ] && cannot "the money-table check could not answer"; fail "the money tables differ beyond what is declared; see $OUT/money-tables.json"; }
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/12-stop.log" 2>&1
  rc=$?
  cat "$OUT/12-stop.log" >&2
  [ "$rc" -eq 0 ] || cannot "a harness port is still held after stop; see $OUT/12-stop.log"
fi

say ""
say "RETAKE-ASSOCIATIONS-PASS: $STEPS"
exit 0
