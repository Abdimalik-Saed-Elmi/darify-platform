#!/usr/bin/env bash
# M1b end to end, from an empty database, with the verdict as THIS SCRIPT'S EXIT CODE.
#
#   0 = M1b crossed the line: run 1 and run 2 gave the same row counts and the same
#       per-table checksums, and legacy_id coverage equals the source document count.
#   non-zero = it did not, and the step that failed is named on stderr.
#
# No verdict here is read through a pipe: every exit code is captured into a variable on
# its own line immediately after the command that produced it.
#
# Usage: bash apps/api/scripts/m1b/run-m1b.sh [outdir]
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/m1b-out}"
mkdir -p "$OUT"

PG_CONTAINER="${M1B_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M1B_PG_USER:-sukaan}"
PG_DB="${M1B_PG_DB:-sukaan_m1b}"
MIGDIR="$API/prisma/migrations-postgres"
# The generator can be pointed elsewhere so a FAULT-PLANTED copy can be run through this
# same gate; that is how the gate is proved to redden and not only to pass.
MIGRATE_MJS="${M1B_MIGRATE_MJS:-$HERE/migrate-company-building-unit.mjs}"

say() { printf '%s\n' "$*" >&2; }
# docker.exe needs a native path; MSYS_NO_PATHCONV=1 stops the shell converting it.
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
fail() { say "M1B-FAIL: $*"; exit 1; }

# -- 1. schema: a fresh database, 0001, then 0002 -------------------------------------
docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS $PG_DB;" -c "CREATE DATABASE $PG_DB;" > "$OUT/00-createdb.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "could not create $PG_DB (exit $rc); see $OUT/00-createdb.log"

docker cp "$(winpath "$MIGDIR/0001_prisma_baseline.sql")" "$PG_CONTAINER:/tmp/m1b-0001.sql" > /dev/null 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "could not copy 0001 into the container (exit $rc)"

docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
  -f /tmp/m1b-0001.sql > "$OUT/01-apply-0001.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "0001_prisma_baseline.sql did NOT apply (exit $rc); see $OUT/01-apply-0001.log"
say "0001_prisma_baseline.sql applied, exit 0"

# 0002 is ONE transaction. One impossible statement rolls the whole file back, so the
# known fault is commented out HERE, in a copy, and named - the committed file is not
# edited, because the fix is the owner's call (a partial unique index cannot back the
# foreign key that subscription_plan_feature has on subscription_feature_definition).
M1B_0002_SKIP_LINES="${M1B_0002_SKIP_LINES:-138,139}"
awk -v skip="$M1B_0002_SKIP_LINES" '
  BEGIN { n = split(skip, a, ","); for (i = 1; i <= n; i++) s[a[i]] = 1 }
  { if (NR in s) print "-- M1B-SKIPPED (see run-m1b.sh): " $0; else print }
' "$MIGDIR/0002_raw_ddl_prisma_cannot_express.sql" > "$OUT/0002_patched.sql"
rc=$?
[ "$rc" -eq 0 ] || fail "could not render the 0002 copy (exit $rc)"

SKIPPED=$(grep -c 'M1B-SKIPPED' "$OUT/0002_patched.sql")
[ "$SKIPPED" -eq 2 ] || fail "the 0002 skip did not land: expected 2 commented lines, found $SKIPPED"
say "0002 copy rendered, 2 lines commented out and asserted"

docker cp "$(winpath "$OUT/0002_patched.sql")" "$PG_CONTAINER:/tmp/m1b-0002.sql" > /dev/null 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "could not copy the 0002 copy into the container (exit $rc)"

docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
  -f /tmp/m1b-0002.sql > "$OUT/02-apply-0002.log" 2>&1
rc=$?
[ "$rc" -eq 0 ] || fail "the 0002 copy did NOT apply (exit $rc); see $OUT/02-apply-0002.log"
say "0002 (two lines skipped) applied, exit 0"

# -- 2. generate the migration SQL -----------------------------------------------------
node "$(winpath "$MIGRATE_MJS")" > "$OUT/migrate.sql" 2> "$OUT/03-generate.log"
rc=$?
[ "$rc" -eq 0 ] || fail "generating the migration SQL failed (exit $rc); see $OUT/03-generate.log"

docker cp "$(winpath "$OUT/migrate.sql")" "$PG_CONTAINER:/tmp/m1b-migrate.sql" > /dev/null 2>&1
docker cp "$(winpath "$HERE/measure.sql")" "$PG_CONTAINER:/tmp/m1b-measure.sql" > /dev/null 2>&1

# -- 3. run it twice, measuring after each ---------------------------------------------
for N in 1 2; do
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
    -f /tmp/m1b-migrate.sql > "$OUT/04-run$N.log" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "run $N did NOT apply (exit $rc); see $OUT/04-run$N.log"

  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' \
    -f /tmp/m1b-measure.sql > "$OUT/05-measure$N.txt" 2>&1
  rc=$?
  [ "$rc" -eq 0 ] || fail "measuring after run $N failed (exit $rc)"
  say "run $N applied and measured"
done

# -- 4. the verdict --------------------------------------------------------------------
cmp -s "$OUT/05-measure1.txt" "$OUT/05-measure2.txt"
rc=$?
[ "$rc" -eq 0 ] || fail "run 2 did not match run 1; diff: $(diff "$OUT/05-measure1.txt" "$OUT/05-measure2.txt" | tr '\n' ' ')"

# legacy_id coverage must equal the source document count, per table.
SRC=$(node "$(winpath "$MIGRATE_MJS")" --source-counts)
rc=$?
[ "$rc" -eq 0 ] || fail "could not count the source collections (exit $rc)"
printf '%s\n' "$SRC" > "$OUT/06-source-counts.txt"

while IFS='|' read -r t src; do
  line=$(grep "^$t|" "$OUT/05-measure2.txt")
  got=$(printf '%s' "$line" | cut -d'|' -f3)
  [ "$got" = "$src" ] || fail "$t: legacy_id IS NOT NULL = $got but the source holds $src documents"
done < "$OUT/06-source-counts.txt"

say ""
say "M1B-PASS: run 1 and run 2 agree, and legacy_id covers every source document."
cat "$OUT/05-measure2.txt" >&2
exit 0
