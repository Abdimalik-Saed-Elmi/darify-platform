#!/usr/bin/env bash
# M2 ticket 66 - THE BODY OF EVERY PORTED NOV-26 LANE'S FROM-NOTHING RETAKE.
#
# The eight lanes ticket 66 ports (accounting, financial-admin, financial-manager, admin-reports,
# reports-manager, hrm-branches, core-admin, pos) were taken on their Nov-26 branches with each
# lane's OWN runner (run-<lane>.sh: its own copy of migrate-core-manager.mjs taking `--set=`, the
# legacy_id coverage check) and its own comparator runner. This file is those runners' step order
# made one driver in main's current shape - retake-owner-tenant-financials.sh's steps, HARNESS_LANE,
# exit-code verdicts, the drift probe and the moneytables step - and it is called ONLY through a
# per-lane wrapper (retake-<lane>.sh) that names the lane and nothing else.
#
# WHAT IS EACH LANE'S OWN, carried forward unchanged from its Nov-26 branch (provenance in the header
# of each file):
#   model-set-<short>.json        the declared table set, in load order, with its opaque id columns
#   migrate-<short>.mjs           the lane's loader: its branch's migrate-core-manager.mjs, a LANE-OWNED
#                                 COPY (m2-associations' fixture-lane.ts precedent), so main's shared
#                                 migrate-core-manager.mjs and the core-manager lane are not touched
#   expected-differences-<short>.json, difference-reasons-<short>.json   the declarations + reasons
#
# THE SOURCE, as main's exemplar does it: the model set's collections of the shared fixture are
# COPIED to the lane's own mongod (m2_p66_<short>_src, counts read back) and the lane's loader reads
# THAT copy, never the shared fixture. Its MongoDB side (m2_p66_<short>_mongo) is a document copy of
# the lane copy, so the drift probe compares the two on one mongod.
#
#   bash apps/api/scripts/m2/retake-<lane>.sh <outdir> [step ...]
#
# Steps: mongod replset dropdbs source pgdb ddl lane readback serve compare compare2 drift moneytables stop
#   (moneytables runs only for a money lane, P66_MONEY=1; a non-money lane's wrapper omits it.
#    readback runs the lane's deferred-edge read-back check against the MONGO SOURCE; a lane that
#    declares no deferredEdges and has no readback script says so in a line - see step 4b.)
#
# THE VERDICT IS THIS SCRIPT'S EXIT CODE: 0 = crossed, 1 = a step answered FAIL, 2 = a step could
# not answer. Every exit code is captured into a variable on its own line; 2 is never reported as 1.
set -u
export MSYS_NO_PATHCONV=1

: "${P66_SHORT:?retake-port66-lane.sh is called through a per-lane wrapper that sets P66_SHORT}"
: "${P66_LANE:?the wrapper must set P66_LANE (the HARNESS_LANE / AB_LANE name)}"
P66_MONEY="${P66_MONEY:-0}"

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: retake-$P66_SHORT.sh <outdir> [step ...]}"
shift || true
DEFAULT_STEPS="mongod replset dropdbs source pgdb ddl lane readback serve compare compare2 drift"
[ "$P66_MONEY" = "1" ] && DEFAULT_STEPS="$DEFAULT_STEPS moneytables"
DEFAULT_STEPS="$DEFAULT_STEPS stop"
STEPS="${*:-$DEFAULT_STEPS}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
TAG="RETAKE-$(printf '%s' "$P66_SHORT" | tr 'a-z' 'A-Z')"
DBS="$(printf '%s' "$P66_SHORT" | tr '-' '_')"

# ---- THIS TICKET'S OWN RESOURCES (the 27451+ block; one lane at a time) ------------------------
MONGO_PORT="${P66_MONGO_PORT:-27451}"
REPLSET="${P66_REPLSET:-m2p66}"
DBPATH="${P66_DBPATH:-C:/dev/m2-p66-$P66_SHORT-mongo}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${P66_PG_DB:-m2_p66_${DBS}_pg}"
SRC_DB="m2_p66_${DBS}_src"
SIDE_DB="m2_p66_${DBS}_mongo"
HARNESS_MONGO_PORT="${P66_HARNESS_MONGO_PORT:-4851}"
HARNESS_PG_PORT="${P66_HARNESS_PG_PORT:-4852}"
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod.exe"
LANE_MONGO="mongodb://127.0.0.1:$MONGO_PORT"

winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
SET="$HERE/model-set-$P66_SHORT.json"
SETW="$(winpath "$SET")"
MIGRATOR="$HERE/migrate-$P66_SHORT.mjs"
EXPECTED="$HERE/expected-differences-$P66_SHORT.json"

export M2_LANE_MONGO_URI="$LANE_MONGO"
export M2_LANE_MONGO_SRC_DB="$SRC_DB"
export M2_LANE_MONGO_HOST="127.0.0.1:$MONGO_PORT"
export M2_LANE_REPLSET="$REPLSET"
export AB_MONGO_DB="$SIDE_DB"
export AB_SOURCE_MONGO_DB="$SRC_DB"
export AB_MONGO_URL="$LANE_MONGO/$SIDE_DB?replicaSet=$REPLSET"
export AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PG_DB"
export AB_MONGO_BASE="http://127.0.0.1:$HARNESS_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$HARNESS_PG_PORT"
export DATABASE_URL="$AB_MONGO_URL"
export DATABASE_URL_POSTGRES="$AB_POSTGRES_URL"
export AB_LANE="$P66_LANE"
export HARNESS_LANE="$P66_LANE"
# A lane whose string columns embed fixture ids declares them (measured) in embedded-ids-<lane>.json;
# its lane-owned loader rewrites them (the ticket-66 addition). No file, no rewrite.
[ -f "$HERE/embedded-ids-$P66_SHORT.json" ] && export P66_EMBEDDED_IDS="$(winpath "$HERE/embedded-ids-$P66_SHORT.json")"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-harness-only-not-a-secret-at-least-32-characters-long}"

say() { printf '%s\n' "$*" >&2; }
fail() { say "$TAG-FAIL: $*"; exit 1; }
cannot() { say "$TAG-CANNOT-ANSWER: $*"; exit 2; }
has() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
# A connection string on its way into a COMMITTED evidence file loses its credentials. PR #51's
# review raised a local dev password written into a findings file, and PR #54's review raised it
# again - on files THIS DRIVER wrote. Redacting where the file is written is the only fix that stops
# the next lane re-introducing it; every step still runs on the real URL.
redact_url() { printf '%s' "$1" | sed -E 's#://[^/@:]+:[^/@]*@#://***:***@#g'; }

[ -f "$SET" ] || cannot "no model set at $SET"
# The set's models (load order) and the subset that is a MongoDB collection (a derivedTables join
# row has no MongoDB ancestor, so it is neither copied nor drift-probed - it is built by the loader).
ALL_MODELS="$(node -e "const s=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(s.models.join(' '))" "$SETW")"
[ $? -eq 0 ] || cannot "could not read the models out of $SET"
MONGO_MODELS="$(node -e "const s=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const d=s.derivedTables||{};process.stdout.write(s.models.filter(m=>!(m in d)).join(' '))" "$SETW")"
export P66_MONGO_MODELS="$MONGO_MODELS"

# -- 1. a mongod that did not exist, on a dbpath that did not exist -----------------------------
if has mongod; then
  [ -e "$DBPATH" ] && cannot "$DBPATH already exists; this step starts from a dbpath that did not (set the old one aside by rename)"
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

if has dropdbs; then
  M2_DROP_PREFIX=m2_p66_ node "$(winpath "$HERE/drop-lane-databases.mjs")" "$SRC_DB" "$SIDE_DB" > "$OUT/02b-dropdbs.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop the lane's databases (exit $rc); see $OUT/02b-dropdbs.log"
  say "lane databases: $(tr '\n' ' ' < "$OUT/02b-dropdbs.log")"
fi

