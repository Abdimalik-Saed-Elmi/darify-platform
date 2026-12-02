-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.
SELECT 'company' AS tbl,
  (SELECT count(*) FROM "company") AS rows,
  (SELECT count(*) FROM "company" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company" t) s) AS checksum
UNION ALL
SELECT 'supplier' AS tbl,
  (SELECT count(*) FROM "supplier") AS rows,
  (SELECT count(*) FROM "supplier" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "supplier" t) s) AS checksum
UNION ALL
SELECT 'utility_company' AS tbl,
  (SELECT count(*) FROM "utility_company") AS rows,
  (SELECT count(*) FROM "utility_company" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "utility_company" t) s) AS checksum
UNION ALL
SELECT 'user' AS tbl,
  (SELECT count(*) FROM "user") AS rows,
  (SELECT count(*) FROM "user" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "user" t) s) AS checksum
UNION ALL
SELECT 'unit_type' AS tbl,
  (SELECT count(*) FROM "unit_type") AS rows,
  (SELECT count(*) FROM "unit_type" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit_type" t) s) AS checksum
UNION ALL
SELECT 'building' AS tbl,
  (SELECT count(*) FROM "building") AS rows,
  (SELECT count(*) FROM "building" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "building" t) s) AS checksum
UNION ALL
SELECT 'unit' AS tbl,
  (SELECT count(*) FROM "unit") AS rows,
  (SELECT count(*) FROM "unit" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit" t) s) AS checksum
UNION ALL
SELECT 'tenant' AS tbl,
  (SELECT count(*) FROM "tenant") AS rows,
  (SELECT count(*) FROM "tenant" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "tenant" t) s) AS checksum
UNION ALL
SELECT 'utility_customer' AS tbl,
  (SELECT count(*) FROM "utility_customer") AS rows,
  (SELECT count(*) FROM "utility_customer" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "utility_customer" t) s) AS checksum
UNION ALL
SELECT 'utility_bill' AS tbl,
  (SELECT count(*) FROM "utility_bill") AS rows,
  (SELECT count(*) FROM "utility_bill" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "utility_bill" t) s) AS checksum
UNION ALL
SELECT 'account' AS tbl,
  (SELECT count(*) FROM "account") AS rows,
  (SELECT count(*) FROM "account" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "account" t) s) AS checksum
UNION ALL
SELECT 'payment_method' AS tbl,
  (SELECT count(*) FROM "payment_method") AS rows,
  (SELECT count(*) FROM "payment_method" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "payment_method" t) s) AS checksum
UNION ALL
SELECT 'account_transaction' AS tbl,
  (SELECT count(*) FROM "account_transaction") AS rows,
  (SELECT count(*) FROM "account_transaction" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "account_transaction" t) s) AS checksum
UNION ALL
SELECT 'bulk_utility_bill' AS tbl,
  (SELECT count(*) FROM "bulk_utility_bill") AS rows,
  (SELECT count(*) FROM "bulk_utility_bill" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "bulk_utility_bill" t) s) AS checksum
UNION ALL
SELECT 'bulk_utility_bill_payment' AS tbl,
  (SELECT count(*) FROM "bulk_utility_bill_payment") AS rows,
  (SELECT count(*) FROM "bulk_utility_bill_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "bulk_utility_bill_payment" t) s) AS checksum
ORDER BY 1;
