-- #210: Units whose open Management Mandate does not follow the Unit's Owner. READ-ONLY (a READ ONLY transaction).
\set ON_ERROR_STOP on
\pset footer off
BEGIN TRANSACTION READ ONLY;

\echo What this ran against
SELECT current_database() AS database,
       (SELECT count(*) FROM pm_management_mandates) AS mandates_scanned,
       (SELECT count(*) FROM pm_management_mandates WHERE is_active AND NOT is_deleted) AS open_mandates,
       CASE WHEN (SELECT count(*) FROM pm_management_mandates) = 0
            THEN 'NOTHING CHECKED: no Mandates here. An empty list below is NOT an all-clear.'
            ELSE 'Checked. An empty list below is an all-clear.' END AS reading;

\echo Units whose open Mandate does not follow their Owner
SELECT CASE WHEN a.n > 1 THEN 'JOINT OWNERS (issue 228: leave)' WHEN a.n = 0 THEN 'NO OWNER NOW' ELSE 'TO CORRECT' END AS list,
       c.name AS company, b.name AS building, u.unit_number AS unit,
       a.n AS active_owners,
       coalesce(mu.email, CASE WHEN m.ownership_id IS NULL THEN '(the company)' ELSE '(unknown)' END) AS mandate_is_with,
       a.owners AS unit_is_owned_by,
       o.end_date::date AS mandate_owner_ended_on,
       m.id AS mandate_id, u.id AS unit_id
FROM pm_management_mandates m
JOIN unit u ON u.id = m.unit_id
JOIN company c ON c.id = m.company_id
LEFT JOIN building b ON b.id = u.building_id
LEFT JOIN ownership o ON o.id = m.ownership_id
LEFT JOIN "user" mu ON mu.id = o.owner_id
CROSS JOIN LATERAL (
  SELECT count(*) AS n, string_agg(au.email, ', ' ORDER BY au.email) AS owners,
         coalesce(bool_or(ao.id = m.ownership_id), false) AS followed
  FROM ownership ao JOIN "user" au ON au.id = ao.owner_id
  WHERE ao.unit_id = m.unit_id AND ao.is_active AND NOT ao.is_deleted
) a
WHERE m.is_active AND NOT m.is_deleted
  AND NOT a.followed
  AND (m.ownership_id IS NOT NULL OR a.n > 0)
ORDER BY 1 DESC, 2, 3, 4;

ROLLBACK;
