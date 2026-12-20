-- Control for check-handover-mandates.sql: one healthy Unit, one damaged, one with joint owners. SCRATCH DATABASE ONLY.
SET session_replication_role = replica; -- only the columns the check reads are meaningful; no parents beyond them
INSERT INTO company (id, name, phone, email, country, city, currency, timezone, updated_at) VALUES ('c1', 'Hamar Homes', '0', 'office@hamarhomes.test', 'SO', 'Mogadishu', 'USD', 'Africa/Mogadishu', now());
INSERT INTO building (id, name, company_id, updated_at) VALUES ('b1', 'Hodan Towers', 'c1', now());
INSERT INTO "user" (id, email, name, password, role, company_id, updated_at)
  SELECT k, k || '.owner@hamarhomes.test', k, 'x', 'PROPERTY_OWNER', 'c1', now() FROM unnest(ARRAY['nimco','khadija','fadumo']) k;
INSERT INTO unit (id, unit_number, floor_number, building_id, company_id, updated_at)
  VALUES ('u-healthy', '301', 3, 'b1', 'c1', now()), ('u-damaged', '302', 3, 'b1', 'c1', now()), ('u-joint', '303', 3, 'b1', 'c1', now());
INSERT INTO ownership (id, company_id, unit_id, owner_id, start_date, end_date, is_active, is_deleted, updated_at) VALUES
  ('o1', 'c1', 'u-healthy', 'nimco',   '2024-01-01', NULL, true, false, now()),
  ('o2', 'c1', 'u-damaged', 'nimco',   '2024-01-01', '2026-11-30', false, false, now()),
  ('o3', 'c1', 'u-damaged', 'khadija', '2026-11-30', NULL, true, false, now()),
  ('o4', 'c1', 'u-joint',   'nimco',   '2024-01-01', '2026-11-30', false, false, now()),
  ('o5', 'c1', 'u-joint',   'khadija', '2026-11-30', NULL, true, false, now()),
  ('o6', 'c1', 'u-joint',   'fadumo',  '2026-11-30', NULL, true, false, now());
INSERT INTO pm_management_mandates (id, company_id, unit_id, ownership_id, start_date, is_active, is_deleted, origin, fees_are_assumed, updated_at) VALUES
  ('m1', 'c1', 'u-healthy', 'o1', '2024-01-01', true, false, 'RECORDED', false, now()),
  ('m2', 'c1', 'u-damaged', 'o2', '2024-01-01', true, false, 'RECORDED', false, now()),
  ('m3', 'c1', 'u-joint',   'o4', '2024-01-01', true, false, 'RECORDED', false, now());
