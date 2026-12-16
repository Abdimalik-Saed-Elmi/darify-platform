-- P3 F1, step 1: Finding A measured on a REAL migrated PostgreSQL, not read from files.
-- Run by measure-finding-a.sh against a scratch database that has 0001..000N applied.
-- For each of the six MongoDB guards: (a) does any UNIQUE index on the table cover exactly the
-- guard's columns, and (b) does a double insert of the guarded duplicate get ACCEPTED?
-- Output: one JSON document on stdout (the verdict channel), nothing else.

\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned

-- Insert one row with every NOT NULL column filled by a type-appropriate value, then the overrides.
-- Foreign keys are switched off for the session (session_replication_role = replica), so a guard is
-- measured on its own: the only constraint that can refuse the second row is a unique one.
CREATE OR REPLACE FUNCTION pg_temp.f1_insert(t regclass, overrides jsonb) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  filler jsonb := '{}'::jsonb;
  c record;
  v jsonb;
BEGIN
  FOR c IN
    SELECT a.attname, a.atttypid, ty.typtype, format_type(a.atttypid, a.atttypmod) AS ft
      FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid
     WHERE a.attrelid = t AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull AND a.attgenerated = ''
  LOOP
    IF c.attname = 'id' THEN v := to_jsonb(gen_random_uuid()::text);
    ELSIF c.typtype = 'e' THEN v := to_jsonb((SELECT enumlabel FROM pg_enum WHERE enumtypid = c.atttypid ORDER BY enumsortorder LIMIT 1));
    ELSIF c.ft LIKE 'timestamp%' THEN v := to_jsonb(now());
    ELSIF c.ft IN ('integer','bigint','double precision','smallint') OR c.ft LIKE 'numeric%' THEN v := to_jsonb(0);
    ELSIF c.ft = 'boolean' THEN v := to_jsonb(false);
    ELSIF c.ft IN ('jsonb','json') THEN v := '{}'::jsonb;
    ELSIF c.ft LIKE '%[]' THEN v := '[]'::jsonb;
    ELSE v := to_jsonb('f1-' || substr(md5(random()::text), 1, 12));
    END IF;
    filler := filler || jsonb_build_object(c.attname, v);
  END LOOP;
  EXECUTE format('INSERT INTO %s SELECT * FROM jsonb_populate_record(NULL::%s, $1)', t, t) USING filler || overrides;
END $f$;

-- Try the guarded duplicate; report ACCEPTED (both rows landed) or REFUSED (+ the index that refused).
CREATE OR REPLACE FUNCTION pg_temp.f1_double(t regclass, row_ jsonb) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE
  n_before int; n_after int; refused text := null;
BEGIN
  EXECUTE format('SELECT count(*) FROM %s', t) INTO n_before;
  PERFORM pg_temp.f1_insert(t, row_);
  BEGIN
    PERFORM pg_temp.f1_insert(t, row_);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS refused = CONSTRAINT_NAME;
  END;
  EXECUTE format('SELECT count(*) FROM %s', t) INTO n_after;
  RETURN jsonb_build_object('rowsAdded', n_after - n_before,
                            'duplicate', CASE WHEN refused IS NULL THEN 'ACCEPTED' ELSE 'REFUSED' END,
                            'refusedBy', refused);
END $f$;

-- A unique index covering EXACTLY these columns (any order), with its predicate.
CREATE OR REPLACE FUNCTION pg_temp.f1_unique_on(t text, cols text[]) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT coalesce(jsonb_agg(jsonb_build_object('index', ic.relname, 'predicate', pg_get_expr(i.indpred, i.indrelid))), '[]'::jsonb)
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_class tc ON tc.oid = i.indrelid
   WHERE tc.relname = t AND i.indisunique
     AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
           WHERE a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)) = (SELECT array_agg(x ORDER BY x) FROM unnest(cols) x)
$f$;

SET session_replication_role = replica;

SELECT jsonb_pretty(jsonb_build_object(
  'database', current_database(),
  'server', current_setting('server_version'),
  'migrationsApplied', (SELECT string_agg(f, ',') FROM unnest(string_to_array(:'applied', ',')) f),
  'guards', jsonb_build_array(
    jsonb_build_object('guard', 'FinancialPayment (companyId, gatewayReference)', 'table', 'financial_payment',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('financial_payment', ARRAY['company_id','gateway_reference']),
      'doubleInsert', pg_temp.f1_double('financial_payment', '{"company_id":"co-f1","gateway_reference":"WAAFI-REF-1","discount_type":"NONE"}')),
    jsonb_build_object('guard', 'FinancialPayment (companyId, receiptNumber)', 'table', 'financial_payment',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('financial_payment', ARRAY['company_id','receipt_number']),
      'doubleInsert', pg_temp.f1_double('financial_payment', '{"company_id":"co-f1","receipt_number":"RCP-0001","discount_type":"NONE"}')),
    jsonb_build_object('guard', 'UtilityCharge (companyId, unitId, type, periodStart) live', 'table', 'utility_charge',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('utility_charge', ARRAY['company_id','unit_id','type','period_start']),
      'doubleInsert', pg_temp.f1_double('utility_charge', '{"company_id":"co-f1","unit_id":"unit-1","period_start":"2026-01-01T00:00:00Z","is_deleted":false}')),
    jsonb_build_object('guard', 'pm_reservations (companyId, unitId) where HELD', 'table', 'pm_reservations',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('pm_reservations', ARRAY['company_id','unit_id']),
      'doubleInsert', pg_temp.f1_double('pm_reservations', '{"company_id":"co-f1","unit_id":"unit-1","state":"HELD"}')),
    jsonb_build_object('guard', 'one_active_mandate_per_unit', 'table', 'pm_management_mandates',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('pm_management_mandates', ARRAY['unit_id']),
      'doubleInsert', pg_temp.f1_double('pm_management_mandates', '{"company_id":"co-f1","unit_id":"unit-1","is_active":true,"is_deleted":false}')),
    jsonb_build_object('guard', 'one_live_bill_per_unit_period', 'table', 'utility_bill',
      'uniqueIndexOnColumns', pg_temp.f1_unique_on('utility_bill', ARRAY['unit_id','billing_period_start','billing_period_end']),
      'doubleInsert', pg_temp.f1_double('utility_bill', '{"company_id":"co-f1","unit_id":"unit-1","billing_period_start":"2026-01-01T00:00:00Z","billing_period_end":"2026-01-31T00:00:00Z","is_voided":false}'))
  )
));
