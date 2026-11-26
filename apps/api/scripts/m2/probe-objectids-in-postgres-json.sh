#!/usr/bin/env bash
# M2 worker `m2-sales-settings` - HOW MANY MONGODB ObjectIds ARE STILL INSIDE THE POSTGRESQL SIDE'S
# JSON COLUMNS, counted INSIDE PostgreSQL.
#
# WHY THIS EXISTS, and it is the one fault of this lane the comparator CANNOT see. The migration
# translates an id that is a COLUMN (a relation, or a declared opaque id column). An id that is a
# VALUE INSIDE A Json COLUMN - a double-sale hold's `matches` and `record`, a deal event's `facts`,
# a unit event's `summary`, an audit row's before/after image - is carried across verbatim, so the
# PostgreSQL row holds a 24-hex MongoDB ObjectId that is the id of NO ROW in that database. A read
# route that returns the Json as it is stored then answers THE SAME BYTES on both sides, and the
# comparator reports IDENTICAL - identical, and pointing nowhere on one of the two sides.
#
# One line per Json column that holds at least one:  <table>.<column>|<rows>|<objectId strings>
# The last line is the total. Exit 0 always that it could answer; 2 if it could not.
#
# Usage: bash apps/api/scripts/m2/probe-objectids-in-postgres-json.sh
set -u
export MSYS_NO_PATHCONV=1
PG_CONTAINER="${M2_PG_CONTAINER:-sukaan-pg}"
PG_USER="${M2_PG_USER:-sukaan}"
PG_DB="${M2_PG_DB:-m2_sales_settings_pg}"
q() { docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F'|' -v ON_ERROR_STOP=1 -c "$1"; }

cols="$(q "select table_name, column_name from information_schema.columns where table_schema='public' and data_type in ('json','jsonb') order by 1,2")"
rc=$?
[ "$rc" -eq 0 ] || { echo "PROBE-CANNOT-ANSWER: could not list the Json columns of $PG_DB (exit $rc)" >&2; exit 2; }

total_rows=0
total_ids=0
n_cols=0
for row in $(printf '%s\n' "$cols" | tr -d '\r'); do
  t="${row%%|*}"
  c="${row##*|}"
  n_cols=$((n_cols + 1))
  out="$(q "select count(*), coalesce(sum((select count(*) from regexp_matches(\"$c\"::text, '\"[0-9a-f]{24}\"', 'g'))),0) from \"$t\" where \"$c\"::text ~ '\"[0-9a-f]{24}\"'")"
  rc=$?
  [ "$rc" -eq 0 ] || { echo "PROBE-CANNOT-ANSWER: counting $t.$c failed (exit $rc)" >&2; exit 2; }
  rows="${out%%|*}"
  ids="${out##*|}"
  if [ "$rows" != "0" ]; then
    printf '%s.%s|%s|%s\n' "$t" "$c" "$rows" "$ids"
    total_rows=$((total_rows + rows))
    total_ids=$((total_ids + ids))
  fi
done
printf '# %s Json column(s) examined in %s; %s row(s) hold %s quoted 24-hex string(s)\n' "$n_cols" "$PG_DB" "$total_rows" "$total_ids"
exit 0
