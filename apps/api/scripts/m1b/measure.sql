-- M1b measurement: row count, legacy_id coverage, and a per-table checksum.
--
-- THE CHECKSUM. For each of the three tables it is
--
--     sha256( concat of every row's to_jsonb(row)::text, sorted )
--
-- computed inside PostgreSQL, so the number is taken from the database and not from the
-- migration script's own memory. to_jsonb(t.*) renders EVERY column of the row, including
-- id, legacy_id, the timestamps, the enum, the text[] and all eight money/quantity floats;
-- jsonb normalises key order, so the text is stable for a given row content. The rows are
-- ordered by that same text, which is a total order, so the concatenation is stable
-- regardless of heap or insertion order.
--
-- Why a single altered field moves it: the altered column appears inside exactly one row's
-- jsonb text, so that row's signature changes, so the concatenation changes, so the digest
-- changes. A checksum over row counts could not see it, which is the point.
--
-- The output is one row per table, machine-readable with -t -A -F'|'.

SELECT
  'company' AS tbl,
  (SELECT count(*) FROM company) AS rows,
  (SELECT count(*) FROM company WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM company t) s) AS checksum
UNION ALL
SELECT
  'building',
  (SELECT count(*) FROM building),
  (SELECT count(*) FROM building WHERE legacy_id IS NOT NULL),
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM building t) s)
UNION ALL
SELECT
  'unit',
  (SELECT count(*) FROM unit),
  (SELECT count(*) FROM unit WHERE legacy_id IS NOT NULL),
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM unit t) s);
