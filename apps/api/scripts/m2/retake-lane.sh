#!/usr/bin/env bash
# M2 — RE-TAKE ANY LANE ON RESOURCES THAT DID NOT EXIST, WITH THE REPORT DESTINED FOR GIT.
#
# WHY THIS FILE EXISTS, and why it is not a fourth copy of retake-core-admin.sh. Three lanes have
# now been re-taken because their `comparator-report.json` went into an untracked `.m2out/` and the
# directory was deleted — ruling J, 26 November 07:00: *a coverage claim is an `expected-differences`
# file and a committed report, or it is not a claim.* Each re-take so far was its own script with
# its own hard-coded ports. This one takes EVERY resource as a named variable and REFUSES TO RUN if
# one is missing, because a default port is how two workers come to share a mongod: the lane that
# built serve-both.sh's "a port that already answers is not this run's server" check met exactly
# that, and a default is the same fault one step earlier.
#
#   M2_RETAKE_* set in the environment; bash apps/api/scripts/m2/retake-lane.sh <outdir> [step ...]
#
# Steps: mongod replset pgdb ddl migrate serve compare stop   (default: all but stop)
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE, and every exit code is captured into a variable on its own
# line immediately after the command that produced it: 0 = the re-take crossed the line, 1 = a step
# answered FAIL, 2 = a step COULD NOT ANSWER. 2 is never reported as either of the others, because
# "I could not tell" and "it passed" must not share an answer.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-lane.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset pgdb ddl migrate serve compare}"
mkdir -p "$OUT"

say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-FAIL[${M2_RETAKE_LANE:-?}]: $*"; exit 1; }
cannot() { say "RETAKE-CANNOT-ANSWER[${M2_RETAKE_LANE:-?}]: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

# ---- EVERY RESOURCE IS NAMED, AND NOT ONE OF THEM HAS A DEFAULT -------------------------------
for v in M2_RETAKE_LANE M2_RETAKE_MONGO_PORT M2_RETAKE_REPLSET M2_RETAKE_DBPATH \
         M2_RETAKE_MONGO_DB M2_RETAKE_PG_DB M2_RETAKE_HARNESS_MONGO_PORT \
         M2_RETAKE_HARNESS_PG_PORT M2_RETAKE_MODEL_SET M2_RETAKE_EXPECTED; do
  eval "val=\${$v:-}"
  [ -n "$val" ] || cannot "$v is not set. Every resource this re-take uses is named explicitly; a default is how two workers come to share one."
done

LANE="$M2_RETAKE_LANE"
MONGO_PORT="$M2_RETAKE_MONGO_PORT"
REPLSET="$M2_RETAKE_REPLSET"
DBPATH="$M2_RETAKE_DBPATH"
MONGO_DB="$M2_RETAKE_MONGO_DB"
PG_DB="$M2_RETAKE_PG_DB"
HARNESS_MONGO_PORT="$M2_RETAKE_HARNESS_MONGO_PORT"
HARNESS_PG_PORT="$M2_RETAKE_HARNESS_PG_PORT"
MODEL_SET="$M2_RETAKE_MODEL_SET"
EXPECTED="$M2_RETAKE_EXPECTED"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
MONGOD="${M2_MONGOD_BIN:-/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe}"
MEASURE_TAG="$(printf '%s' "$LANE" | tr -c 'a-zA-Z0-9' '-')"

[ -f "$MODEL_SET" ]  || cannot "the declared model set does not exist: $MODEL_SET"
[ -f "$EXPECTED" ]   || cannot "the expected-differences file does not exist: $EXPECTED"
[ -x "$MONGOD" ]     || cannot "no mongod at $MONGOD"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
export M2_SOURCE_MONGO_URL="${M2_SOURCE_MONGO_URL:-mongodb://127.0.0.1:27017}"
export M2_SOURCE_MONGO_DB="${M2_SOURCE_MONGO_DB:-sukaan_b23_test}"
export M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET"
export M2_MONGO_DB="$MONGO_DB"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"

export AB_LANE="$LANE"
export AB_MONGO_DB="$MONGO_DB"
export AB_MONGO_URL="$LANE_MONGO/$MONGO_DB?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export HARNESS_LANE="$LANE"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

say "re-take $LANE: mongod $MONGO_PORT/$REPLSET dbpath $DBPATH - mongo db $MONGO_DB - pg $PG_DB - harness $HARNESS_MONGO_PORT/$HARNESS_PG_PORT"
say "steps: $STEPS"

# -- 1. a mongod that did not exist, on a dbpath that did not exist -----------------------------
if has mongod; then
  if (exec 3<>/dev/tcp/127.0.0.1/"$MONGO_PORT") 2>/dev/null; then
    cannot "something is ALREADY listening on $MONGO_PORT, so it is not this run's mongod"
  fi
  [ -e "$DBPATH" ] && cannot "$DBPATH already exists; this re-take builds its mongod from nothing"
  mkdir -p "$DBPATH"
  "$MONGOD" --port "$MONGO_PORT" --replSet "$REPLSET" --dbpath "$DBPATH" --bind_ip 127.0.0.1 \
    --logpath "$DBPATH/mongod.log" > "$OUT/01-mongod.log" 2>&1 &
  ok=0
  for _ in $(seq 1 60); do
    if (exec 3<>/dev/tcp/127.0.0.1/"$MONGO_PORT") 2>/dev/null; then ok=1; break; fi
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

# -- 2. a PostgreSQL database dropped and created from empty, then the certified baseline --------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" \
    > "$OUT/05-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/05-pgdb.log"
  say "$PG_DB dropped and created from empty"

  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" \
    "$PG_CONTAINER:/tmp/$MEASURE_TAG-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc); see $OUT/06-cp.log"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
    -f "/tmp/$MEASURE_TAG-0001.sql" > "$OUT/06-baseline.log" 2>&1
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

