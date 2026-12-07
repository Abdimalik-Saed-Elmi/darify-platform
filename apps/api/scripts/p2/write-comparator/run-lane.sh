#!/usr/bin/env bash
# P2-02 (issue #100) - THE WRITE COMPARATOR'S LANE, FROM NOTHING: Express on MongoDB vs Express on
# PostgreSQL, both built from ONE fixture, judged by run.ts on the response and the database state.
#
#   bash apps/api/scripts/p2/write-comparator/run-lane.sh <outdir> <scratch-dbpath> [step ...]
#
# Steps (default all, in this order):
#   mongod    a mongod on <scratch-dbpath> (must not exist), port P2_MONGO_PORT (default 27811, inside
#             27800-27830), started with Start-Process so ITS Windows PID is recorded in <outdir>/pids
#   replset   that mongod made PRIMARY of replica set p202 (Prisma needs transactions)
#   source    the model set's collections copied out of the shared fixture (27017 READ ONLY) into p202_src
#   pgdb      PostgreSQL database P2_PG_DB (default p202_pg, must start with p202_) dropped, created
#             from empty, the committed baseline applied
#   ddl       the raw DDL (0002-0004) applied
#   load      fixture-lane.ts: p202_src -> the MongoDB arm (p202_mongo) and the PostgreSQL arm,
#             derived ids, legacy_id carried; then the source's indexes copied onto the MongoDB arm
#   serve     the two arms (serve-arm.ts: createLegacyExpressApp behind the NestJS gateway), each node
#             process started by Start-Process with its PID recorded, clock frozen on both
#             (freeze-clock.cjs), each stating its live identity
#   compare   run.ts on the fixture as loaded: report-run1.json
#   compare2  the fixture RE-LOADED and the arms RESTARTED, run.ts again: report-run2.json; cmp run1
#             run2 must be identical
#   plants    for each plant: fixture re-loaded, arms restarted, run.ts --plant=<name>; each must exit 1
#             with its report's plant.landed = true. plants.json records every one (P2_PLANTS = a subset)
#
# The arms are restarted before every run after the first, so each run starts with the legacy app's
# in-memory state (the rate limiter's counts, the token blacklist) empty on both, as the first does.
#   stop      every PID in <outdir>/pids stopped, BY PID, and nothing else
#   dropdbs   the PostgreSQL database dropped
#
# Environment overrides: P2_MONGO_PORT, P2_PG_DB, P2_ARM_MONGO_PORT (4821), P2_ARM_PG_PORT (4822),
# P2_ROUTE (default "POST /api/v1/admin/facilities"; its scenario file is the one bindings.ts pins).
# P2_PLANT_SET (#134): the plants a route's proof consists of, which plants.json is judged over (default:
# the nine below, POST /facilities' set; a :param route's is e.g. "param-mongo-id-on-both omitted-column").
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 every step crossed, 1 a step answered FAIL, 2 a step could
# not answer. Each run.ts verdict is read from its JSON report AND its exit code, which must agree.
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
OUT="${1:?usage: run-lane.sh <outdir> <scratch-dbpath> [step ...]}"
DBPATH="${2:?usage: run-lane.sh <outdir> <scratch-dbpath> [step ...]}"
shift 2 || true
STEPS="${*:-mongod replset source pgdb ddl load serve compare compare2 plants stop dropdbs}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

MONGO_PORT="${P2_MONGO_PORT:-27811}"
REPLSET=p202
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${P2_PG_DB:-p202_pg}"
ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4821}"
ARM_PG_PORT="${P2_ARM_PG_PORT:-4822}"
ROUTE="${P2_ROUTE:-POST /api/v1/admin/facilities}"
MONGOD="${P2_MONGOD:-/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe}"
FROZEN_NOW="2026-12-01T12:00:00.000Z"

case "$PG_DB" in p202_*) ;; *) echo "P2_PG_DB must start with p202_" >&2; exit 2 ;; esac
[ "$MONGO_PORT" -ge 27800 ] && [ "$MONGO_PORT" -le 27830 ] || { echo "P2_MONGO_PORT $MONGO_PORT is outside 27800-27830" >&2; exit 2; }

LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"
export M2_SOURCE_MONGO_URI="mongodb://127.0.0.1:27017" M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_LANE_MONGO_URI="$LANE_MONGO/?replicaSet=$REPLSET" M2_LANE_MONGO_SRC_DB="p202_src"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT" M2_LANE_REPLSET="$REPLSET"
export AB_SOURCE_MONGO_URL="$LANE_MONGO/p202_src?replicaSet=$REPLSET" AB_SOURCE_MONGO_DB="p202_src"
export AB_MONGO_DB="p202_mongo" AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_FIXTURE_DERIVED_IDS=1 DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_FIXTURE_MODELS="$(tr -d '\r' < "$HERE/model-set.txt" | grep -v '^#' | grep -v '^$' | paste -sd, -)"
export JWT_SECRET_KEY="p2-02-write-comparator-harness-secret-not-a-real-one"
export P2_ARMS_FROZEN_NOW="$FROZEN_NOW"
export P2_MONGO_URL="$LANE_MONGO/p202_mongo?replicaSet=$REPLSET" P2_PG_URL="$AB_POSTGRES_URL"
export P2_MONGO_BASE="http://127.0.0.1:$ARM_MONGO_PORT" P2_PG_BASE="http://127.0.0.1:$ARM_PG_PORT"
MODEL_ARGS="$(printf '%s' "$AB_FIXTURE_MODELS" | tr ',' ' ')"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export AB_OPAQUE_ID_COLUMNS="$(winpath "$HERE/opaque-ids.json")"
say() { printf '%s\n' "$*" >&2; }
fail() { say "P2-02-LANE-FAIL: $*"; exit 1; }
cannot() { say "P2-02-LANE-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
PIDS="$OUT/pids"
touch "$PIDS"

# Start a Windows process and record ITS PID (a Git-Bash $! is not one). Args: label stdout stderr exe args...
start_recorded() {
  local label="$1" so="$2" se="$3" exe="$4"; shift 4
  local list="" a
  for a in "$@"; do list="$list,'$a'"; done
  list="${list#,}"
  local pid
  # The PID goes through a FILE, never a pipe: the started process inherits PowerShell's stdout, and a
  # command substitution would wait on that pipe for as long as the process lives.
  powershell.exe -NoProfile -Command "\$p = Start-Process -FilePath '$(winpath "$exe")' -ArgumentList $list -WorkingDirectory '$(winpath "$API")' -RedirectStandardOutput '$(winpath "$so")' -RedirectStandardError '$(winpath "$se")' -PassThru; \$p.Id" > "$OUT/.pid-$label" 2>&1 < /dev/null
  pid="$(tr -d '\r' < "$OUT/.pid-$label" | grep -E '^[0-9]+$' | head -1)"
  [ -n "$pid" ] || { cat "$OUT/.pid-$label" >&2; return 1; }
  rm -f "$OUT/.pid-$label"
  printf '%s %s\n' "$pid" "$label" >> "$PIDS"
  say "started $label as PID $pid"
}

if has mongod; then
  [ -e "$DBPATH" ] && cannot "$DBPATH already exists; this step starts from a dbpath that did not"
  mkdir -p "$DBPATH"
  start_recorded mongod "$OUT/01-mongod.out" "$OUT/01-mongod.err" "$MONGOD" --port "$MONGO_PORT" --replSet "$REPLSET" --dbpath "$(winpath "$DBPATH")" --bind_ip 127.0.0.1 --logpath "$(winpath "$DBPATH/mongod.log")" || cannot "mongod did not start"
  ok=0
  for _ in $(seq 1 60); do if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then ok=1; break; fi; sleep 1; done
  [ "$ok" -eq 1 ] || cannot "mongod never listened on $MONGO_PORT"
fi
if has replset; then
  (cd "$API" && node scripts/m2/init-lane-replica-set.mjs) > "$OUT/02-replset.log" 2>&1 || cannot "the mongod did not become PRIMARY of $REPLSET"
  say "mongod PRIMARY of $REPLSET on $MONGO_PORT"
fi
if has source; then
  (cd "$API" && node scripts/m2/mongo-collections-of-models.mjs $MODEL_ARGS) > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err" || cannot "collection names"
  COLS="$(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ')"
  (cd "$API" && node scripts/m2/copy-source-collections.mjs $COLS) > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s)"
fi
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/05-pgdb.log" 2>&1 || cannot "could not create $PG_DB"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/${PG_DB}-0001.sql" > /dev/null 2>&1 || cannot "baseline copy"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -q -f "/tmp/${PG_DB}-0001.sql" > "$OUT/06-baseline.log" 2>&1 || cannot "the baseline did not apply"
  say "$PG_DB created from empty, baseline applied"
