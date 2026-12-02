-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.
SELECT 'company' AS tbl,
  (SELECT count(*) FROM "company") AS rows,
  (SELECT count(*) FROM "company" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company" t) s) AS checksum
UNION ALL
SELECT 'company_settings' AS tbl,
  (SELECT count(*) FROM "company_settings") AS rows,
  (SELECT count(*) FROM "company_settings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_settings" t) s) AS checksum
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
SELECT 'core_addresses' AS tbl,
  (SELECT count(*) FROM "core_addresses") AS rows,
  (SELECT count(*) FROM "core_addresses" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "core_addresses" t) s) AS checksum
UNION ALL
SELECT 'core_properties' AS tbl,
  (SELECT count(*) FROM "core_properties") AS rows,
  (SELECT count(*) FROM "core_properties" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "core_properties" t) s) AS checksum
UNION ALL
SELECT 'building' AS tbl,
  (SELECT count(*) FROM "building") AS rows,
  (SELECT count(*) FROM "building" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "building" t) s) AS checksum
UNION ALL
SELECT 'unit_type' AS tbl,
  (SELECT count(*) FROM "unit_type") AS rows,
  (SELECT count(*) FROM "unit_type" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit_type" t) s) AS checksum
UNION ALL
SELECT 'unit' AS tbl,
  (SELECT count(*) FROM "unit") AS rows,
  (SELECT count(*) FROM "unit" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit" t) s) AS checksum
UNION ALL
SELECT 'ownership' AS tbl,
  (SELECT count(*) FROM "ownership") AS rows,
  (SELECT count(*) FROM "ownership" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "ownership" t) s) AS checksum
UNION ALL
SELECT 'platform_entitlements' AS tbl,
  (SELECT count(*) FROM "platform_entitlements") AS rows,
  (SELECT count(*) FROM "platform_entitlements" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "platform_entitlements" t) s) AS checksum
UNION ALL
SELECT 'platform_entitlement_changes' AS tbl,
  (SELECT count(*) FROM "platform_entitlement_changes") AS rows,
  (SELECT count(*) FROM "platform_entitlement_changes" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "platform_entitlement_changes" t) s) AS checksum
UNION ALL
SELECT 'platform_user_module_access' AS tbl,
  (SELECT count(*) FROM "platform_user_module_access") AS rows,
  (SELECT count(*) FROM "platform_user_module_access" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "platform_user_module_access" t) s) AS checksum
UNION ALL
SELECT 'books_settings' AS tbl,
  (SELECT count(*) FROM "books_settings") AS rows,
  (SELECT count(*) FROM "books_settings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "books_settings" t) s) AS checksum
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
SELECT 'ledger_account' AS tbl,
  (SELECT count(*) FROM "ledger_account") AS rows,
  (SELECT count(*) FROM "ledger_account" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "ledger_account" t) s) AS checksum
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
SELECT 'account_transaction' AS tbl,
  (SELECT count(*) FROM "account_transaction") AS rows,
  (SELECT count(*) FROM "account_transaction" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "account_transaction" t) s) AS checksum
UNION ALL
SELECT 'document_number_counter' AS tbl,
  (SELECT count(*) FROM "document_number_counter") AS rows,
  (SELECT count(*) FROM "document_number_counter" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "document_number_counter" t) s) AS checksum
UNION ALL
SELECT 'document' AS tbl,
  (SELECT count(*) FROM "document") AS rows,
  (SELECT count(*) FROM "document" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "document" t) s) AS checksum
UNION ALL
SELECT 'posting_failure' AS tbl,
  (SELECT count(*) FROM "posting_failure") AS rows,
  (SELECT count(*) FROM "posting_failure" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "posting_failure" t) s) AS checksum
UNION ALL
SELECT 'sms_message' AS tbl,
  (SELECT count(*) FROM "sms_message") AS rows,
  (SELECT count(*) FROM "sms_message" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "sms_message" t) s) AS checksum
UNION ALL
SELECT 'outbound_message' AS tbl,
  (SELECT count(*) FROM "outbound_message") AS rows,
  (SELECT count(*) FROM "outbound_message" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "outbound_message" t) s) AS checksum
