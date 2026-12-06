-- RENDERED by scripts/m2/render-measure-sql.mjs; do not edit. One row per table.
SELECT 'subscription_plan' AS tbl,
  (SELECT count(*) FROM "subscription_plan") AS rows,
  (SELECT count(*) FROM "subscription_plan" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_plan" t) s) AS checksum
UNION ALL
SELECT 'subscription_feature_definition' AS tbl,
  (SELECT count(*) FROM "subscription_feature_definition") AS rows,
  (SELECT count(*) FROM "subscription_feature_definition" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "subscription_feature_definition" t) s) AS checksum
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
SELECT 'company_membership' AS tbl,
  (SELECT count(*) FROM "company_membership") AS rows,
  (SELECT count(*) FROM "company_membership" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "company_membership" t) s) AS checksum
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
SELECT 'facility' AS tbl,
  (SELECT count(*) FROM "facility") AS rows,
  (SELECT count(*) FROM "facility" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "facility" t) s) AS checksum
UNION ALL
SELECT 'unit' AS tbl,
  (SELECT count(*) FROM "unit") AS rows,
  (SELECT count(*) FROM "unit" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit" t) s) AS checksum
UNION ALL
SELECT 'unit_of_measure' AS tbl,
  (SELECT count(*) FROM "unit_of_measure") AS rows,
  (SELECT count(*) FROM "unit_of_measure" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit_of_measure" t) s) AS checksum
UNION ALL
SELECT 'core_unit_events' AS tbl,
  (SELECT count(*) FROM "core_unit_events") AS rows,
  (SELECT count(*) FROM "core_unit_events" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "core_unit_events" t) s) AS checksum
UNION ALL
SELECT 'ownership' AS tbl,
  (SELECT count(*) FROM "ownership") AS rows,
  (SELECT count(*) FROM "ownership" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "ownership" t) s) AS checksum
UNION ALL
SELECT 'pm_management_mandates' AS tbl,
  (SELECT count(*) FROM "pm_management_mandates") AS rows,
  (SELECT count(*) FROM "pm_management_mandates" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_management_mandates" t) s) AS checksum
UNION ALL
SELECT 'unit_fee_settings' AS tbl,
  (SELECT count(*) FROM "unit_fee_settings") AS rows,
  (SELECT count(*) FROM "unit_fee_settings" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "unit_fee_settings" t) s) AS checksum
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
SELECT 'staff_assignment' AS tbl,
  (SELECT count(*) FROM "staff_assignment") AS rows,
  (SELECT count(*) FROM "staff_assignment" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "staff_assignment" t) s) AS checksum
UNION ALL
SELECT 'document' AS tbl,
  (SELECT count(*) FROM "document") AS rows,
  (SELECT count(*) FROM "document" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "document" t) s) AS checksum
UNION ALL
SELECT 'maintenance_request' AS tbl,
  (SELECT count(*) FROM "maintenance_request") AS rows,
  (SELECT count(*) FROM "maintenance_request" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "maintenance_request" t) s) AS checksum
UNION ALL
SELECT 'pm_rental_profiles' AS tbl,
  (SELECT count(*) FROM "pm_rental_profiles") AS rows,
  (SELECT count(*) FROM "pm_rental_profiles" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_rental_profiles" t) s) AS checksum
UNION ALL
SELECT 'pm_rental_units' AS tbl,
  (SELECT count(*) FROM "pm_rental_units") AS rows,
  (SELECT count(*) FROM "pm_rental_units" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_rental_units" t) s) AS checksum
UNION ALL
SELECT 'pm_reservations' AS tbl,
  (SELECT count(*) FROM "pm_reservations") AS rows,
  (SELECT count(*) FROM "pm_reservations" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_reservations" t) s) AS checksum
UNION ALL
SELECT 'pm_reservation_links' AS tbl,
  (SELECT count(*) FROM "pm_reservation_links") AS rows,
  (SELECT count(*) FROM "pm_reservation_links" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_reservation_links" t) s) AS checksum
UNION ALL
SELECT 'pm_unit_letting_guards' AS tbl,
  (SELECT count(*) FROM "pm_unit_letting_guards") AS rows,
  (SELECT count(*) FROM "pm_unit_letting_guards" WHERE legacy_id IS NOT NULL) AS legacy_id_not_null,
  (SELECT encode(sha256(convert_to(coalesce(string_agg(sig, E'\n' ORDER BY sig), ''), 'UTF8')), 'hex')
     FROM (SELECT to_jsonb(t.*)::text AS sig FROM "pm_unit_letting_guards" t) s) AS checksum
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
ORDER BY 1;
