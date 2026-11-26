#!/usr/bin/env bash
# M2 — THE m2-core-admin LANE RE-TAKEN ON FRESH RESOURCES, WITH ITS REPORT DESTINED FOR GIT.
#
# WHY THIS FILE EXISTS. The lane passed on 25 November: 34 of 34 read routes compared, 0 unreached.
# Its `comparator-report.json` was written into an untracked `.m2out/` and that directory was then
# deleted during a disk reclaim by the same session that wrote it. Under the owner's ruling J
# (26 November, 07:00) — "a coverage claim is an `expected-differences` file and a committed report,
# or it is not a claim" — the 34 was withdrawn. Nothing about the lane was wrong; its evidence was
# not in git.
#
# So this script re-takes the lane from NOTHING: a mongod that did not exist, a source copy taken
# again out of `sukaan_b23_test`, a PostgreSQL database dropped and created from empty. If the
# lane's answer is a property of the port rather than of the physical databases it happened to run
# against, the re-take says 34 again.
#
#   bash apps/api/scripts/m2/retake-core-admin.sh <outdir> [step ...]
#
# Steps: mongod  replset  source  pgdb  ddl  lane  serve  compare  stop
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE, and every exit code is captured into a variable on its own
# line immediately after the command that produced it: 0 = the re-take crossed the line, 1 = a step
# answered FAIL, 2 = a step could not answer. 2 is never reported as either of the others.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-core-admin.sh <outdir> [step ...]}"
shift || true
STEPS="${*:-mongod replset source pgdb ddl lane serve compare}"
mkdir -p "$OUT"

# ---- THIS RE-TAKE'S OWN RESOURCES. Not one of them is the 25 November run's. -------------------
MONGO_PORT=27251
REPLSET=m2caR
DBPATH="C:/dev/m2-core-admin-retake-mongo"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB=m2_core_admin_retake_pg
HARNESS_MONGO_PORT=4651
HARNESS_PG_PORT=4652
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="m2_core_admin_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"

export AB_SOURCE_MONGO_URL="$LANE_MONGO/m2_core_admin_src?replicaSet=$REPLSET"
export AB_SOURCE_MONGO_DB="m2_core_admin_src"
export AB_MONGO_DB="m2_core_admin_mongo"
export AB_MONGO_URL="$LANE_MONGO/m2_core_admin_mongo?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_DERIVED_IDS=1
export AB_LANE=m2-core-admin
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"
export HARNESS_MOUNTS=m2-core-admin

# The model set, in load order, exactly as `run-core-admin.sh` declares it.
export AB_FIXTURE_MODELS="SubscriptionPlan,SubscriptionFeatureDefinition,Company,CompanySettings,User,SubscriptionPlanVersion,SubscriptionPlanFeature,CompanyMembership,Person,Address,Property,Building,UnitType,Facility,Unit,UnitOfMeasure,UnitEvent,Ownership,ManagementMandate,UnitFeeSettings,Tenant,Lease,LeaseTenant,StaffAssignment,Document,MaintenanceRequest,RentalProfile,RentalUnit,Reservation,ReservationLink,UnitLettingGuard,PmBuildingAttachment,PmBuildingOwner"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/core-admin-opaque-ids.json")"

say() { printf '%s\n' "$*" >&2; }
fail() { say "RETAKE-CORE-ADMIN-FAIL: $*"; exit 1; }
cannot() { say "RETAKE-CORE-ADMIN-CANNOT-ANSWER: $*"; exit 2; }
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

# -- 2. the source, copied again out of sukaan_b23_test, counts read back from the target -------
if has source; then
  node "$(winpath "$HERE/mongo-collections-of-models.mjs")" $MODEL_ARGS > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not read the MongoDB collection names out of the client's DMMF (exit $rc); see $OUT/03-collections.err"
  COLS="$(tr '\n' ' ' < "$OUT/03-collections.txt")"
  node "$(winpath "$HERE/copy-source-collections.mjs")" $COLS > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land for every collection (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s) landed"
fi

# -- 3. a PostgreSQL database dropped and created from empty, then the schema ---------------------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" \
    > "$OUT/05-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/05-pgdb.log"
  say "$PG_DB dropped and created from empty"

  # The BASELINE, applied as the committed file rather than pushed from the schema: the same bytes
  # M1a certified, so the database this re-take compares against is the one on the record.
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" \
    "$PG_CONTAINER:/tmp/m2ca-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc); see $OUT/06-cp.log"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f /tmp/m2ca-0001.sql \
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

# -- 4. the lane itself: the money gate, two loads, two measurements inside PostgreSQL ----------
if has lane; then
  M2_PG_DB="$PG_DB" bash "$HERE/run-core-admin.sh" "$OUT/lane" money load1 measure1 load2 measure2 \
    > "$OUT/08-lane.log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then
    tail -20 "$OUT/08-lane.log" >&2
    [ "$rc" -eq 2 ] && cannot "the lane could not answer (exit 2); see $OUT/08-lane.log"
    fail "the lane answered FAIL (exit $rc); see $OUT/08-lane.log"
  fi
  say "lane: money gate passed, load 1 and load 2 agree on counts AND checksums computed inside PostgreSQL"
fi

# -- 5. the two harness servers, each stating its own database identity from its live connection -
if has serve; then
  M2_MONGO_PORT="$HARNESS_MONGO_PORT" M2_PG_PORT="$HARNESS_PG_PORT" \
    M2_MONGO_DB_URL="$AB_MONGO_URL" M2_PG_DB_URL="$AB_POSTGRES_URL" \
    bash "$HERE/serve-both.sh" "$OUT/serve" start > "$OUT/09-serve.log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then
    tail -30 "$OUT/09-serve.log" >&2
    cannot "a harness side never stated its identity (exit $rc); see $OUT/09-serve.log"
  fi
  cat "$OUT/09-serve.log" >&2
fi

# -- 6. the comparator. The verdict is the report's own field AND the exit code, and they agree --
if has compare; then
  rm -f "$OUT/comparator-report.json"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
     "--expected=$(winpath "$HERE/expected-differences-core-admin.json")" \
     "--report=$(winpath "$OUT/comparator-report.json")" ${M2_COMPARATOR_ARGS:-}) \
     > "$OUT/10-comparator.txt" 2>&1
  rc=$?
  say "comparator exit code: $rc"
  if [ ! -f "$OUT/comparator-report.json" ]; then
    tail -25 "$OUT/10-comparator.txt" >&2
    cannot "the comparator produced NO report, so nothing was compared and exit $rc is not a verdict"
  fi
  VERDICT=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$OUT/comparator-report.json")")
  vrc=$?
  [ "$vrc" -eq 0 ] || cannot "the comparator's report could not be read as JSON, so it states no verdict"
  case "$VERDICT:$rc" in
    PASS:0) say "comparator: report verdict PASS and exit code 0 - the two channels agree" ;;
    FAIL:1) tail -25 "$OUT/10-comparator.txt" >&2; say "comparator: report verdict FAIL and exit code 1 - the two channels agree"; exit 1 ;;
    *) cannot "THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" ;;
  esac
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/11-stop.log" 2>&1 || true
  cat "$OUT/11-stop.log" >&2 || true
fi

say ""
say "RETAKE-CORE-ADMIN-PASS: $STEPS"
exit 0