# -- 2. the source: the model set's collections of sukaan_b23_test, copied to the lane's mongod ---
if has source; then
  node "$(winpath "$HERE/mongo-collections-of-models.mjs")" $MONGO_MODELS > "$OUT/03-collections.txt" 2> "$OUT/03-collections.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not read the MongoDB collection names out of the DMMF (exit $rc); see $OUT/03-collections.err"
  COLS="$(tr -d '\r' < "$OUT/03-collections.txt" | tr '\n' ' ')"
  M2_SOURCE_MONGO_URI="${P66_SOURCE_MONGO_URI:-mongodb://127.0.0.1:27017}" M2_SOURCE_MONGO_DB="sukaan_b23_test" \
    node "$(winpath "$HERE/copy-source-collections.mjs")" $COLS > "$OUT/04-source-copy.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "the source copy did not land for every collection (exit $rc); see $OUT/04-source-copy.txt"
  say "source copied: $(grep -c 'landed$' "$OUT/04-source-copy.txt") collection(s) landed"

  # TICKET 78's FIXTURE-STATE GATE, on this lane's own copy, before anything loads from it.
  #
  # THE OWNER'S RULING (5 Dec, on PR #67's review): the normalised fixture is a GATE, not a memory.
  # The review proved why from ticket 78's own artifacts - expected-differences-admin-reports.json
  # is `{}`, which HOLDS ONLY IN A BACKFILLED WORLD, while nothing made a lane take the backfill.
  # A declaration that is true of a database nobody guarantees you are looking at is ticket 79's
  # silently-optional defect again. Inheritance alone is hope: a fixture restored from a stale dump,
  # a mongod on an older dbpath, a collection re-imported by hand - each returns the old state
  # silently, and then every `{ field: null }` filter in the lane answers differently on the two
  # engines while the declarations say nothing is wrong.
  #
  # So a lane REFUSES to load from a copy that is not normalised. Until the backfill has landed on
  # sukaan_b23_test this step is RED, and that is correct rather than inconvenient: the lane's
  # declarations below it already assume the normalised world.
  #
  # ONE EXEMPTION, NAMED, WITH ITS REASON IN THE LOG: P66_FIXTURE_GATE=report. Ticket 78's own arm
  # driver (retake-with-backfill.sh) backfills the copy BETWEEN `source` and `pgdb`, and its
  # control arms are SUPPOSED to run on a ragged copy - that is what makes them controls. So that
  # driver sets this, the step still RUNS and still writes its report, and the line it prints says
  # it did not enforce. Nothing else sets it, and it is not a default.
  node "$(winpath "$HERE/gate-fixture-normalised.mjs")" "$LANE_MONGO" "$SRC_DB" "--report=$(winpath "$OUT/04b-fixture-gate.json")" > "$OUT/04b-fixture-gate.log" 2>&1
  rc=$?
  [ "$rc" -eq 2 ] && cannot "the fixture-state gate could not answer (exit 2); see $OUT/04b-fixture-gate.log"
  if [ "${P66_FIXTURE_GATE:-enforce}" = "report" ]; then
    say "fixture state: exit $rc, REPORTED AND NOT ENFORCED (P66_FIXTURE_GATE=report - this caller backfills the copy itself after this step)"
  elif [ "$rc" -ne 0 ]; then
    tail -14 "$OUT/04b-fixture-gate.log" >&2
    fail "THIS LANE'S SOURCE COPY IS NOT NORMALISED (exit $rc). A missing field and an explicit null are not the same thing in it, so a \`{ field: null }\` filter answers differently on the two engines and this lane's declarations - which assume the normalised world - cannot be read. Run ticket 78's backfill on the fixture (scripts/m2/backfill-optional-nulls.mjs, reversible) and take the copy again; see $OUT/04b-fixture-gate.json."
  fi
  say "fixture state: NORMALISED - no measured optional scalar is missing from any document in $SRC_DB (exit 0)"
fi

# -- 3. PostgreSQL from empty, then the committed baseline and the raw DDL ----------------------
if has pgdb; then
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" -c "CREATE DATABASE $PG_DB" > "$OUT/05-pgdb.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not drop and create $PG_DB (exit $rc); see $OUT/05-pgdb.log"
  docker cp "$(winpath "$API/prisma/migrations-postgres/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/m2p66-$DBS-0001.sql" > "$OUT/06-cp.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the baseline into $PG_CONTAINER (exit $rc)"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -f "/tmp/m2p66-$DBS-0001.sql" > "$OUT/06-baseline.log" 2>&1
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