fi
if has ddl; then
  (cd "$API" && node scripts/postgres-boot/apply-raw-ddl.js "--report=$(winpath "$OUT/07-raw-ddl.json")") > "$OUT/07-raw-ddl.log" 2>&1 || fail "the raw DDL did not apply; see $OUT/07-raw-ddl.log"
  say "raw DDL applied"
fi

load() {
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/fixture-lane.ts) > "$OUT/08-load-$1.json" 2> "$OUT/08-load-$1.err"
  local rc=$?
  [ "$rc" -eq 0 ] || { tail -5 "$OUT/08-load-$1.err" >&2; cannot "fixture load $1 failed (exit $rc)"; }
  (cd "$API" && P2_ARM_MONGO_URI="$LANE_MONGO/?replicaSet=$REPLSET" P2_ARM_MONGO_DB=p202_mongo node scripts/p2/write-comparator/copy-indexes.mjs $(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ')) > "$OUT/08-indexes-$1.jsonl" 2>&1 || cannot "the source's indexes did not land on the MongoDB arm; see $OUT/08-indexes-$1.jsonl"
  say "fixture loaded ($1) on both arms; MongoDB arm indexes copied"
}
if has load; then load initial; fi

start_arms() {
  for side in "mongo:$ARM_MONGO_PORT" "postgres:$ARM_PG_PORT"; do
    label="${side%%:*}"; port="${side##*:}"
    if (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null; then cannot "port $port is already held; this run starts its own arms"; fi
    # Each arm is given ITS OWN database and nothing else: the PostgreSQL arm has no DATABASE_URL at all.
    if [ "$label" = mongo ]; then
      export SUKAAN_DB=mongo DATABASE_URL="$P2_MONGO_URL"
    else
      export SUKAAN_DB=postgres
      unset DATABASE_URL
    fi
    P2_ARM_PORT="$port" HARNESS_FROZEN_NOW="$FROZEN_NOW" NODE_ENV=test \
    DO_SPACES_ACCESS_KEY_ID= DO_SPACES_SECRET_ACCESS_KEY= DO_SPACES_BUCKET= DO_SPACES_ENDPOINT= \
      start_recorded "arm-$label" "$OUT/09-arm-$label.out" "$OUT/09-arm-$label.err" "$(command -v node)" \
        --require "$(winpath "$API/scripts/m2/freeze-clock.cjs")" -r ts-node/register/transpile-only -r tsconfig-paths/register \
        scripts/p2/write-comparator/serve-arm.ts || cannot "the $label arm did not start"
  done
  unset SUKAAN_DB DATABASE_URL
  for side in "mongo:$ARM_MONGO_PORT" "postgres:$ARM_PG_PORT"; do
    ok=0
    for _ in $(seq 1 120); do
      body="$(curl -s --max-time 2 "http://127.0.0.1:${side##*:}/__p2/identity")"
      case "$body" in *'"provider"'*) ok=1 ;; esac
      [ "$ok" -eq 1 ] && break
      sleep 1
    done
    [ "$ok" -eq 1 ] || { tail -20 "$OUT/09-arm-${side%%:*}.out" "$OUT/09-arm-${side%%:*}.err" >&2; cannot "the ${side%%:*} arm never stated its identity"; }
    say "${side%%:*} arm: $body"
  done
}
# Stop the two arms BY THEIR RECORDED PIDs, and drop those lines from the PID file.
stop_arms() {
  local keep="$OUT/.pids-keep"
  : > "$keep"
  while read -r pid label; do
    [ -n "$pid" ] || continue
    case "$label" in
      arm-*)
        powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null
        say "stopped $label (PID $pid)" ;;
      *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;;
    esac
  done < "$PIDS"
  mv "$keep" "$PIDS"
  for port in "$ARM_MONGO_PORT" "$ARM_PG_PORT"; do
    for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done
  done
}
restart_arms() { stop_arms; start_arms; }
if has serve; then start_arms; fi

