#!/usr/bin/env bash
# M2 (worker `m2-hrm-branches`) - THE MIGRATION END TO END, WITH THE VERDICT AS THIS SCRIPT'S EXIT
# CODE. The 28 read routes are admin/hrm (17) and admin/branches (11):
# payroll (money) and the legacy /branches alias of the building aggregate.
#
#   0 = the migration crossed the line: the declared load order is proved, run 1 and run 2 gave the
#       same row counts and the same per-table checksums (both computed INSIDE PostgreSQL), and
#       legacy_id coverage equals the source document count for every table.
#   1 = it did not, and the step that failed is named on stderr.
#   2 = it could not answer at all.
#
# No verdict here is read through a pipe: every exit code is captured into a variable on its own
# line immediately after the command that produced it.
#
# This is `run-core-manager.sh` for this lane's declaration. It calls the SAME migrator
# (`migrate-core-manager.mjs`, now taking `--set=`) and the SAME measurement renderer, because the
# brief's rule is to add a declaration rather than a second migrator.
#
# Usage: bash apps/api/scripts/m2/run-hrm-branches.sh <outdir>
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-hrm-branches.sh <outdir>}"
mkdir -p "$OUT"

PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_hrm_branches_pg}"

# THIS LANE'S OWN RESOURCES, named here so a number in a report can be traced to where it was taken.
export M2_SOURCE_MONGO_URL="${M2_SOURCE_MONGO_URL:-mongodb://127.0.0.1:27017}"
export M2_SOURCE_MONGO_DB="${M2_SOURCE_MONGO_DB:-sukaan_b23_test}"
export M2_MONGO_URL="${M2_MONGO_URL:-mongodb://127.0.0.1:27223/?replicaSet=m2hb&directConnection=true}"
export M2_MONGO_DB="${M2_MONGO_DB:-m2_hrm_branches_mongo}"
export DATABASE_URL_POSTGRES="${DATABASE_URL_POSTGRES:-postgresql://sukaan:sukaan@localhost:5432/$PG_DB}"

