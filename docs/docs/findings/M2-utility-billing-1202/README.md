# M2 lane `m2-utility-billing` (ticket 47) re-run after ticket 53: 15 read routes, 2 December 2026

Ticket 53 ported the three dead field reads: `parentCompanyId` became `companyId` on UtilityCompany, UtilityCustomer and UtilityBill, `User.utilityCompanyIds` became `user_utility_company`, and `UtilityCompany.assignedBuildingIds` became `utility_company_building`. The port is one PostgreSQL-only translation at the client seam (`apps/api/src/lib/postgres-translated-fields.ts`, applied by `lib/prisma.ts` on its PostgreSQL arm). This is lane 47 re-run end to end from nothing with that port in place. The 1 December run is in `../M2-utility-billing-1201/` and has not been changed.

**The verdict is the retake script's exit code: 0.** (`retake-verdict.log`, last line: `RETAKE EXIT 0`.) Comparator run 1 and run 2 each exited 0, and each report's `verdict` field says PASS.

## The four numbers

| | 1 December | 2 December |
|---|---|---|
| Routes compared | 15 of 15 (52 requests) | 15 of 15 (52 requests) |
| Requests where the two sides' statuses disagree | 19, on 11 routes (200/500, 404/500, 403/500) | **0** |
| Requests answering 5xx on either side | 19 | **0** |
| Routes with zero declared differences | 2 | **9** |

The breakdown by route is in `route-summary.txt`. These 11 routes answered 500 on PostgreSQL on 1 December and now agree with MongoDB:
- the six utility-portal routes, 403/403 (see the premises below);
- `admin/utility-companies`, `:utilityCompanyId`, `:utilityCompanyId/users` and `assignable-users`, 200/200, with one 404/404;
- `admin/bulk-utility-bills/context`, 200/200.

## What is declared (5 classes, 123 differences, 2 causes)

The declarations are in `expected-differences-utility-billing.json`, and the hand-written reasons are in `difference-reasons-utility-billing.json`. The six route rules for the two 1 December 500 causes are **deleted**, because neither cause occurs any more.

1. **`legacyId` reaches the response body** (3 classes, 120 differences). This is unchanged from 1 December: the bulk-bill list, the single bulk bill and its payments. It is ticket 55's subject.
2. **NEW: enum order** (2 classes, 3 differences). `admin/utility-companies` and the bulk-bill context both order explicitly by `[type asc, name asc]`. `type` is the enum `UtilityType`. MongoDB sorts the stored strings (ELECTRICITY, WASTE, WATER). PostgreSQL sorts the enum by its declaration order (ELECTRICITY, WATER, WASTE). So Water and Waste Collection come back swapped. Two hand-written `sort-array` rules with `reportOrder: true` handle this. They compare every member element by element against the **same** provider, using its resolved id, and they report the order as one declared `(order)` difference per request. Every member, money included, is identical. This is not one of ticket 53's fields, and ticket 53 did not change it. It is a defect class of the schema translation and needs its own ticket.

All other differences in the undeclared run (`comparator-report-undeclared.json`) were id spellings. These became **13 more `resolve-id` rules**, derived by `derive-resolve-id-rules.mjs` (`derived-rules.txt`), so the lane has 40 in all. `/data/[]/parentCompanyId` and `/data/parentCompanyId` are among them: each PostgreSQL value resolves through `legacy_id` to the Company that the MongoDB side names. So the translated scope value is the right Company, not just a well-formed one.

## Money: the four former cause-1 routes now compare it

`admin/utility-companies` (list and search), `:utilityCompanyId` and `bulk-utility-bills/context` now answer on PostgreSQL. On those routes the comparator compares UtilityCompany `fixedAmount`, `ratePerUnit` and `buyingRate`, and the context's `providers[]` `sellingRate` and `margin`, exactly, with no epsilon (`money.comparedExactly=true`, `money.epsilonUsed=false`). No money pointer differs.