# One run.ts. Args: report-path [--plant=x]. Sets RUN_RC and RUN_VERDICT; the two must agree.
run_once() {
  local report="$1"; shift
  rm -f "$report"
  (cd "$API" && npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
     "--route=$ROUTE" "--report=$(winpath "$report")" "$@") > "${report%.json}.log" 2>&1
  RUN_RC=$?
  [ -f "$report" ] || { tail -20 "${report%.json}.log" >&2; cannot "run.ts wrote no report (exit $RUN_RC), so its exit code is not a verdict"; }
  RUN_VERDICT="$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).verdict))" "$(winpath "$report")")" || cannot "report $report is not JSON"
  case "$RUN_VERDICT:$RUN_RC" in
    PASS:0|FAIL:1|"CANNOT ANSWER:2"|"PLANT DID NOT LAND:3") ;;
    *) cannot "report says $RUN_VERDICT and the exit code is $RUN_RC: the two channels disagree" ;;
  esac
  say "run.ts $(basename "$report"): $RUN_VERDICT (exit $RUN_RC)"
}

if has compare; then
  run_once "$OUT/report-run1.json"
  [ "$RUN_RC" -eq 0 ] || { [ "$RUN_RC" -eq 2 ] && cannot "run 1 could not answer"; fail "run 1 is not PASS ($RUN_VERDICT)"; }
fi
if has compare2; then
  load run2
  restart_arms
  run_once "$OUT/report-run2.json"
  [ "$RUN_RC" -eq 0 ] || { [ "$RUN_RC" -eq 2 ] && cannot "run 2 could not answer"; fail "run 2 is not PASS ($RUN_VERDICT)"; }
  cmp "$OUT/report-run1.json" "$OUT/report-run2.json" > "$OUT/cmp-run1-run2.txt" 2>&1
  rc=$?
  printf 'cmp report-run1.json report-run2.json -> exit %s\n' "$rc" >> "$OUT/cmp-run1-run2.txt"
  [ "$rc" -eq 0 ] || fail "two clean runs on two fresh loads wrote different reports; see $OUT/cmp-run1-run2.txt"
  say "clean twice: both PASS, reports byte-identical"
fi
if has plants; then
  ALL_PLANTS="${P2_PLANT_SET:-omitted-column row-differs-from-response audit-json-content audit-row-dropped extra-model-write delayed-write clock-skew-90s extra-response-header 5xx-both}"
  # P2_PLANTS re-takes a subset (e.g. one plant whose run could not answer); plants.json is always
  # written from ALL the plants' own committed reports, each read for its verdict, exit code and landing.
  for plant in ${P2_PLANTS:-$ALL_PLANTS}; do
    load "plant-$plant"
    restart_arms
    run_once "$OUT/report-plant-$plant.json" "--plant=$plant"
  done
  (cd "$API" && node -e "
    const fs = require('fs'), path = require('path');
    const out = process.argv[1], rows = [];
    let bad = 0;
    for (const plant of process.argv.slice(2)) {
      const f = path.join(out, 'report-plant-' + plant + '.json');
      if (!fs.existsSync(f)) { rows.push({ plant, report: null, red: false }); bad++; continue; }
      const r = JSON.parse(fs.readFileSync(f, 'utf8'));
      const landed = Boolean(r.plant && r.plant.landed);
      const red = r.verdict === 'FAIL' && r.exitCode === 1 && landed;
      if (!red) bad++;
      rows.push({ plant, report: 'report-plant-' + plant + '.json', verdict: r.verdict, exitCode: r.exitCode ?? null, landed, evidence: r.plant ? r.plant.evidence : null, failedScenarios: r.failedScenarios ?? null, red });
    }
    fs.writeFileSync(path.join(out, 'plants.json'), JSON.stringify({ allRedAndLanded: bad === 0, plants: rows }, null, 2) + '\n');
    process.exit(bad ? 1 : 0);
  " "$(winpath "$OUT")" $ALL_PLANTS)
  rc=$?
  [ "$rc" -eq 0 ] || fail "a plant did not turn the verdict red with the plant landed; see $OUT/plants.json"
  say "every plant landed and turned the verdict red"
fi
if has stop; then
  while read -r pid label; do
    [ -n "$pid" ] || continue
    # stdin from /dev/null: PowerShell would otherwise read the rest of the PID file as its own input.
    powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null
    say "stopped $label (PID $pid)"
  done < "$PIDS"
  : > "$PIDS"
fi
if has dropdbs; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" > "$OUT/12-dropdb.log" 2>&1 || cannot "could not drop $PG_DB"
  say "$PG_DB dropped"
fi
exit 0
