# M2 lane `m2-utility-billing` (ticket 47): 15 read routes, 1 December 2026

**Verdict: PASS, twice, stable, but only because differences are declared. 11 of the 15 routes answer 500 on PostgreSQL.**
Both comparator reports say `"verdict": "PASS"` and both runs exited 0. `retake-verdict.log` records "report verdict PASS and exit code 0 - the two channels agree" for runs 1 and 2, and the whole retake exited 0.

A declared difference is not a pass. On **11 of the 15 routes the PostgreSQL side answers HTTP 500** (4 from cause 1 + 7 from cause 2, matching `route-summary.txt` and `perRequest[].status` in both reports — an earlier draft of this README said 9, which was copied from nothing), because the application code still names two fields the translated schema no longer has. Those 11 routes are compared and declared. They are **not working on PostgreSQL**, they count as **UNREACHED** for coverage, and a reviewer must read them that way.

## The four numbers

| | count | artifact |
|---|---|---|
| routes compared | 15 of 15 | `route-summary.txt`; `comparator-report-run1.json` `coverage.unplanned = []`, `coverage.foreign = []` |
| identical | 2 | `/tenant/utility-bills` and `/tenant/utility-bills/:billId` (both are empty or 404 answers; see the premises) |
| declared to a reviewer | 13 | 35 classes, 180 differences, 3 causes in `expected-differences-utility-billing.json` |
| of which PostgreSQL answers 500 | 11 | `route-summary.txt`: statuses `200/500`, `404/500`, `403/500` — count the rows |
| unreached | 0 | `coverage.unplanned = []` |

There are 52 comparisons per run (`stability.txt`). Money: **0 money-tagged differences**, with `money.comparedExactly = true` and `money.epsilonUsed = false`. Every BulkUtilityBill and BulkUtilityBillPayment amount these routes return was equal on both sides: totalAmount, paidAmount, balance, buyingRate, suggestedTotal, payment amount, billBalanceAfter, and the owed/overdue/paidThisMonth summary. This covers 18 bills, 12 payments and 8 list variants.

**That money claim reaches only the two bulk-bill routes.** On the four cause-1 routes the declaration sits at `/data`, so everything in the MongoDB body is excused without ever being tagged MONEY — UtilityCompany `fixedAmount`, `ratePerUnit` and `buyingRate`, and the context `providers[]` rate and margin, **were not compared at all**. They are proven only by the re-run after the port item closes the two causes.

## The three causes

1. **`parentCompanyId` is not ported** (4 routes, 11 requests, MongoDB 200 or 404, PostgreSQL 500). ADR-054 renamed the scope column of UtilityCompany, UtilityCustomer and UtilityBill to `companyId`. Four reads still query `parentCompanyId`, and the PostgreSQL client throws `Unknown argument parentCompanyId`: `listUtilityCompanies`, `getUtilityCompanyById`, the scope lookup in `listUtilityCompanyUsers`, and `getBulkUtilityBillContext`.
2. **`User.utilityCompanyIds` is not ported** (7 routes, 8 requests, MongoDB 403 or 200, PostgreSQL 500). ADR-055 / ticket 18 turned the array into the join table `user_utility_company`. Every utility-portal handler starts with `resolveUtilityContext`, which selects `utilityCompanyIds` before any scope check. So all six utility routes fail on PostgreSQL **for any principal**. `listAssignableUtilityAdmins` fails the same way. This is m2-core-manager's finding, seen on seven more routes.
3. **`legacyId` reaches the response body** (2 routes, 120 members). BulkUtilityBill and its payments are returned whole. This is the ADR-018 finding of m2-core-manager and m2-leases.

The data underneath is right. The loader carried `parentCompanyId` into `company_id` by declaration (`utility-billing-opaque-ids.json` `renamed`). Every table's rows are counted and checksummed inside PostgreSQL. What is missing is the port of the code.

