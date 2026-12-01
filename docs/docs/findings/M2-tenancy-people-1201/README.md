# M2 lane `m2-tenancy-people` (ticket 46) — 1 December 2026

**Verdict: PASS, twice, stable, on 15 of the ticket's 24 routes. 9 routes are UNREACHED and are not
claimed.** Both comparator reports say `"verdict": "PASS"` and both runs exited 0. The retake script's
own exit code was 0 (`retake-verdict.log`: "report verdict PASS and exit code 0 - the two channels
agree", runs 1 and 2).

## The four numbers

| | count | artifact |
|---|---|---|
| routes compared | 15 of 24 | `route-summary.txt`; `comparator-report-run1.json` `coverage.unplanned = []` |
| identical | 10 | `route-summary.txt` |
| declared to a reviewer | 5 | 5 classes, 75 differences, 1 cause, in `expected-differences-tenancy-people.json` |
| unreached | 9 | not mounted; see below |

There were 189 comparisons per run (`stability.txt`). There were **0 money-tagged differences**.
Money was compared exactly with no epsilon (`money.comparedExactly = true`, `epsilonUsed = false`).
No HTTP status differed on any compared route.

## The one declared cause

**`legacyId` reaches the response body** (5 classes, 75 members). The routes that return whole
UnitType rows (`/unit-types`, `/unit-types/:unitTypeId`, admin and manager) and whole Lease rows
(`/admin/tenants/:tenantId/leases`) carry the translated schema's `legacy_id`. This is the m2-leases
and m2-core-manager ADR-018 finding, seen on two more routers. The users and persons reads `select`
their fields and do not carry it.

The other differences in the undeclared run (404 in `comparator-report-undeclared.json`) were id
spellings. They became **25 `resolve-id` rules derived by `derive-resolve-id-rules.mjs`**, not written
by hand. The groups left over are in `derived-rules-not-ids.txt`, and all of them are `legacyId`.

## Unreached (9), each with its reason

1. **Status literal where Occupancy is meant (6):** `GET /tenants` and `GET /tenants/:tenantId`, admin
   and manager, plus `GET /unit-assignments`, admin and manager. `TenantController.ts:70`
   (listTenants `leaseStatus` filter), `:435` (getTenant contract rent) and
   `UnitAssignmentController.ts:270`, `:433` (derived occupancy) read `LeaseStatus.ACTIVE`. Occupancy
   is ACTIVE + RENEWED (CONTEXT.md). Reading the predicate would change the answer for a RENEWED lease.
   That is ticket 41/43's reviewed product change, and it is not made here. The fixture's 33 leases are
   all ACTIVE, so a comparison would have passed without showing this difference.
2. **The old system itself answers 500 (3):** manager `GET /users`, `GET /users/:userId` and
   `GET /tenants/:tenantId/leases`. Prisma 6.12's MongoDB connector fails any `OR` that combines `some`
   and `none` on one relation. `managerVisibleUsersWhere` and `managerTenantVisibleWhere` are exactly
   that shape (`mongo-or-some-none-probe.txt`). PostgreSQL answers these routes. To match, PostgreSQL
   would have to fail, and repairing MongoDB would change the old system. Both are product decisions,
   so neither is made here.

## Two translations in `src/`, both leaving MongoDB unchanged

- **`isSet` in `CompanyUsers.Controller.ts`** (`NOT_UTILITY_COMPANY_USER`). On PostgreSQL the whole
  `/admin/users` read answered 500 with "Unknown argument isSet". It now goes through
  `utils/mongo-filters.ts`'s `nullOrUnsetArms("utilityCompanyId", "User")`, after the measurement that
  gates that table: `isset-user-utility-company-id.json` is CLEAN, with 14 of 14 absent documents
  landing as NULL in a nullable column with no default. The call-site pin in `mongo-filters.test.ts` is
  updated (28 → 29).
- **A hand-written ObjectId regex in `person-directory.controller.ts`.** On PostgreSQL every real
  Person answered `400 personId must be an id`. The new `utils/record-id.ts` gives MongoDB exactly the
  old regex and gives PostgreSQL the `cuid()` shape. `record-id.test.ts` was proved both ways: a planted
  `/.*/` made its 2 PostgreSQL cases fail. Nine other files hold the same regex. They are outside this
  lane and were not touched.

## Declared premises (measured, not manufactured)

- **No Document names a Tenant.** The source's 3 documents are building documents
  (`documents-premise.txt`). So all 96 `/tenants/:tenantId/documents` requests compare the empty list.
- **The source holds 0 Facility rows.** The facility lists compare an empty answer. `/:facilityId` is
  asked for each side's own Company id (a real row that is not a Facility), and both sides answer 404.

## The plant (taken before the committed runs)

`plant/`: `unit_type.name` was changed in PostgreSQL. The plant was asserted landed both by value and
by the table's in-PostgreSQL checksum. The comparator then **exited 1**, its report said FAIL, and it
named `/name` on all four unit-type routes (9 differences). The plant was reverted, the checksum came
back to the clean value, and the comparator exited 0.

## How it was taken (`apps/api/scripts/m2/retake-tenancy-people.sh`, all steps, from nothing)

- **Source:** 25 collections of `sukaan_b23_test`, copied to the lane's own mongod (27341, replica set
  `m2ten`, fresh dbpath). Counts were read back (`source-copy.txt`).
- **PostgreSQL:** `m2_tenancy_pg`, dropped and created from empty, then the baseline and the raw DDL.
- **Money gate:** every Float carried has a verdict and none is transformed (`money-verdicts.json`).
- **Migration:** `scripts/m2/fixture-lane.ts` (unchanged), run **twice**. Row counts, legacy_id counts
  and sha256 over `to_jsonb(row)` are computed inside PostgreSQL (`measure-run*.txt`). `cmp` reports
  exit 0 with 0 bytes of diff (`byte-identical-cmp.txt`). Every row of all 25 tables carries a
  `legacy_id`. The loader nulled only references whose targets are outside the fixture
  (`load2-report.json`).
- **Harness:** each side stated its identity before any request. The clock was frozen on both sides.
  The route table has 17 GETs: these 15 and the two `/__harness` endpoints.
- **Reads wrote nothing:** the PostgreSQL `cmp` gave exit 0, and 0 of 25 MongoDB collections moved
  (`reads-wrote-nothing.txt`).
