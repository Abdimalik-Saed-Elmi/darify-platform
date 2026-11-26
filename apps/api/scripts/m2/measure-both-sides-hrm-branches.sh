#!/usr/bin/env bash
# M2 (worker `m2-hrm-branches`) - MEASURE BOTH DATABASES, so "do the GETs write?" has an answer.
#
#   bash scripts/m2/measure-both-sides-hrm-branches.sh <outdir> <label>
#
# Writes <outdir>/<label>-postgres.txt (table|rows|legacy_ids|sha256, computed INSIDE PostgreSQL by
# the rendered measurement SQL over the lane's 68 declared tables) and <outdir>/<label>-mongo.txt
# (collection|documents|md5, computed INSIDE MongoDB by dbHash). Take one before a comparator pass
# and one after; `cmp` of the pair is the answer, per side. A GET that writes moves a line.
#
# Exit 0 = both measured; 2 = it could not answer. It never judges - the caller diffs.
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: measure-both-sides-hrm-branches.sh <outdir> <label>}"
LABEL="${2:?usage: measure-both-sides-hrm-branches.sh <outdir> <label>}"
mkdir -p "$OUT"
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_hrm_branches_pg}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27223/m2_hrm_branches_mongo?replicaSet=m2hb&directConnection=true}"
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
cannot() { printf '%s\n' "MEASURE-BOTH-CANNOT-ANSWER: $*" >&2; exit 2; }

node "$(winpath "$HERE/render-measure.mjs")" "--set=$(winpath "$HERE/model-set-hrm-branches.json")" > "$OUT/$LABEL-measure.sql" 2> "$OUT/$LABEL-render.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "rendering the measurement SQL failed (exit $rc)"
docker cp "$(winpath "$OUT/$LABEL-measure.sql")" "$PG_CONTAINER:/tmp/m2hb-measure-$LABEL.sql" > /dev/null 2>&1
rc=$?
[ "$rc" -eq 0 ] || cannot "could not copy the measurement SQL into $PG_CONTAINER (exit $rc)"
docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 -f "/tmp/m2hb-measure-$LABEL.sql" > "$OUT/$LABEL-postgres.txt" 2> "$OUT/$LABEL-postgres.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "measuring PostgreSQL failed (exit $rc); see $OUT/$LABEL-postgres.err"
node "$(winpath "$HERE/measure-mongo-side.mjs")" > "$OUT/$LABEL-mongo.txt" 2> "$OUT/$LABEL-mongo.err"
rc=$?
[ "$rc" -eq 0 ] || cannot "measuring MongoDB failed (exit $rc); see $OUT/$LABEL-mongo.err"
printf '%s\n' "$LABEL: postgres $(wc -l < "$OUT/$LABEL-postgres.txt" | tr -d ' ') table(s), mongo $(grep -vc '^#' "$OUT/$LABEL-mongo.txt") collection(s)" >&2
exit 0
