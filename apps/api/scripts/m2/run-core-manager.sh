#!/usr/bin/env bash
# M2 (worker `m2-core-manager`) - the migration end to end, with THE VERDICT AS THIS SCRIPT'S
# EXIT CODE.
#
#   0 = the migration crossed the line: run 1 and run 2 gave the same row counts and the same
#       per-table checksums (both computed inside PostgreSQL), and legacy_id coverage equals the
#       source document count for every table that carries one.
#   non-zero = it did not, and the step that failed is named on stderr.
#   2 = it could not answer at all.
#
# No verdict here is read through a pipe: every exit code is captured into a variable on its own
# line immediately after the command that produced it.
#
# Usage: bash apps/api/scripts/m2/run-core-manager.sh <outdir>
#
# M2 worker `m2-financial-manager` made the LANE a variable rather than copying this file. Set
# nothing and every default below is `m2-core-manager`'s, so the run is unmoved:
#
#   M2_LANE        the name in this script's own verdict lines      (default m2-core-manager)
#   M2_MODEL_SET   the declared table set JSON                      (default model-set-core-manager.json)
#   M2_PG_DB       this worker's own PostgreSQL database            (default m2_core_manager_pg)
#   M2_MEASURE_TAG the basename of the rendered SQL and its /tmp copy inside the container, so two
#                  lanes measuring at once cannot overwrite each other's file (default core-manager)
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-core-manager.sh <outdir>}"
mkdir -p "$OUT"

LANE_NAME="${M2_LANE:-m2-core-manager}"
LANE_TAG="$(printf '%s' "$LANE_NAME" | tr 'a-z' 'A-Z')"
MEASURE_TAG="${M2_MEASURE_TAG:-core-manager}"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_core_manager_pg}"
export DATABASE_URL_POSTGRES="${DATABASE_URL_POSTGRES:-postgresql://sukaan:sukaan@localhost:5432/$PG_DB}"

say() { printf '%s\n' "$*" >&2; }
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
fail() { say "$LANE_TAG-FAIL: $*"; exit 1; }
cannot() { say "$LANE_TAG-CANNOT-ANSWER: $*"; exit 2; }

MODEL_SET="$(winpath "${M2_MODEL_SET:-$HERE/model-set-core-manager.json}")"
[ -f "${M2_MODEL_SET:-$HERE/model-set-core-manager.json}" ] || cannot "the declared model set does not exist: $MODEL_SET"

# -- 1. the measurement SQL, rendered from the declared set ---------------------------
node "$(winpath "$HERE/render-measure.mjs")" "--set=$MODEL_SET" > "$OUT/measure-$MEASURE_TAG.sql" 2> "$OUT/00-render.log"
rc=$?
[ "$rc" -eq 0 ] || cannot "rendering measure-$MEASURE_TAG.sql failed (exit $rc); see $OUT/00-render.log"

docker cp "$(winpath "$OUT/measure-$MEASURE_TAG.sql")" "$PG_CONTAINER:/tmp/m2-$MEASURE_TAG-measure.sql" > /dev/null 2>&1
rc=$?
[ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER (exit $rc)"

# -- 2. run the migration twice, measuring after each ---------------------------------
for N in 1 2; do
  node "$(winpath "$HERE/migrate-core-manager.mjs")" "--set=$MODEL_SET" --report="$OUT/migrate-run$N.json" \
    > "$OUT/03-run$N.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "migration run $N failed (exit $rc); see $OUT/03-run$N.log"

  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -f /tmp/m2-$MEASURE_TAG-measure.sql \
    > "$OUT/05-measure$N.txt" 2> "$OUT/05-measure$N.err"
  rc=$?
  [ "$rc" -eq 0 ] || fail "measuring after run $N failed (exit $rc); see $OUT/05-measure$N.err"
  say "run $N applied and measured"
done

# -- 3. the verdict -------------------------------------------------------------------
cmp -s "$OUT/05-measure1.txt" "$OUT/05-measure2.txt"
rc=$?
[ "$rc" -eq 0 ] || fail "run 2 did not match run 1; diff: $(diff "$OUT/05-measure1.txt" "$OUT/05-measure2.txt" | tr '\n' ' ')"

# legacy_id coverage must equal the source document count, per table. -1 is the declared
# exemption for a join table that has no legacy_id column (model-set-core-manager.json).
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
process.exit(bad === 0 ? 0 : 1);
' "$MODEL_SET" "$(winpath "$OUT/migrate-run2.json")" "$(winpath "$OUT/05-measure2.txt")" \
  > "$OUT/06-coverage.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "legacy_id coverage does not match the source; see $OUT/06-coverage.log"

say ""
say "$LANE_TAG-PASS: run 1 and run 2 agree, and legacy_id covers every source document."
cat "$OUT/05-measure2.txt" >&2
exit 0