say() { printf '%s\n' "$*" >&2; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
fail() { say "M2-HRM-BRANCHES-FAIL: $*"; exit 1; }
cannot() { say "M2-HRM-BRANCHES-CANNOT-ANSWER: $*"; exit 2; }

SET="$(winpath "$HERE/model-set-hrm-branches.json")"

# -- 0. the declared LOAD ORDER is a gate ---------------------------------------------
# An OPTIONAL foreign key whose parent loads later is nulled and counted as "outside the set",
# which is the one failure here that looks like a declaration rather than a defect.
node "$(winpath "$HERE/prove-load-order.mjs")" "$SET" > "$OUT/00-load-order.txt" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "the declared load order is not a load order (exit $rc); see $OUT/00-load-order.txt"
say "load order: every resolved edge points at an earlier model (exit 0)"

# -- 1. the measurement SQL, rendered from the declared set ---------------------------
node "$(winpath "$HERE/render-measure.mjs")" "--set=$SET" > "$OUT/measure-hrm-branches.sql" 2> "$OUT/01-render.log"
rc=$?
[ "$rc" -eq 0 ] || cannot "rendering measure-hrm-branches.sql failed (exit $rc); see $OUT/01-render.log"

docker cp "$(winpath "$OUT/measure-hrm-branches.sql")" "$PG_CONTAINER:/tmp/m2hb-measure.sql" > /dev/null 2>&1
rc=$?
[ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER (exit $rc)"

# -- 2. run the migration twice, measuring after each ---------------------------------
for N in 1 2; do
  node "$(winpath "$HERE/migrate-core-manager.mjs")" "--set=$SET" --gate=m2-hrm-branches-migration \
    --report="$(winpath "$OUT/migrate-run$N.json")" > "$OUT/03-run$N.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "migration run $N failed (exit $rc); see $OUT/03-run$N.log"

  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 \
    -f /tmp/m2hb-measure.sql > "$OUT/05-measure$N.txt" 2> "$OUT/05-measure$N.err"
  rc=$?
  [ "$rc" -eq 0 ] || fail "measuring after run $N failed (exit $rc); see $OUT/05-measure$N.err"
  say "run $N applied and measured"
done

# -- 2b. THE MONGODB SIDE IS THE SOURCE, BYTE FOR BYTE, asserted by MongoDB's own dbHash --------
# Every collection this lane copied must hash equal to the same collection in the source. A copy
# that changed a BSON type (double -> int32) keeps its counts and fails here.
AB_MONGO_URL="${M2_SOURCE_MONGO_URL%/}/$M2_SOURCE_MONGO_DB" node "$(winpath "$HERE/measure-mongo-side.mjs")" > "$OUT/07-mongo-source.txt" 2> "$OUT/07-mongo-source.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "could not measure the source MongoDB (exit $rc); see $OUT/07-mongo-source.err"
AB_MONGO_URL="${M2_LANE_MONGO_DB_URL:-mongodb://127.0.0.1:27223/$M2_MONGO_DB?replicaSet=m2hb&directConnection=true}" node "$(winpath "$HERE/measure-mongo-side.mjs")" > "$OUT/07-mongo-lane.txt" 2> "$OUT/07-mongo-lane.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "could not measure the lane MongoDB (exit $rc); see $OUT/07-mongo-lane.err"
node -e '
const fs = require("fs");
const rd = (f) => new Map(fs.readFileSync(f, "utf8").split(/\r?\n/).filter((l) => l && l[0] !== "#").map((l) => { const p = l.split("|"); return [p[0], p[1] + "|" + p[2]]; }));
const src = rd(process.argv[1]), lane = rd(process.argv[2]);
let bad = 0;
if (!lane.size) { console.error("MONGO-COPY: the lane database holds no collections"); process.exit(1); }
for (const [name, v] of lane) {
  if (src.get(name) !== v) { console.error("MONGO-COPY: " + name + " lane=" + v + " source=" + src.get(name)); bad++; }
}
console.log(lane.size + " lane collection(s), " + (lane.size - bad) + " hash equal to the source (dbHash, computed inside MongoDB)");
process.exit(bad === 0 ? 0 : 1);
' "$(winpath "$OUT/07-mongo-source.txt")" "$(winpath "$OUT/07-mongo-lane.txt")" > "$OUT/07-mongo-copy.txt" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "the lane's MongoDB side is not a byte copy of the source; see $OUT/07-mongo-copy.txt"
say "mongo copy: $(tail -1 "$OUT/07-mongo-copy.txt")"

# -- 3. the verdict -------------------------------------------------------------------
cmp -s "$OUT/05-measure1.txt" "$OUT/05-measure2.txt"
rc=$?
[ "$rc" -eq 0 ] || fail "run 2 did not match run 1; diff: $(diff "$OUT/05-measure1.txt" "$OUT/05-measure2.txt" | tr '\n' ' ')"

node -e '
const fs = require("fs");
const set = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const rep = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const lines = fs.readFileSync(process.argv[3], "utf8").split(/\r?\n/).filter(Boolean);
const byTable = new Map(lines.map((l) => { const p = l.split("|"); return [p[0], { rows: Number(p[1]), legacy: Number(p[2]) }]; }));
const tableOf = new Map(rep.tables.map((t) => [t.model, t.table]));
let bad = 0;
for (const model of set.models) {
  const table = tableOf.get(model);
  const row = byTable.get(table);
  if (!row) { console.error("COVERAGE: " + table + " is not in the measurement output"); bad++; continue; }
  if (model in set.derivedTables) {
    if (row.legacy !== -1) { console.error("COVERAGE: " + table + " is declared legacy_id-exempt but the measurement reports " + row.legacy); bad++; }
    continue;
  }
  const src = rep.sourceCounts[model];
  if (row.legacy !== src) { console.error("COVERAGE: " + table + " legacy_id IS NOT NULL = " + row.legacy + " but the source holds " + src + " documents"); bad++; }
  if (row.rows < src) { console.error("COVERAGE: " + table + " holds " + row.rows + " rows and the source holds " + src); bad++; }
}
console.log("legacy_id coverage equals the source document count for all " + set.models.length + " tables");
process.exit(bad === 0 ? 0 : 1);
' "$SET" "$(winpath "$OUT/migrate-run2.json")" "$(winpath "$OUT/05-measure2.txt")" \
  > "$OUT/06-coverage.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "legacy_id coverage does not match the source; see $OUT/06-coverage.log"

say ""
say "M2-HRM-BRANCHES-PASS: run 1 and run 2 agree, and legacy_id covers every source document."
exit 0