UNION ALL
SELECT 'assoc_associations' AS tbl,
  (SELECT count(*) FROM "assoc_associations") AS rows,
  (SELECT count(*) FROM "assoc_associations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_associations" t) s) AS checksum
UNION ALL
SELECT 'assoc_units' AS tbl,
  (SELECT count(*) FROM "assoc_units") AS rows,
  (SELECT count(*) FROM "assoc_units" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_units" t) s) AS checksum
UNION ALL
SELECT 'assoc_quotas' AS tbl,
  (SELECT count(*) FROM "assoc_quotas") AS rows,
  (SELECT count(*) FROM "assoc_quotas" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_quotas" t) s) AS checksum
UNION ALL
SELECT 'assoc_building_attachments' AS tbl,
  (SELECT count(*) FROM "assoc_building_attachments") AS rows,
  (SELECT count(*) FROM "assoc_building_attachments" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_building_attachments" t) s) AS checksum
UNION ALL
SELECT 'assoc_shared_parts' AS tbl,
  (SELECT count(*) FROM "assoc_shared_parts") AS rows,
  (SELECT count(*) FROM "assoc_shared_parts" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_shared_parts" t) s) AS checksum
UNION ALL
SELECT 'assoc_committee_members' AS tbl,
  (SELECT count(*) FROM "assoc_committee_members") AS rows,
  (SELECT count(*) FROM "assoc_committee_members" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_committee_members" t) s) AS checksum
UNION ALL
SELECT 'assoc_budgets' AS tbl,
  (SELECT count(*) FROM "assoc_budgets") AS rows,
  (SELECT count(*) FROM "assoc_budgets" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_budgets" t) s) AS checksum
UNION ALL
SELECT 'assoc_budget_months' AS tbl,
  (SELECT count(*) FROM "assoc_budget_months") AS rows,
  (SELECT count(*) FROM "assoc_budget_months" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_budget_months" t) s) AS checksum
UNION ALL
SELECT 'assoc_budget_cancellations' AS tbl,
  (SELECT count(*) FROM "assoc_budget_cancellations") AS rows,
  (SELECT count(*) FROM "assoc_budget_cancellations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_budget_cancellations" t) s) AS checksum
UNION ALL
SELECT 'assoc_levy_runs' AS tbl,
  (SELECT count(*) FROM "assoc_levy_runs") AS rows,
  (SELECT count(*) FROM "assoc_levy_runs" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levy_runs" t) s) AS checksum
UNION ALL
SELECT 'assoc_levies' AS tbl,
  (SELECT count(*) FROM "assoc_levies") AS rows,
  (SELECT count(*) FROM "assoc_levies" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levies" t) s) AS checksum
UNION ALL
SELECT 'assoc_levy_exclusions' AS tbl,
  (SELECT count(*) FROM "assoc_levy_exclusions") AS rows,
  (SELECT count(*) FROM "assoc_levy_exclusions" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levy_exclusions" t) s) AS checksum
UNION ALL
SELECT 'assoc_levy_payments' AS tbl,
  (SELECT count(*) FROM "assoc_levy_payments") AS rows,
  (SELECT count(*) FROM "assoc_levy_payments" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levy_payments" t) s) AS checksum
UNION ALL
SELECT 'assoc_levy_allocations' AS tbl,
  (SELECT count(*) FROM "assoc_levy_allocations") AS rows,
  (SELECT count(*) FROM "assoc_levy_allocations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levy_allocations" t) s) AS checksum
UNION ALL
SELECT 'assoc_levy_reopenings' AS tbl,
  (SELECT count(*) FROM "assoc_levy_reopenings") AS rows,
  (SELECT count(*) FROM "assoc_levy_reopenings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_levy_reopenings" t) s) AS checksum
UNION ALL
SELECT 'assoc_reconciliations' AS tbl,
  (SELECT count(*) FROM "assoc_reconciliations") AS rows,
  (SELECT count(*) FROM "assoc_reconciliations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_reconciliations" t) s) AS checksum
UNION ALL
SELECT 'assoc_reconciliation_resolutions' AS tbl,
  (SELECT count(*) FROM "assoc_reconciliation_resolutions") AS rows,
  (SELECT count(*) FROM "assoc_reconciliation_resolutions" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "assoc_reconciliation_resolutions" t) s) AS checksum
ORDER BY 1;
