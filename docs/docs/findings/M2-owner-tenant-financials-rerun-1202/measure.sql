-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.
SELECT 'company' AS tbl,
  (SELECT count(*) FROM "company") AS rows,
  (SELECT count(*) FROM "company" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company" t) s) AS checksum
UNION ALL
SELECT 'company_pdf_settings' AS tbl,
  (SELECT count(*) FROM "company_pdf_settings") AS rows,
  (SELECT count(*) FROM "company_pdf_settings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_pdf_settings" t) s) AS checksum
UNION ALL
SELECT 'company_waafipay_settings' AS tbl,
  (SELECT count(*) FROM "company_waafipay_settings") AS rows,
  (SELECT count(*) FROM "company_waafipay_settings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_waafipay_settings" t) s) AS checksum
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
SELECT 'core_persons' AS tbl,
  (SELECT count(*) FROM "core_persons") AS rows,
  (SELECT count(*) FROM "core_persons" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "core_persons" t) s) AS checksum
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
SELECT 'pm_building_attachments' AS tbl,
  (SELECT count(*) FROM "pm_building_attachments") AS rows,
  (SELECT count(*) FROM "pm_building_attachments" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_building_attachments" t) s) AS checksum
UNION ALL
SELECT 'unit' AS tbl,
  (SELECT count(*) FROM "unit") AS rows,
  (SELECT count(*) FROM "unit" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit" t) s) AS checksum
UNION ALL
SELECT 'staff_assignment' AS tbl,
  (SELECT count(*) FROM "staff_assignment") AS rows,
  (SELECT count(*) FROM "staff_assignment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "staff_assignment" t) s) AS checksum
UNION ALL
SELECT 'ownership' AS tbl,
  (SELECT count(*) FROM "ownership") AS rows,
  (SELECT count(*) FROM "ownership" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "ownership" t) s) AS checksum
UNION ALL
SELECT 'tenant' AS tbl,
  (SELECT count(*) FROM "tenant") AS rows,
  (SELECT count(*) FROM "tenant" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "tenant" t) s) AS checksum
UNION ALL
SELECT 'lease' AS tbl,
  (SELECT count(*) FROM "lease") AS rows,
  (SELECT count(*) FROM "lease" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "lease" t) s) AS checksum
UNION ALL
SELECT 'lease_tenant' AS tbl,
  (SELECT count(*) FROM "lease_tenant") AS rows,
  (SELECT count(*) FROM "lease_tenant" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "lease_tenant" t) s) AS checksum
UNION ALL
SELECT 'rent_schedule' AS tbl,
  (SELECT count(*) FROM "rent_schedule") AS rows,
  (SELECT count(*) FROM "rent_schedule" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "rent_schedule" t) s) AS checksum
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
SELECT 'invoice' AS tbl,
  (SELECT count(*) FROM "invoice") AS rows,
  (SELECT count(*) FROM "invoice" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "invoice" t) s) AS checksum
UNION ALL
SELECT 'utility_charge' AS tbl,
  (SELECT count(*) FROM "utility_charge") AS rows,
  (SELECT count(*) FROM "utility_charge" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "utility_charge" t) s) AS checksum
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
SELECT 'financial_payment' AS tbl,
  (SELECT count(*) FROM "financial_payment") AS rows,
  (SELECT count(*) FROM "financial_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "financial_payment" t) s) AS checksum
UNION ALL
SELECT 'waafipay_transactions' AS tbl,
  (SELECT count(*) FROM "waafipay_transactions") AS rows,
  (SELECT count(*) FROM "waafipay_transactions" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "waafipay_transactions" t) s) AS checksum
UNION ALL
SELECT 'owner_invoice' AS tbl,
  (SELECT count(*) FROM "owner_invoice") AS rows,
  (SELECT count(*) FROM "owner_invoice" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "owner_invoice" t) s) AS checksum
UNION ALL
SELECT 'owner_invoice_line' AS tbl,
  (SELECT count(*) FROM "owner_invoice_line") AS rows,
  (SELECT count(*) FROM "owner_invoice_line" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "owner_invoice_line" t) s) AS checksum
UNION ALL
SELECT 'owner_invoice_payment' AS tbl,
  (SELECT count(*) FROM "owner_invoice_payment") AS rows,
  (SELECT count(*) FROM "owner_invoice_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "owner_invoice_payment" t) s) AS checksum
UNION ALL
SELECT 'owner_ledger_transaction' AS tbl,
  (SELECT count(*) FROM "owner_ledger_transaction") AS rows,
  (SELECT count(*) FROM "owner_ledger_transaction" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "owner_ledger_transaction" t) s) AS checksum
UNION ALL
SELECT 'maintenance_request' AS tbl,
  (SELECT count(*) FROM "maintenance_request") AS rows,
  (SELECT count(*) FROM "maintenance_request" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "maintenance_request" t) s) AS checksum
UNION ALL
SELECT 'expense_category' AS tbl,
  (SELECT count(*) FROM "expense_category") AS rows,
  (SELECT count(*) FROM "expense_category" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "expense_category" t) s) AS checksum
UNION ALL
SELECT 'expense' AS tbl,
  (SELECT count(*) FROM "expense") AS rows,
  (SELECT count(*) FROM "expense" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "expense" t) s) AS checksum
ORDER BY 1;
