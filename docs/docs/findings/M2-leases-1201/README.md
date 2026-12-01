# M2 lane `m2-leases` — 14 read routes, 1 December 2026

**Verdict: PASS, twice, stable.** Both comparator reports say `"verdict": "PASS"` and both runs exited 0
(`retake-verdict.log`: "report verdict PASS and exit code 0 - the two channels agree", runs 1 and 2).

## The four numbers

| | count | artifact |
|---|---|---|
| routes compared | 14 of 14 | `route-summary.txt` line 3; `comparator-report-run1.json` `coverage.unplanned = []`, `coverage.foreign = []` |
| identical | 2 | `route-summary.txt` (the two `/documents` routes; see the premise below) |
| declared to a reviewer | 12 | `route-summary.txt`; 24 classes, 1865 differences, 2 causes in `expected-differences-leases.json` |
| unreached | 0 | `comparator-report-run1.json` `coverage.unplanned = []` |

711 comparisons per run (`stability.txt`). Money: **0 money-tagged differences** (`route-summary.txt`
line 4). Money was compared exactly with no epsilon (`comparator-report-run1.json` `money.comparedExactly =
true`, `money.epsilonUsed = false`). Every Lease, RentSchedule, FinancialPayment, covering-invoice balance
and computed outstanding figure these routes return was equal on both sides. No HTTP status differed:
every request answered the same status on both sides, including 68 `403/403` manager refusals (34 on `/:leaseId`, 34 on `/schedules`) and 288
`404/404` tenant refusals (`route-summary.txt`).

## What the 1865 declared differences are (two causes, neither money)

1. **`legacyId` reaches the response body** (18 classes). The translated schema's `legacy_id` column
   appears on whole Lease, LeaseTenant, RentSchedule and FinancialPayment records. This is
   m2-core-manager's ADR-018 finding again, seen through four more routers.
2. **LeaseTenant `companyId` reaches the response body** (6 classes). ADR-054 added this column. It is
   present on PostgreSQL only, and its value was checked: all 318 occurrences in the undeclared run are the
   PostgreSQL id of the fixture's one Company (`comparator-report-undeclared.json`). So it is a shape
   difference, not a scope leak.

Each class is pinned by content (`membersSha`), with its reason written by hand in
`apps/api/scripts/m2/difference-reasons-leases.json`.

Every other difference in the first, undeclared run (8982 in `comparator-report-undeclared.json`) was an
id's spelling. These became **102 `resolve-id` rules derived by `derive-resolve-id-rules.mjs`, not written
by hand**. Each rule holds only where every PostgreSQL id's `legacy_id` IS the MongoDB id, for one model
(`apps/api/scripts/ab-comparator/rules-m2-leases.ts`). The groups that stayed differences are listed in
`derived-rules-not-ids.txt`. No sort or order rule was needed, because no order differed.

## The principals: all real rows

- the Company ADMIN;
- both MANAGERs with active StaffAssignments (one with 2 buildings, one with 1);
- all **three TENANT logins** (`hodan`, `yusuf`, `asha`). Each is a `User` with role TENANT that a
  non-deleted Tenant row names by `userId`, which is how `tenantProfileForUser` finds him. The fixture
  had a usable tenant login, so no stand-in principal was needed.

Every principal asks about **every** lease, its own and not. The refusals are compared answers too.

## Declared premise (a reduction, measured, not manufactured)

**No Document in the source is attached to a Lease.** All 3 are building documents (`documents-premise.txt`).
So the two `/documents` routes, and the `documents` array of the single-lease read, compare the **empty
answer** on both sides. They are "identical" only in that sense. No seed was written to manufacture lease
documents.

## For a reviewer to look at

- The 24 declared classes, 2 causes: `expected-differences-leases.json`.
- **Product observation, the same on both sides, not a migration difference.** The manager forms of
  `/leases/:leaseId/lease-tenants` and `/leases/:leaseId/documents` answer `200` for all 66 manager×lease
  requests, including the 34 leases outside the manager's buildings. `/leases/:leaseId` and `/schedules`
  refuse those same 34 with `403`. `listLeaseTenantsForLease` and `listLeaseDocuments` do not call
  `denyIfManagerBuildingDenied`. This was preserved, not changed. It may be a scope gap worth a ticket.

## How it was taken (`apps/api/scripts/m2/retake-leases.sh`, exit code is the verdict: 0 / 1 / 2)

- **Source:** 15 collections of `sukaan_b23_test`, copied to the lane's own mongod (27331, replica set
  `m2lse`, fresh dbpath), with counts read back (`source-copy.txt`).
- **PostgreSQL:** `m2_leases_pg`, dropped and created from empty, then baseline and raw DDL (`raw-ddl.json`).
- **Money gate:** 38 Floats across 15 models, each with a verdict and none transformed (`money-verdicts.json`).
- **Loader:** `scripts/m2/fixture-lane.ts` (the m2-associations loader, unchanged), with derived ids. Run
  **twice**: `cmp measure-run1.txt measure-run2.txt` gives exit 0 with 0 bytes of diff
  (`byte-identical-cmp.txt`). Row counts and the in-PostgreSQL sha256 over `to_jsonb(row)` are in
  `measure-run*.txt`. Nulled references are listed in `load2-report.json` (Building.addressId and
  propertyId 1 row each, Unit.propertyId 6, Company.currentPlanId and currentMembershipId 1 each).
  None of them reaches a body these routes return.
- **Harness:** each side stated its identity from its live connection before any request
  (`harness-identities.txt`). The clock was frozen on BOTH sides at 2026-12-01T12:00:00Z (`freeze-clock.cjs`).
  The route table has 16 GETs: these 14 and the two `/__harness` endpoints.
- **Comparator:** run twice. The two runs are identical by key and content sha, with the same URLs and
  statuses (`stability.txt`).
- **Reads wrote nothing:** PostgreSQL `cmp` gives exit 0, and 0 of 15 MongoDB collections moved
  (`reads-wrote-nothing.txt`).