# -- 3. the migration TWICE, measured inside PostgreSQL after each ------------------------------
#
# The verdict is not "it ran": it is that run 2 reproduced run 1's row counts AND its per-table
# sha256 over `to_jsonb(row)::text`, both computed INSIDE PostgreSQL, and that `legacy_id IS NOT
# NULL` equals the source document count for every table that carries one.
if has migrate; then
  node "$(winpath "$HERE/render-measure.mjs")" "--set=$(winpath "$MODEL_SET")" \
    > "$OUT/measure-$MEASURE_TAG.sql" 2> "$OUT/08-render.log"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "rendering the measurement SQL failed (exit $rc); see $OUT/08-render.log"

  docker cp "$(winpath "$OUT/measure-$MEASURE_TAG.sql")" "$PG_CONTAINER:/tmp/$MEASURE_TAG-measure.sql" \
    > "$OUT/08-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER (exit $rc)"

  for N in 1 2; do
    node "$(winpath "$HERE/migrate-core-manager.mjs")" "--set=$(winpath "$MODEL_SET")" \
      "--report=$(winpath "$OUT/migrate-run$N.json")" > "$OUT/09-run$N.log" 2>&1
    rc=$?
    if [ "$rc" -ne 0 ]; then
      tail -15 "$OUT/09-run$N.log" >&2
      fail "migration run $N failed (exit $rc); see $OUT/09-run$N.log"
    fi

    docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' \
      -f "/tmp/$MEASURE_TAG-measure.sql" > "$OUT/10-measure$N.txt" 2> "$OUT/10-measure$N.err"
    rc=$?
    [ "$rc" -eq 0 ] || fail "measuring after run $N failed (exit $rc); see $OUT/10-measure$N.err"
    say "migration run $N applied and measured"
  done

  cmp -s "$OUT/10-measure1.txt" "$OUT/10-measure2.txt"
  rc=$?
  [ "$rc" -eq 0 ] || fail "run 2 did not match run 1; diff: $(diff "$OUT/10-measure1.txt" "$OUT/10-measure2.txt" | tr '\n' ' ')"
  say "load 1 and load 2 agree: row counts AND in-PostgreSQL sha256, byte for byte"

  node "$(winpath "$HERE/assert-legacy-id-coverage.mjs")" \
    "--set=$(winpath "$MODEL_SET")" \
    "--migrate-report=$(winpath "$OUT/migrate-run2.json")" \
    "--measure=$(winpath "$OUT/10-measure2.txt")" \
    > "$OUT/11-coverage.log" 2>&1
  rc=$?
  cat "$OUT/11-coverage.log" >&2
  [ "$rc" -eq 0 ] || fail "legacy_id coverage does not match the source; see $OUT/11-coverage.log"
fi

# -- 4. the two harness servers, each stating its own identity out of its live connection -------
if has serve; then
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" HARNESS_LANE="$LANE" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/12-serve.log" 2>&1
  rc=$?
  cat "$OUT/12-serve.log" >&2
  [ "$rc" -eq 0 ] || cannot "a harness side never stated its identity (exit $rc); see $OUT/12-serve.log"
  grep -h 'provider' "$OUT/12-serve.log" > "$OUT/harness-identities.txt" 2>/dev/null || true
fi

# -- 5. the comparator. The verdict is the report's own field AND the exit code, and they agree --
if has compare; then
  rm -f "$OUT/comparator-report.json"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     "--expected=$(winpath "$EXPECTED")" \
     "--report=$(winpath "$OUT/comparator-report.json")" ${M2_COMPARATOR_ARGS:-}) \
     > "$OUT/13-comparator.txt" 2>&1
  rc=$?
  say "comparator exit code: $rc"
  if [ ! -f "$OUT/comparator-report.json" ]; then
    tail -25 "$OUT/13-comparator.txt" >&2
    cannot "the comparator produced NO report, so nothing was compared and exit $rc is not a verdict"
  fi
  VERDICT=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$OUT/comparator-report.json")")
  vrc=$?
  [ "$vrc" -eq 0 ] || cannot "the comparator's report could not be read as JSON, so it states no verdict"
  case "$VERDICT:$rc" in
    PASS:0) say "comparator: report verdict PASS and exit code 0 - the two channels agree" ;;
    FAIL:1) tail -30 "$OUT/13-comparator.txt" >&2; say "comparator: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
    *) cannot "THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" ;;
  esac
fi

# -- 6. stop what THIS script started, and prove the ports are free -----------------------------
#
# `serve-both.sh stop` kills the two pids it recorded itself and nothing else: a stop that hunts a
# port can kill another worker's server. `stop-harness-port.sh` is deliberately NOT used here — it
# does not exist on these lane branches, and the version that does exists killed with `taskkill
# //PID`, which is an invalid argument under the `MSYS_NO_PATHCONV=1` every runner exports.
if has stop; then
  bash "$HERE/serve-both.sh" "$OUT/serve" stop > "$OUT/14-stop.log" 2>&1 || true
  cat "$OUT/14-stop.log" >&2 || true
  for port in "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT"; do
    free=0
    for _ in $(seq 1 15); do
      if (exec 3<>/dev/tcp/127.0.0.1/"$port") 2>/dev/null; then sleep 1; else free=1; break; fi
    done
    if [ "$free" -eq 1 ]; then say "port $port is free"; else say "WARNING: port $port still answers after stop"; fi
  done
fi

say ""
say "RETAKE-PASS[$LANE]: $STEPS"
exit 0
