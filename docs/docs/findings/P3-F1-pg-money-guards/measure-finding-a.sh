#!/usr/bin/env bash
# P3 F1, step 1: Finding A on a REAL migrated PostgreSQL.
#   measure-finding-a.sh <label> <migration files...>
# Makes a scratch database f1_<label> on sukaan-pg, applies the named files of
# apps/api/prisma/migrations-postgres in order (ON_ERROR_STOP), lists pg_indexes for the five
# guarded tables, runs measure-finding-a.sql (one JSON document), and drops the database.
# Writes <label>-pg-indexes.txt and <label>-finding-a.json beside this script.
# Exit 0 = measured (whatever the answer); 2 = could not measure. The JSON is the verdict channel.
set -u
export MSYS_NO_PATHCONV=1  # Git Bash would rewrite the container paths (/tmp/...) into Windows ones
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$HERE/../../../../apps/api"
PG_CONTAINER="${F1_PG_CONTAINER:-sukaan-pg}"
PG_USER="${F1_PG_USER:-sukaan}"
LABEL="$1"; shift
DB="f1_${LABEL//-/_}"
cannot() { echo "CANNOT MEASURE: $*" >&2; docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -c "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1; exit 2; }
winpath() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }

docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null || cannot "create $DB"
applied=()
for f in "$@"; do
  docker cp "$(winpath "$API/prisma/migrations-postgres/$f")" "$PG_CONTAINER:/tmp/$DB-$f" >/dev/null 2>&1 || cannot "copy $f"
  docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$DB" -v ON_ERROR_STOP=1 -q -f "/tmp/$DB-$f" >"$HERE/$LABEL-apply-$f.log" 2>&1 || cannot "apply $f (see $LABEL-apply-$f.log)"
  docker exec "$PG_CONTAINER" rm -f "/tmp/$DB-$f"
  rm -f "$HERE/$LABEL-apply-$f.log"
  applied+=("$f")
done
docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$DB" -v ON_ERROR_STOP=1 -c \
  "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE tablename IN ('financial_payment','utility_charge','pm_reservations','pm_management_mandates','utility_bill') ORDER BY tablename, indexname" \
  >"$HERE/$LABEL-pg-indexes.txt" 2>&1 || cannot "pg_indexes"
docker cp "$(winpath "$HERE/measure-finding-a.sql")" "$PG_CONTAINER:/tmp/$DB-measure.sql" >/dev/null 2>&1 || cannot "copy measure sql"
IFS=,; list="${applied[*]}"; unset IFS
docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$DB" -q -v applied="$list" -f "/tmp/$DB-measure.sql" >"$HERE/$LABEL-finding-a.json" 2>"$HERE/$LABEL-finding-a.err" || cannot "measure (see $LABEL-finding-a.err)"
[ -s "$HERE/$LABEL-finding-a.err" ] || rm -f "$HERE/$LABEL-finding-a.err"
docker exec "$PG_CONTAINER" rm -f "/tmp/$DB-measure.sql"
docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d postgres -c "DROP DATABASE $DB" >/dev/null || cannot "drop $DB"
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$(winpath "$HERE/$LABEL-finding-a.json")" || cannot "output is not JSON"
exit 0