# -- 4. the lane: the money gate, the load order, two loads, two measurements, cmp, coverage ------
measure() {
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 \
    -f "/tmp/m2p66-$DBS-measure.sql" > "$OUT/$1" 2> "$OUT/$1.err"
}
if has lane; then
  [ -f "$MIGRATOR" ] || cannot "no lane-owned loader at $MIGRATOR"
  # The exact command, recorded next to its output (ticket 66 follow-up review).
  printf 'cd apps/api && node scripts/m2/assert-money-verdicts.mjs %s > <outdir>/08-money-verdicts.json\n' "$ALL_MODELS" > "$OUT/08-money-verdicts-command.txt"
  node "$(winpath "$HERE/assert-money-verdicts.mjs")" $ALL_MODELS > "$OUT/08-money-verdicts.json" 2> "$OUT/08-money-verdicts.err"
  rc=$?
  printf 'exit %s\n' "$rc" >> "$OUT/08-money-verdicts-command.txt"
  [ "$rc" -eq 2 ] && cannot "the money gate could not answer; see $OUT/08-money-verdicts.err"
  [ "$rc" -eq 0 ] || fail "a Float in the model set has no money verdict (exit $rc); see $OUT/08-money-verdicts.json"
  say "money gate: every Float carried by this lane has a verdict (exit 0)"
  if [ -f "$HERE/prove-load-order.mjs" ] && [ "${P66_LOAD_ORDER:-1}" = "1" ]; then
    node "$(winpath "$HERE/prove-load-order.mjs")" "$SETW" > "$OUT/08-load-order.txt" 2>&1
    rc=$?
    [ "$rc" -eq 2 ] && cannot "the load-order gate could not answer; see $OUT/08-load-order.txt"
    [ "$rc" -eq 0 ] || fail "the declared load order is not a load order (exit $rc); see $OUT/08-load-order.txt"
    say "load order: every resolved edge points at an earlier model (exit 0)"
  fi
  node "$(winpath "$HERE/render-measure.mjs")" "--set=$SETW" > "$OUT/measure.sql" 2> "$OUT/measure-render.err"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "rendering the measurement SQL failed (exit $rc); see $OUT/measure-render.err"
  docker cp "$(winpath "$OUT/measure.sql")" "$PG_CONTAINER:/tmp/m2p66-$DBS-measure.sql" > /dev/null 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER"
  for N in 1 2; do
    M2_SOURCE_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET" M2_SOURCE_MONGO_DB="$SRC_DB" \
    M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET" M2_MONGO_DB="$SIDE_DB" \
      node "$(winpath "$MIGRATOR")" "--set=$SETW" "--gate=$P66_LANE-migration" \
      "--report=$(winpath "$OUT/08-load$N.json")" > "$OUT/08-load$N.log" 2>&1
    rc=$?
    if [ "$rc" -ne 0 ]; then tail -8 "$OUT/08-load$N.log" >&2; fail "load $N failed (exit $rc); see $OUT/08-load$N.log"; fi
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
  # legacy_id coverage, the lane runner's own check (run-accounting.sh step 3), unchanged in substance.
  node -e '
