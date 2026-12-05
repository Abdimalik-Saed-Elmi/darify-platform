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
SELECT 'pm_building_owners' AS tbl,
  (SELECT count(*) FROM "pm_building_owners") AS rows,
  (SELECT count(*) FROM "pm_building_owners" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_building_owners" t) s) AS checksum
UNION ALL
SELECT 'unit' AS tbl,
  (SELECT count(*) FROM "unit") AS rows,
  (SELECT count(*) FROM "unit" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit" t) s) AS checksum
UNION ALL
SELECT 'pm_rental_units' AS tbl,
  (SELECT count(*) FROM "pm_rental_units") AS rows,
  (SELECT count(*) FROM "pm_rental_units" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_rental_units" t) s) AS checksum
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
SELECT 'account_transaction' AS tbl,
  (SELECT count(*) FROM "account_transaction") AS rows,
  (SELECT count(*) FROM "account_transaction" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "account_transaction" t) s) AS checksum
UNION ALL
SELECT 'ledger_account' AS tbl,
  (SELECT count(*) FROM "ledger_account") AS rows,
  (SELECT count(*) FROM "ledger_account" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "ledger_account" t) s) AS checksum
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
SELECT 'financial_payment' AS tbl,
  (SELECT count(*) FROM "financial_payment") AS rows,
  (SELECT count(*) FROM "financial_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "financial_payment" t) s) AS checksum
UNION ALL
SELECT 'expense_category' AS tbl,
  (SELECT count(*) FROM "expense_category") AS rows,
  (SELECT count(*) FROM "expense_category" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "expense_category" t) s) AS checksum
UNION ALL
SELECT 'maintenance_request' AS tbl,
  (SELECT count(*) FROM "maintenance_request") AS rows,
  (SELECT count(*) FROM "maintenance_request" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "maintenance_request" t) s) AS checksum
UNION ALL
SELECT 'expense' AS tbl,
  (SELECT count(*) FROM "expense") AS rows,
  (SELECT count(*) FROM "expense" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "expense" t) s) AS checksum
UNION ALL
SELECT 'unit_of_measure' AS tbl,
  (SELECT count(*) FROM "unit_of_measure") AS rows,
  (SELECT count(*) FROM "unit_of_measure" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit_of_measure" t) s) AS checksum
UNION ALL
SELECT 'inventory_category' AS tbl,
  (SELECT count(*) FROM "inventory_category") AS rows,
  (SELECT count(*) FROM "inventory_category" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "inventory_category" t) s) AS checksum
UNION ALL
SELECT 'inventory_item' AS tbl,
  (SELECT count(*) FROM "inventory_item") AS rows,
  (SELECT count(*) FROM "inventory_item" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "inventory_item" t) s) AS checksum
UNION ALL
SELECT 'stock_batch' AS tbl,
  (SELECT count(*) FROM "stock_batch") AS rows,
  (SELECT count(*) FROM "stock_batch" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "stock_batch" t) s) AS checksum
UNION ALL
SELECT 'inventory_usage' AS tbl,
  (SELECT count(*) FROM "inventory_usage") AS rows,
  (SELECT count(*) FROM "inventory_usage" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "inventory_usage" t) s) AS checksum
UNION ALL
SELECT 'stock_batch_draw' AS tbl,
  (SELECT count(*) FROM "stock_batch_draw") AS rows,
  (SELECT count(*) FROM "stock_batch_draw" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "stock_batch_draw" t) s) AS checksum
UNION ALL
SELECT 'supplier_bill' AS tbl,
  (SELECT count(*) FROM "supplier_bill") AS rows,
  (SELECT count(*) FROM "supplier_bill" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "supplier_bill" t) s) AS checksum
UNION ALL
SELECT 'supplier_payment' AS tbl,
  (SELECT count(*) FROM "supplier_payment") AS rows,
  (SELECT count(*) FROM "supplier_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "supplier_payment" t) s) AS checksum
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
UNION ALL
SELECT 'journal_entry' AS tbl,
  (SELECT count(*) FROM "journal_entry") AS rows,
  (SELECT count(*) FROM "journal_entry" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "journal_entry" t) s) AS checksum
UNION ALL
SELECT 'journal_line' AS tbl,
  (SELECT count(*) FROM "journal_line") AS rows,
  (SELECT count(*) FROM "journal_line" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "journal_line" t) s) AS checksum
UNION ALL
SELECT 'pm_reservations' AS tbl,
  (SELECT count(*) FROM "pm_reservations") AS rows,
  (SELECT count(*) FROM "pm_reservations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_reservations" t) s) AS checksum
UNION ALL
SELECT 'pm_reservation_events' AS tbl,
  (SELECT count(*) FROM "pm_reservation_events") AS rows,
  (SELECT count(*) FROM "pm_reservation_events" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_reservation_events" t) s) AS checksum
ORDER BY 1;