Every other difference in the first, undeclared run (1260 in `comparator-report-undeclared.json`) was an id's spelling. `derive-resolve-id-rules.mjs` derived these into **27 `resolve-id` rules**; none was written by hand. `derived-rules-not-ids.txt` lists the groups that stayed differences.

## Declared premises (reductions that were measured, not manufactured)

- **No UTILITY_ADMIN user exists in the source**, and no user has a `utilityCompanyId`. The utility principal is the fixture's ADMIN user carrying UTILITY_ADMIN, which is m2-core-manager's and m2-settings' rule. On MongoDB the six utility routes therefore compare the **refusal** (403). On PostgreSQL they never reach it (cause 2).
- **The source holds 0 UtilityBill and 0 UtilityCustomer rows.** The `:billId` routes are asked with `000000000000000000000000`, an id that no row has, and compare not-found or refusal answers. The tenant bill list is empty on both sides. **No UtilityBill money was compared**, because none exists, and no bill was seeded.
- The join tables `user_utility_company` and `utility_company_building` are empty on both sides. This follows from the source (0 users with assignments, 0 non-empty `assignedBuildingIds`); it is not an omission.

## For a reviewer to look at

- The 35 declared classes from 3 causes: `expected-differences-utility-billing.json`. Classes 1 and 2 are 500s.
- **Utility Provider scope was not exercised by data.** No principal reaches `resolveUtilityContext`'s provider selection (`x-utility-company-id` is honoured only if it is in the user's assigned ids). Nothing here proves that the portal does not leak across providers on PostgreSQL. The old scoping was preserved; no code was changed.
- **`resolveUtilityContext` writes on a GET.** It backfills `utilityCompanyIds` for legacy single-assign users. No principal of this fixture reaches it, so `reads-wrote-nothing.txt` holding (0 of 15 collections moved, PostgreSQL `cmp` exit 0) says nothing about that write.

## The plant (`plant/`)

One cent was added on PostgreSQL to `bulk_utility_bill_payment.amount` for legacy_id `6afd5968cb73743928a026e1` (882.6 to 882.61). The plant was asserted to have landed: the value was read back and the table sha256 moved (`plant-landed.txt`). The comparator then **exited 1 with verdict FAIL**, naming exactly one unexpected difference, `/data/payments/0/amount`, tagged MONEY (`comparator-report-planted.json`). The plant was reverted, the table sha256 returned to the exact pre-plant value, and the comparator exited 0 again (`comparator-report-reverted.json`).

## How it was taken (`apps/api/scripts/m2/retake-utility-billing.sh`; the exit code is the verdict: 0 / 1 / 2)

- **Source:** 15 collections of `sukaan_b23_test`, copied to the lane's own mongod (27351, replica set `m2utb`, fresh dbpath), with counts read back (`source-copy.txt`).
- **PostgreSQL:** `m2_utility_pg`, dropped and created from empty, then the baseline and the raw DDL (`raw-ddl.json`).
- **Money gate:** 33 Floats across 15 models. Every one has a verdict and none is transformed (`money-verdicts.json`).
- **Loader:** `scripts/m2/fixture-lane.ts` with derived ids and one opt-in addition (`renamed`). It ran **twice**, and `cmp measure-run1.txt measure-run2.txt` exited 0 (`byte-identical-cmp.txt`). Each table's row count, legacy_id count and sha256 over `to_jsonb(row)` were computed inside PostgreSQL. Nulled references (`load2-report.json`): Building.addressId and Building.propertyId on 1 row each, Unit.propertyId on 6, Company.currentPlanId and Company.currentMembershipId on 1 each. None of them reaches a body these routes return.
- **Harness:** each side stated its identity from its live connection (`harness-identities.txt`). The clock was frozen on both sides at 2026-12-01T12:00:00Z. The route table has 17 GETs: these 15 and the two `/__harness` endpoints. This boot is the proof of the lane mounts.
- **Reads wrote nothing:** PostgreSQL `cmp` exited 0, and 0 of 15 MongoDB collections moved (`reads-wrote-nothing.txt`).