`money-verdicts-models-touched.txt` holds the output of `node scripts/m2/assert-money-verdicts.mjs` for every model the translation touches. It exited 0: 17 Floats across 7 models, every one with a verdict, and none transformed.

### The plant (`plant/`)

- **The plant.** One cent was added on PostgreSQL to `utility_company.fixed_amount` for legacy_id `6afd5936cb73743928a01e23` (Waste Collection, 5 to 5.01).
- **Asserted to have landed.** The value was read back, and the table sha256 moved from `8682c183...` to `5d4686be...` (`plant-landed.txt`).
- **The comparator caught it.** It exited 1 with verdict FAIL and **7 undeclared differences**, all on the planted provider. Five are tagged MONEY: `fixedAmount` on the list, the search, the by-id read and the context, plus the context's `sellingRate`. The other two are the context's `margin/margin` and `margin/marginPct` (`comparator-report-planted.json`).
- **Reverted.** The sha256 returned to exactly `8682c183...`, and the comparator exited 0 with verdict PASS (`plant-reverted.txt`, `comparator-report-reverted.json`).

**For a reviewer:** the `margin` sub-fields are compared exactly but not *tagged* as money. `UTILITY_BILLING_MONEY_POINTERS` names `/data/providers/[]/margin`, but the body nests `margin.margin` and `margin.marginPct`. A tagging gap, not a comparison gap.

## Declared premises (reductions that were measured, not manufactured)

These are carried from 1 December, not hidden.

- **The source holds 0 UTILITY_ADMIN users.** No user has a `utilityCompanyId`, and every `utilityCompanyIds` and `assignedBuildingIds` array is empty, so both join tables are empty. The utility principal is the fixture's ADMIN user carrying the UTILITY_ADMIN role (the ADMIN-with-role convention). So the six utility-portal routes compare the **refusal**: 403 `Service provider account not configured`, on both sides now.
  - **What is proved.** PostgreSQL reaches the same refusal, where it used to throw before the scope check.
  - **What is not proved.** Utility Provider scoping itself, that is, a principal selecting a provider and seeing only its rows. No data in the source exercises it, so it remains **unproven** until real data exists.
  - **Also unexercised.** The translator's join-table write paths (`resolveUtilityContext`'s GET-time backfill, and the admin assign and unassign) are pinned only by unit tests in `postgres-translated-fields.test.ts`.
- **The source holds 0 UtilityBill and 0 UtilityCustomer rows.** The `:billId` routes compare not-found or refusal answers, and no UtilityBill money exists to compare.

## How it was taken (`apps/api/scripts/m2/retake-utility-billing.sh`)

- **The script.** It is unchanged from ticket 47. Its resources: mongod 27351, replica set `m2utb`, a fresh dbpath `C:/dev/m2-utb-mongo`, PostgreSQL `m2_utility_pg`, and harness ports 4751/4752.
- **The 1 December dbpath.** It was still on disk and nothing was serving it. It was **renamed, not deleted**, to `C:/dev/m2-utb-mongo.lane47-1201-set-aside` so that the script could start from a dbpath that did not exist.
- **Source and PostgreSQL.** Counts were read back (`source-copy.txt`). The money gate ran (`money-verdicts.json`). The loader ran twice and `cmp` exited 0 (`byte-identical-cmp.txt`).
- **Harness boot.** Each harness side stated its identity (`harness-identities.txt`). This boot is the proof that the PostgreSQL client builds the translator against the real DMMF: its construction checks throw on a stale table. `serve/harness-postgres.log` holds 0 Prisma "Unknown field/argument" errors.
- **Stability and drift.** The two comparator runs agree by key and content sha (`stability.txt`). The reads wrote nothing: PostgreSQL `cmp` exited 0, and 0 of 15 MongoDB collections moved (`reads-wrote-nothing.txt`).
- **The sweep (`sweep/`).** `bash apps/api/scripts/m2/sweep-dead-field-reads.sh <ref>` and `--plant` (plant exit 0).