const fs = require("fs");
const set = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const rep = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const lines = fs.readFileSync(process.argv[3], "utf8").split(/\r?\n/).filter(Boolean);
const byTable = new Map(lines.map((l) => { const p = l.split("|"); return [p[0], { rows: Number(p[1]), legacy: Number(p[2]) }]; }));
const tableOf = new Map(rep.tables.map((t) => [t.model, t.table]));
const derived = set.derivedTables || {};
let bad = 0;
for (const model of set.models) {
  const table = tableOf.get(model);
  const row = byTable.get(table);
  if (!row) { console.error("COVERAGE: " + table + " is not in the measurement output"); bad++; continue; }
  if (model in derived) {
    if (row.legacy !== -1) { console.error("COVERAGE: " + table + " is declared legacy_id-exempt but the measurement reports " + row.legacy); bad++; }
    continue;
  }
  const src = rep.sourceCounts[model];
  if (row.legacy !== src) { console.error("COVERAGE: " + table + " legacy_id IS NOT NULL = " + row.legacy + " but the source holds " + src + " documents"); bad++; }
  if (row.rows < src) { console.error("COVERAGE: " + table + " holds " + row.rows + " rows and the source holds " + src); bad++; }
}
console.log((bad === 0 ? "legacy_id coverage equals the source document count for all " : "legacy_id coverage FAILED on " + bad + " of ") + set.models.length + " tables");
process.exit(bad === 0 ? 0 : 1);
' "$SETW" "$(winpath "$OUT/08-load2.json")" "$(winpath "$OUT/measure-run2.txt")" > "$OUT/08-coverage.log" 2>&1
  rc=$?
  cat "$OUT/08-coverage.log" >&2
  [ "$rc" -eq 0 ] || fail "legacy_id coverage does not match the source; see $OUT/08-coverage.log"
fi

# -- 4b. THE READ-BACK CHECK: the loader's claim, re-asked of the DATABASES (ticket 71 + PR #54) --
#
# WHY IT IS A STEP AND NOT A HAND RUN. The deferred-edge mechanism's only check that compares a
# landed value against the MONGO SOURCE is readback-deferred-<short>.mjs, and on PR #54 it had been
# run ONCE BY HAND while the driver knew nothing about it - so every future retake would have crossed
# without it, and the one check that can catch a wrong-but-consistent id would have quietly lapsed.
# It runs here, after the loads and before anything serves, on the LANE'S OWN source copy (the
# database the loader actually read), and its exit code is a verdict like every other step's.
#
# A lane that declares deferredEdges and has NO readback script CANNOT ANSWER (exit 2) rather than
# skipping: that is the whole point. A lane with neither says so in one line and moves on.
if has readback; then
  RB="$HERE/readback-deferred-$P66_SHORT.mjs"
  HAS_DEFERRED="$(node -e "const s=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const d=s.deferredEdges||{};process.stdout.write(String(Object.keys(d).filter(k=>!k.startsWith('\$')).length))" "$SETW")"
  [ $? -eq 0 ] || cannot "could not read deferredEdges out of $SET"
  if [ "$HAS_DEFERRED" = "0" ] && [ ! -f "$RB" ]; then
    say "readback: the set declares no deferred edges and there is no readback script - nothing to read back"
  else
    [ -f "$RB" ] || cannot "the set declares $HAS_DEFERRED deferred edge(s) and there is no read-back check at $RB - the one check that reads the Mongo source cannot be skipped"
    printf 'cd apps/api && M2_SOURCE_MONGO_URL=%s M2_SOURCE_MONGO_DB=%s DATABASE_URL_POSTGRES=%s node scripts/m2/readback-deferred-%s.mjs --set=scripts/m2/model-set-%s.json\n' \
      "$(redact_url "$LANE_MONGO/?replicaSet=$REPLSET")" "$SRC_DB" "$(redact_url "$AB_POSTGRES_URL")" "$P66_SHORT" "$P66_SHORT" > "$OUT/08b-readback-command.txt"
    M2_SOURCE_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET" M2_SOURCE_MONGO_DB="$SRC_DB" \
      node "$(winpath "$RB")" "--set=$SETW" > "$OUT/08b-readback-deferred.json" 2> "$OUT/08b-readback-deferred.err"
    rc=$?
    printf 'exit %s\n' "$rc" >> "$OUT/08b-readback-command.txt"
    [ "$rc" -eq 2 ] && cannot "the deferred read-back check could not answer; see $OUT/08b-readback-deferred.err"
    [ "$rc" -eq 0 ] || fail "a deferred value does not read back equal from the databases (exit $rc); see $OUT/08b-readback-deferred.json"
    say "read-back: every deferred value names the target row whose legacy_id is the source's ObjectId (exit 0)"
  fi
fi

