-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.
SELECT 'subscription_feature_definition' AS tbl,
  (SELECT count(*) FROM "subscription_feature_definition") AS rows,
  (SELECT count(*) FROM "subscription_feature_definition" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_feature_definition" t) s) AS checksum
UNION ALL
SELECT 'subscription_plan' AS tbl,
  (SELECT count(*) FROM "subscription_plan") AS rows,
  (SELECT count(*) FROM "subscription_plan" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_plan" t) s) AS checksum
UNION ALL
SELECT 'subscription_plan_version' AS tbl,
  (SELECT count(*) FROM "subscription_plan_version") AS rows,
  (SELECT count(*) FROM "subscription_plan_version" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_plan_version" t) s) AS checksum
UNION ALL
SELECT 'subscription_plan_feature' AS tbl,
  (SELECT count(*) FROM "subscription_plan_feature") AS rows,
  (SELECT count(*) FROM "subscription_plan_feature" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_plan_feature" t) s) AS checksum
UNION ALL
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
SELECT 'company_membership' AS tbl,
  (SELECT count(*) FROM "company_membership") AS rows,
  (SELECT count(*) FROM "company_membership" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_membership" t) s) AS checksum
UNION ALL
SELECT 'promo_code' AS tbl,
  (SELECT count(*) FROM "promo_code") AS rows,
  (SELECT count(*) FROM "promo_code" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "promo_code" t) s) AS checksum
UNION ALL
SELECT 'platform_waafipay_transactions' AS tbl,
  (SELECT count(*) FROM "platform_waafipay_transactions") AS rows,
  (SELECT count(*) FROM "platform_waafipay_transactions" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "platform_waafipay_transactions" t) s) AS checksum
UNION ALL
SELECT 'platform_payment' AS tbl,
  (SELECT count(*) FROM "platform_payment") AS rows,
  (SELECT count(*) FROM "platform_payment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "platform_payment" t) s) AS checksum
UNION ALL
SELECT 'promo_code_usage' AS tbl,
  (SELECT count(*) FROM "promo_code_usage") AS rows,
  (SELECT count(*) FROM "promo_code_usage" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "promo_code_usage" t) s) AS checksum
UNION ALL
SELECT 'company_override' AS tbl,
  (SELECT count(*) FROM "company_override") AS rows,
  (SELECT count(*) FROM "company_override" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_override" t) s) AS checksum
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
SELECT 'audit_log' AS tbl,
  (SELECT count(*) FROM "audit_log") AS rows,
  (SELECT count(*) FROM "audit_log" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "audit_log" t) s) AS checksum
UNION ALL
SELECT 'posting_failure' AS tbl,
  (SELECT count(*) FROM "posting_failure") AS rows,
  (SELECT count(*) FROM "posting_failure" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "posting_failure" t) s) AS checksum
UNION ALL
SELECT 'books_alarm_seen' AS tbl,
  (SELECT count(*) FROM "books_alarm_seen") AS rows,
  (SELECT count(*) FROM "books_alarm_seen" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "books_alarm_seen" t) s) AS checksum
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
SELECT 'pm_rental_units' AS tbl,
  (SELECT count(*) FROM "pm_rental_units") AS rows,
  (SELECT count(*) FROM "pm_rental_units" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_rental_units" t) s) AS checksum
UNION ALL
SELECT 'pm_rental_profiles' AS tbl,
  (SELECT count(*) FROM "pm_rental_profiles") AS rows,
  (SELECT count(*) FROM "pm_rental_profiles" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_rental_profiles" t) s) AS checksum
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
SELECT 'utility_company' AS tbl,
  (SELECT count(*) FROM "utility_company") AS rows,
  (SELECT count(*) FROM "utility_company" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "utility_company" t) s) AS checksum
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
SELECT 'facility' AS tbl,
  (SELECT count(*) FROM "facility") AS rows,
  (SELECT count(*) FROM "facility" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "facility" t) s) AS checksum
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
UNION ALL
SELECT 'sms_batch' AS tbl,
  (SELECT count(*) FROM "sms_batch") AS rows,
  (SELECT count(*) FROM "sms_batch" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "sms_batch" t) s) AS checksum
UNION ALL
SELECT 'sms_message' AS tbl,
  (SELECT count(*) FROM "sms_message") AS rows,
  (SELECT count(*) FROM "sms_message" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "sms_message" t) s) AS checksum
ORDER BY 1;
