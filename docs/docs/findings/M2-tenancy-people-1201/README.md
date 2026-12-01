# M2 lane `m2-tenancy-people` (ticket 46) — 1 December 2026, review fixes applied

**Verdict: PASS, twice, stable, on 19 of the ticket's 24 routes. 5 manager routes are UNREACHED,
because MongoDB itself answers them 500. They await the owner's ruling at issue #25.** Both comparator
reports say `"verdict": "PASS"` and both runs exited 0. The retake script's own exit code was 0
(`retake-verdict.log`: "report verdict PASS and exit code 0 - the two channels agree", runs 1 and 2).

## The four numbers

| | count | artifact |
|---|---|---|
| routes compared | 19 of 24 | `route-summary.txt`; `comparator-report-run1.json` `coverage.unplanned = []` |
| identical | 12, of which **6 only on an empty premise** (below) | `route-summary.txt` |
| declared to a reviewer | 7 | 10 classes, 469 differences, 2 causes, in `expected-differences-tenancy-people.json` |
| unreached | 5 | not mounted; `mongo-500-evidence/` |

There were 246 comparisons per run (`stability.txt`). There were **0 money-tagged differences**.
Money was compared exactly with no epsilon (`money.comparedExactly = true`, `epsilonUsed = false`).
No HTTP status differed on any compared route.

### The 12 identical routes

- **Identical on data (6):** admin `/persons`, `/persons/:personId`, `/users`, `/users/:userId`, and
  admin + manager `/unit-assignments`. These handlers `select` their fields, so no added column
  reaches the body.
- **Reached on an empty premise, so the `legacyId` class is predicted, not measured (6):** admin +
  manager `/facilities`, `/facilities/:facilityId` and `/tenants/:tenantId/documents`. The source holds
  0 Facility rows and no Document that names a Tenant (`documents-premise.txt`). So these routes only
  ever compared an empty list or a 404. Their handlers return whole rows with no `select`, so real data
  would carry the ADR-018 `legacyId` class exactly as UnitType and Tenant rows do.
  **Gap named, not closed:** there is no ticket-17 shim list in this tree to add Facility and Document
  to. `FROZEN_RESPONSE_OMIT` (`src/lib/prisma-client-options.ts`) omits secret fields; it is not a
  per-model legacyId list. Facility and Document must be on whatever list ticket 17's shim is built
  from.

### Status-literal sites, compared as-is (ticket 43)

Admin `/tenants`, admin `/tenants/:tenantId`, and admin + manager `/unit-assignments` read
`LeaseStatus.ACTIVE` (`TenantController.ts:70`, `:435`; `UnitAssignmentController.ts:270`, `:433`).
Occupancy is ACTIVE + RENEWED. The literal is today's behaviour, and Phase 1 ports it faithfully, as
m2-core-manager did for its units routes. **The fixture holds no RENEWED lease (all 33 are ACTIVE), so
this pass says nothing about the predicate.**

## The two declared causes

1. **`legacyId` reaches the response body** (9 classes). The translated schema's `legacy_id` appears on
   whole UnitType, Lease, Tenant and LeaseTenant rows: `/unit-types`, `/unit-types/:unitTypeId`
   (admin + manager), and admin `/tenants`, `/tenants/:tenantId`, `/tenants/:tenantId/leases`. This is
   the m2-leases and m2-core-manager ADR-018 finding.
2. **LeaseTenant `companyId` reaches the response body** (1 class). This is the column ADR-054 added,
   seen on admin `/tenants`' `leaseTenants`. Its value was checked: all 111 occurrences are the
   PostgreSQL id of the fixture's one Company. It is a shape difference, not a scope leak.

The other differences were id spellings. They became **64 `resolve-id` rules from two derivations**,
none written by hand:
- 25 came from `comparator-report-undeclared-1-15routes.json`.
- 39 came from `comparator-report-undeclared-2-19routes.json`, with the first 25 already applied.

The groups left over are in `derived-rules-not-ids.txt`.

## Unreached (5): MongoDB itself answers 500

Manager `GET /users`, `/users/:userId`, `/tenants`, `/tenants/:tenantId` and
`/tenants/:tenantId/leases`. Prisma 6.12's MongoDB connector fails any `OR` that combines `some` and
`none` on one relation ("The argument to $size must be an array"). `managerVisibleUsersWhere` and
`managerTenantVisibleWhere` / `denyIfManagerTenantDenied` are that shape. In
`mongo-500-evidence/probe-application-filters.txt` (exit 0), the application's own builders, called
with each real manager's scope, fail in every handler form, and every control answers.
`/users/:userId` fails for 10 of 14 Users per manager, not for all of them.

PostgreSQL answers these routes. To match the old system, PostgreSQL would have to fail; repairing
MongoDB would change the old system. Both are product decisions.

## Two translations in `src/`, both leaving MongoDB unchanged

- **`isSet` in `CompanyUsers.Controller.ts`.** It now goes through `nullOrUnsetArms("utilityCompanyId",
  "User")`. This followed the CLEAN measurement in `isset-user-utility-company-id.json`: 14 of 14
  absent documents landed as NULL. The call-site pin moved from 28 to 29.
- **The person id regex.** It now goes through `utils/record-id.ts`: MongoDB keeps the exact old regex,
  and PostgreSQL gets the `cuid()` shape. `record-id-plant/` holds the plant: `/.*/` made 2 cases fail,
  and the revert passed 5 of 5.

## Other evidence

- **Load order** (`load-order-control/`): the loader was run once in the old order (UnitFeeSettings
  before ManagementMandate) into scratch databases, which were then dropped. It nulled
  `UnitFeeSettings.mandateId` on **41** rows. The committed model set keeps ManagementMandate first.
- **No manager-scope check on tenant documents:** `listTenantDocuments` has none
  (`TenantDocumentController.ts:41-60`). All 64 manager requests answered 200 on both sides,
  cross-building ones included. Phase 1 preserves that. The coordinator is filing it separately as a
  security finding.
- **The comparator plant** (`plant/`) was taken on the 15-route lane before the first committed runs:
  - `unit_type.name` was planted in PostgreSQL;
  - the comparator exited 1, and its report said FAIL naming `/name` on all four unit-type routes;
  - after the revert, the checksum was back and the comparator exited 0.

## How it was taken (`apps/api/scripts/m2/retake-tenancy-people.sh`, all steps, from nothing)

- **Source:** 25 collections of `sukaan_b23_test`, copied to the lane's own mongod (27341, `m2ten`,
  fresh dbpath). Counts were read back (`source-copy.txt`).
- **PostgreSQL:** `m2_tenancy_pg`, created from empty, then the baseline and the raw DDL.
- **Money gate:** clean (`money-verdicts.json`).
- **Migration:** the loader ran twice. Row counts, legacy_id counts and sha256 over `to_jsonb(row)` were
  computed inside PostgreSQL (`measure-run*.txt`). `cmp` exited 0 (`byte-identical-cmp.txt`). Every row
  of all 25 tables carries a `legacy_id`.
- **Harness:** each side stated its identity first. The clock was frozen on both sides. The route
  table has 21 GETs: these 19 and the two `/__harness` endpoints.
- **Reads wrote nothing:** the PostgreSQL `cmp` gave exit 0, and 0 of 25 MongoDB collections moved
  (`reads-wrote-nothing.txt`).