# -- 5. the two harness sides, each stating its identity from its live connection --------------
if has serve; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/09-prestop.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || cannot "a harness port was held before serving and would not free; see $OUT/09-prestop.log"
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
     "--expected=$(winpath "$EXPECTED")" \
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

# -- 7. did the comparator's reads write anything? ----------------------------------------------
if has drift; then
  measure "measure-after-comparator.txt"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "could not measure PostgreSQL after the comparator runs"
  cmp "$OUT/measure-run2.txt" "$OUT/measure-after-comparator.txt" > "$OUT/reads-wrote-nothing.txt" 2>&1
  prc=$?
  printf 'PostgreSQL: cmp measure-run2.txt measure-after-comparator.txt -> exit %s\n' "$prc" >> "$OUT/reads-wrote-nothing.txt"
  M2_MONGO_URL="$LANE_MONGO/?replicaSet=$REPLSET" node "$(winpath "$HERE/reads-wrote-nothing-port66.mjs")" >> "$OUT/reads-wrote-nothing.txt" 2>&1
  mrc=$?
  cat "$OUT/reads-wrote-nothing.txt" >&2
  [ "$mrc" -eq 2 ] && cannot "the MongoDB drift probe could not answer"
  [ "$prc" -eq 0 ] && [ "$mrc" -eq 0 ] || fail "the comparator's reads changed a database (postgres cmp $prc, mongo probe $mrc); see $OUT/reads-wrote-nothing.txt"
  say "drift: neither database was changed by the comparator's reads"
fi

# -- 7b. money the responses omit: EVERY numeric column of EVERY model of the set, row by row -------
if has moneytables; then
  DECL="$HERE/money-tables-declared-$P66_SHORT.json"
  [ -f "$DECL" ] || cannot "a money lane needs its money-tables declaration at $DECL (an empty declared list is a declaration)"
  MT_MODELS="$(printf '%s' "$MONGO_MODELS" | tr ' ' ',')"
  printf 'cd apps/api && M2_MONEY_TABLE_MODELS=%s AB_MONGO_URL=%s AB_POSTGRES_URL=%s node scripts/m2/compare-money-tables.mjs --report=<outdir>/money-tables.json --declared=scripts/m2/money-tables-declared-%s.json\n' \
    "$MT_MODELS" "$(redact_url "$AB_MONGO_URL")" "$(redact_url "$AB_POSTGRES_URL")" "$P66_SHORT" > "$OUT/money-tables-command.txt"
  (cd "$API" && M2_MONEY_TABLE_MODELS="$MT_MODELS" node scripts/m2/compare-money-tables.mjs \
     "--report=$(winpath "$OUT/money-tables.json")" \
     "--declared=$(winpath "$DECL")") > "$OUT/money-tables.log" 2>&1
  rc=$?
  printf 'exit %s\n' "$rc" >> "$OUT/money-tables-command.txt"
  cat "$OUT/money-tables.log" >&2
  [ "$rc" -eq 2 ] && cannot "the money-table comparison could not answer; see $OUT/money-tables.log"
  [ "$rc" -eq 0 ] || fail "a money-table value differs undeclared (exit $rc); see $OUT/money-tables.json"
  say "money tables: every numeric column of the model set equal or declared-and-verified"
fi

if has stop; then
  bash "$HERE/stop-harness-port.sh" "$HARNESS_MONGO_PORT" "$HARNESS_PG_PORT" > "$OUT/12-stop.log" 2>&1 || true
  cat "$OUT/12-stop.log" >&2 || true
  (cd "$API" && node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient(process.argv[1],{directConnection:true});await c.connect();try{await c.db('admin').command({shutdown:1,force:true})}catch(e){}process.exit(0)})();setTimeout(()=>process.exit(0),15000)" "mongodb://127.0.0.1:$MONGO_PORT") >> "$OUT/12-stop.log" 2>&1
  sleep 3
  if (exec 3<>/dev/tcp/127.0.0.1/$MONGO_PORT) 2>/dev/null; then say "the lane mongod on $MONGO_PORT is still listening"; else say "the lane mongod on $MONGO_PORT is stopped"; fi
fi

say ""
say "$TAG-PASS: $STEPS"
exit 0
