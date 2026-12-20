-- =====================================================================================
-- 0006_one_invoice_per_rent_period.sql
--
-- NO RENT PERIOD OF A LEASE IS INVOICED TWICE (CONTEXT.md, Billing Period), held by the database.
-- Hand-written, not generated. It runs after 0005_money_guards_partial_unique.sql and is applied by
-- scripts/postgres-boot/apply-raw-ddl.js with 0002..0005, statement by statement.
--
-- THE RULE IS THE APPLICATION'S (src/services/financial/rent-periods.ts), not a new one:
--   which Invoices bill rent   invoiceRentPeriods: not deleted, not cancelled, not utility-only; its stored
--                              rent lines when it has any, else its own period unless it billed no rent
--                              (rent_amount 0). A null rent_amount (an old Invoice) bills its period.
--   which days a period holds  dayIndex: each end is rounded to the nearest UTC day.
--   what clashes               rentPeriodsClash: the same period, or more than one shared boundary day.
-- The application checks first, in the transaction that writes the Invoice. This answers for two writers
-- that pass that check together, and for any writer that forgets it.
--
-- HOW THE DAYS ARE HELD. sukaan_invoice_rent_days returns the covered days as an int4multirange in HALF days,
-- so that `&&` is exactly rentPeriodsClash: a period from day s to day e is [2s+1, 2e), and a one-day period
-- (s = e) is the single point [2s, 2s+1). Two periods sharing only a boundary day do not meet; two equal
-- one-day periods do, which a plain half-open range [s, e) would miss because it is empty.
--
-- WHY AN EXPRESSION AND NOT A COLUMN OR A TABLE OF PERIODS. A multi-period Invoice keeps its periods in the
-- rent_periods JSON. A second table of them would be one more thing each writer must remember; a generated
-- column would be a column every whole-row reader and loader meets. The constraint reads the stored row itself.
--
-- IT NEVER FAILS A SAVE FOR A MALFORMED LINE. A rent line whose dates are not what the application writes
-- (ISO 8601 in UTC) is left out, as parseRentPeriods leaves out a line it cannot read; the function converts
-- nothing it has not matched first, so it cannot raise. A period that ends before it starts holds no day here
-- (the application's check still compares it).
--
-- btree_gist gives the equality on lease_id beside the range. It ships with PostgreSQL and is a trusted
-- extension (13 and later): the database's owner may create it. Multiranges need PostgreSQL 14.
--
-- Not in schema.postgres.prisma, on purpose: Prisma's schema language cannot state an exclusion constraint.
-- Rows already stored must satisfy it: count the overlaps before an import
-- (apps/api/scripts/count-overlapping-rent-invoices.ts).
-- =====================================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

CREATE OR REPLACE FUNCTION sukaan_invoice_rent_days(rent_periods jsonb, rent_amount double precision, period_start timestamp, period_end timestamp)
RETURNS int4multirange LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $days$
  WITH line AS (
    SELECT l ->> 'periodStart' AS a, l ->> 'periodEnd' AS b
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(rent_periods) = 'array' THEN rent_periods ELSE '[]'::jsonb END) AS x(l)
     WHERE jsonb_typeof(l) = 'object'
       AND jsonb_typeof(l -> 'periodStart') = 'string'
       AND jsonb_typeof(l -> 'periodEnd') = 'string'
  ), stored AS (
    SELECT d.s, d.e
      FROM line
     CROSS JOIN LATERAL (
       SELECT CASE WHEN a ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]+)?Z)?$'
                   THEN make_date(substr(a, 1, 4)::int, substr(a, 6, 2)::int, 1) - DATE '1970-01-01' + substr(a, 9, 2)::int - 1
                        + CASE WHEN substr(a, 12, 1) IN ('1', '2') AND substr(a, 12, 2) NOT IN ('10', '11') THEN 1 ELSE 0 END END AS s,
              CASE WHEN b ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]+)?Z)?$'
                   THEN make_date(substr(b, 1, 4)::int, substr(b, 6, 2)::int, 1) - DATE '1970-01-01' + substr(b, 9, 2)::int - 1
                        + CASE WHEN substr(b, 12, 1) IN ('1', '2') AND substr(b, 12, 2) NOT IN ('10', '11') THEN 1 ELSE 0 END END AS e
     ) AS d
     WHERE d.s IS NOT NULL AND d.e IS NOT NULL
  ), covered AS (
    SELECT s, e FROM stored
    UNION ALL
    SELECT (period_start + INTERVAL '12 hours')::date - DATE '1970-01-01', (period_end + INTERVAL '12 hours')::date - DATE '1970-01-01'
     WHERE NOT EXISTS (SELECT 1 FROM stored) AND rent_amount IS DISTINCT FROM 0
  )
  SELECT COALESCE(range_agg(CASE WHEN s < e THEN int4range(2 * s + 1, 2 * e) WHEN s = e THEN int4range(2 * s, 2 * s + 1) ELSE 'empty'::int4range END), '{}'::int4multirange)
    FROM covered
$days$;

ALTER TABLE "invoice" ADD CONSTRAINT "invoice_lease_rent_period_live_excl" EXCLUDE USING gist ("lease_id" WITH =, sukaan_invoice_rent_days("rent_periods", "rent_amount", "period_start_date", "period_end_date") WITH &&) WHERE ("lease_id" IS NOT NULL AND "is_deleted" = false AND "status" <> 'CANCELLED' AND "is_utility_only" IS NOT TRUE);

COMMIT;
