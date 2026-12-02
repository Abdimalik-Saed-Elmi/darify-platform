# M2 lane `m2-global-platform` (ticket 49): 25 read routes, 2 December 2026

**Verdict: PASS, twice, stable.** All 25 routes were compared, and no request answered 5xx on either side.

- **24 routes status-agree on every request.**
  - 10 are identical ON DATA.
  - 6 are identical on an EMPTY premise and 7 on a PARTLY EMPTY premise. A partly empty route reads at least one table that holds no rows, so that arm is predicted, not measured.
  - 1 is on data and carries one declared ticket-58 order class.
- **1 route is UNREACHED:** `global/entitlements/companies/:companyId` answers 200 on MongoDB and 400 on PostgreSQL for the real company. This is ticket 54's ObjectId regex. It is declared so the run can judge the other 24, and it is **not** coverage.

Both comparator reports say `"verdict": "PASS"`, and both runs exited 0. `retake-verdict.log` records "report verdict PASS and exit code 0 - the two channels agree" for runs 1 and 2.

## The four numbers

Every count below is computed in `route-summary.txt` by `summarise-global-platform.mjs` from `comparator-report-run1.json`. Each premise label there names the empty table, with counts from `source-copy.txt`.

| | count | routes |
|---|---|---|
| compared | 25 of 25 | `coverage.unplanned = []`, `coverage.foreign = []`; 71 comparisons per run |
| identical, ON DATA | 10 | global/plans, plans/for-sale, plans/features, plans/:id, reports/platform-summary, reports/companies-financials, user/get, user/get-by-id/:id, global/alarms, manager/dashboard |
| identical, EMPTY premise (differences predicted, not measured) | 6 | payments, payments/export, payments/:id (0 PlatformPayment); promo-codes, promo-codes/:id/usages (0 PromoCode, 0 PromoCodeUsage); admin/alarms (0 PostingFailure, 0 company PROCESS_FAULT, 0 AlarmSeen) |
| identical, PARTLY EMPTY premise (the empty arm predicted, not measured) | 7 | dashboard/overview (0 PlatformPayment: saasBilling); dashboard/platform and selling/:companyId/billing (0 CompanyOverride: the override arm of paysNow and effectiveMonthly never exercised); selling/:companyId/overrides (0 CompanyOverride); admin/dashboard (0 Facility, 0 SmsBatch); admin/module-access (0 UserModuleAccess); tenant/dashboard (0 UtilityBill) |
| declared to a reviewer | 1 on data, plus the unreached route | property-owner/dashboard: 1 `(order)` class, ticket 58, 200/200 on every request. Entitlements: 4 classes, ticket 54 |
| UNREACHED | 1 | `global/entitlements/companies/:companyId`: 200 vs 400 on the real company (ticket 54) |

**What the coverage tool counts** (`coverage-across-refs.txt`). It counts a route when all of its requests status-agree with no 5xx in a PASS report. On that rule it counts 24 of these 25, and entitlements is the one it does not count.
- It counts property-owner/dashboard already, because that route is 200/200 everywhere. The gate does not wait for a reviewer.
- It also counts the 13 empty and partly empty routes.

Those two facts are statements about the gate's mechanics, not claims that the declared class or the empty premises have been accepted.

**Corrections (PR #35 review):**
- Five routes were first labelled ON DATA although they read an empty table: dashboard/overview, dashboard/platform, selling/:companyId/billing, admin/dashboard and tenant/dashboard. dashboard/overview was found by the same check the review asked for; the review named the other four.
- This README first said the tool counts property-owner/dashboard "only if a reviewer accepts the class". That was wrong about the gate.

## Opening proof: the comparator bites (`plant/`)

**What was planted.** On PostgreSQL, one SubscriptionPlanVersion had its `monthly_price` raised by one cent, from 399 to 399.01. The row is legacy `6afd58db6fda605c2360ae58`: the Enterprise plan's version 1, which is the plan the fixture's one Company is on. This is platform money: global/plans and global/selling read it.

1. **The plant landed.** The UPDATE returned the row, and the value read back as 399.01. Exactly one table checksum moved, `subscription_plan_version` (`plant/plant-landed.txt`).
2. **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named the cent at **13 pointers on 4 routes, every one tagged MONEY** (`plant/comparator-report-planted.json`, `plant/planted-retake.log`):
   - global/plans: `/data/plans/2/versions/0/monthlyPrice`
   - global/plans/:id: `/data/versions/0/monthlyPrice`
   - global/dashboard/platform: `recurringThisMonth`, `recurringLastMonth`, and three `paysNow` pointers
   - global/selling: `effectiveMonthly` and `pinned/monthlyPrice` on billing and on both overrides requests

   `listPrice.monthlyPrice` did not move, and correctly so: it reads the plan row, not the version, which is the "a price is a version" rule doing its job.
3. **The plant was reverted.** The value was set back to the literal 399, not 399.01 minus 0.01. The full in-PostgreSQL measurement then equalled `measure-run2.txt` byte for byte (`cmp` exit 0, `plant/plant-reverted.txt`).
4. **PASS after the revert:** exit 0 (`plant/after-revert.log`, `plant/comparator-report-after-revert.json`).

The plant ran on the build before the from-nothing record build (same code, same declarations). The record runs below come from a full from-nothing retake.

## The CI fix and the rerun (after the PR #35 review)

CI failed on this branch, in runs 46805811685, 46804776987 and 46808264995. The cause was one architecture test, `src/architecture/entitlement-change-append-only.test.ts`. The lane file named EntitlementChange's raw collection in `mongoCollections`, and ADR-043's gate refuses that name outside the area register.

- **The fix follows m2-associations' precedent:** EntitlementChange was dropped from the comparator lane's `fixtureModels` and from `mongoCollections`. It is still LOADED (the loader takes collections from the DMMF) and is still in the in-PostgreSQL checksum proof.
- **Why no comparison could move:** its one reader on this lane's routes is `describeCompanyEntitlements`. On global/entitlements that route is declared whole at `/data` and UNREACHED. On admin/module-access the handler strips `changes` before answering.
- **Measured anyway: the comparator was rerun twice** on the same build: lane mongod restarted on its own dbpath, the same `m2_global_pg`, then serve, compare, compare2, drift, moneytables and stop. The whole run exited 0 (`retake-verdict.log`): PASS twice, stable, drift clean, money tables PASS.
- **Against the previous run 1** (`superseded-before-ci-fix/old-vs-new-compare.txt`, plus a field-by-field check): the only difference is `startingPoint`, which no longer carries `EntitlementChange: 5`. All 71 requests, their statuses and difference counts are identical, and the 5 declared differences are identical by key and content sha.
- **Where the files are:** the earlier reports and logs are kept under `superseded-before-ci-fix/`, never overwritten.
- **Locally:** `src/architecture`, `mongo-filters.test.ts` and `src/services/alarms` pass 234 of 234.

## Data and money

- **The tables.** 45 models, loaded idempotently. Load 1 and load 2 agree on every row count and every in-PostgreSQL sha256 over `to_jsonb(row)` (`byte-identical-cmp.txt`). Every row carries `legacy_id`.
- **The money gate.** `node scripts/m2/assert-money-verdicts.mjs <45 models>` (from apps/api) exits **0**. It found 72 Float fields, each with a verdict and none transformed (`money-verdicts.json`). These include SubscriptionPlan and SubscriptionPlanVersion prices, PlatformPayment.amount and discountAmount, PromoCode.discountValue (SPLIT), PromoCodeUsage.discountApplied, CompanyOverride.amount and PlatformWaafiPayTransaction.amount.
- **Money in the bodies** was compared exactly: `money.comparedExactly = true`, `money.epsilonUsed = false`. Every money leaf the routes return is tagged at its narrowest pointer in `rules-m2-global-platform.ts` (64 pointers, measured from the MongoDB side's bodies). The plant shows the tags fire. No money is excused by any class.
- **Money the responses omit.** The `moneytables` step (`money-tables.json`) compared 3827 numeric values across all 45 models exactly, row by row by legacy_id, with 0 unpaired rows.
  - **One value differs:** the m2-associations `Account.balance` one-ulp BSON case, 20757.399999999998 against 20757.4. The application's own MongoDB client reads it as 20757.4. It is declared and re-verified in `money-tables-declared-global-platform.json`.
  - **How the run went:** the from-nothing retake exited 1 at this step because the value was not yet declared in this lane (`superseded-before-ci-fix/retake-verdict.log`). The step was then rerun alone against the same build and exited 0 (`superseded-before-ci-fix/moneytables-rerun.log`). The current `retake-verdict.log` (the run after the CI fix, below) ran moneytables with the declaration in place: PASS, and the whole run exited 0. The failing report itself was overwritten by that rerun, and only its log line survives in `retake-verdict.log`. So after the PR #35 review it was **recomputed**, not recovered: `money-tables-undeclared.json` and `.log` come from the same build (the lane mongod restarted on its own dbpath, the same `m2_global_pg`) with the declaration emptied. They answer FAIL, exit 1, with the same single value, Account.balance. The same command with the declaration answers PASS, exit 0.
- **What was NOT compared, because the source holds no rows:** PlatformPayment (0), PromoCode (0), PromoCodeUsage (0), CompanyOverride (0) and PlatformWaafiPayTransaction (0).
  - So **no platform payment amount, promo discount, usage discount or override amount has been compared on data**. Those routes compare empty answers: empty premise, differences predicted, not measured.
  - The money pointers for them are in place, so a future fixture with rows is tagged.
- **Platform billing never posts to a company's books.** These are reads. The drift step shows the comparator's reads wrote nothing to either database: PostgreSQL `cmp` exit 0, and 0 of 45 MongoDB collections moved (`reads-wrote-nothing.txt`).

## Decisions taken in this lane (each needs a reviewer's eye)

1. **global/alarms answered 500 on PostgreSQL. The raw `isSet` was translated, with a measurement.**
   - **Cause:** `alarm-feed.service.ts` held three raw `OR: [{ companyId: null }, { companyId: { isSet: false } }]` arms on AuditLog. On PostgreSQL that is `Unknown argument isSet`, so the route answered 500.
   - **Measurement first:** `AuditLog.companyId` was added to `measure-isset-fields.mjs` and measured CLEAN: 41 of 41 absent documents became NULL, 19 set values became set, and the column is nullable with no default (`isset-auditlog-company-id.json`).
   - **Fix:** the pair was added to `ABSENT_BECAME_ON_POSTGRES`, and the three sites now use `nullOrUnsetArms("companyId", "AuditLog")`. MongoDB's filter is byte-for-byte what it was.
   - **Tests:** the call-site pin in `mongo-filters.test.ts` was updated from 29 to 32 calls. `mongo-filters.test.ts` and `alarm-feed.service.test.ts` pass 40 of 40 (`vitest-isset.json`).
   - **The measured entry is pinned (PR #35 review, the lane-46 pattern).** `["AuditLog", "companyId"]` was added to `NULL_COLUMNS` in `mongo-filters.test.ts`. The plant was run both ways (`null-columns-plant/`): with the entry, 41 of 41 pass. With the `ABSENT_BECAME_ON_POSTGRES` entry for AuditLog.companyId removed, vitest exits 1 and the one failure is `nullOrUnset AuditLog.companyId is { companyId: null } alone`, naming the missing measurement. Restored, 41 of 41 pass, and the file is byte-identical to HEAD (git hash-object equals HEAD). Before this pin, deleting the entry left every test green while /global/alarms went back to 500.
   - **Result:** 200/200 identical, on 32 company-less PROCESS_FAULT alarms. These are exactly the documents the isSet arm exists for.
2. **global/dashboard/platform answered 500 on BOTH sides. It was a harness gap, not MongoDB.**
   - The handler reads a job-failures port that `src/index.ts:53` registers at startup through `registerBooksModulePorts()`. The harness never called it.
   - It is now called inside this lane's mount block only (`lane-mounts.ts`), so no other lane's harness changes.
   - It is not parked: issue #25's precedent covers MongoDB itself answering 500, and this was not that.
3. **Load order: the plan models now load before Company.**
   - `Company.currentPlanId` is a foreign key to SubscriptionPlan, and the loader nulled it when Company loaded first. PostgreSQL then said the company was on no plan: `companiesOnPlan` 1 vs 0, billing `plan: null` (`comparator-report-undeclared.json`, the pass-1 evidence).
   - After the reorder it is carried, and identical.
4. **`Company.currentMembershipId` closes a cycle and is back-filled.**
   - The cycle: CompanyMembership.companyId is required and points back at Company, so no load order inserts both with the reference set.
   - `fixture-lane.ts` gained an **opt-in** `backfill` declaration in the opaque-ids file. The column is inserted NULL, then set once every model is loaded, by a raw one-column `UPDATE`. A client `update()` would stamp `@updatedAt` with the load's wall clock, and the first try failed the load-1-vs-load-2 `cmp` for exactly that reason.
   - A lane that declares nothing is unchanged. `load*-report.json` shows `backfilledForeignKeys: Company.currentMembershipId 1`.
   - **Why it matters:** `company-override.service.ts:336-349` reads this column. With it null, the service would have fallen back to "any membership of the company", which matches here only by luck.
5. **The id rules were derived, never typed.** 58 `resolve-id` rules came from two derivation passes (`derived-rules-not-ids-pass1.txt`, `-pass2.txt`). The second pass was needed after the reorder, because the plan ids first appeared then.
6. **The global principal.** Global routes run as the fixture's one GLOBAL_ADMIN login. The harness also sends company[0] on `req.user.companyId`, and the real GLOBAL_ADMIN has no companyId. No global handler reads `req.user.companyId` (checked by grep), so nothing is moved by this; it is stated here.

## The two declared causes (NEED A REVIEWER)

1. **Ticket 54, the ObjectId regex: UNREACHED, not coverage.**
   - `getCompanyEntitlements` validates `:companyId` against `^[0-9a-f]{24}$` (`entitlement.controller.ts:20`). A PostgreSQL cuid fails that check, so the real company gets 400 "companyId must be an id" where MongoDB returns 200 with its 3 modules and their change log.
   - 4 classes, 1 member each.
   - The not-found request answers 200/200, because `000000000000000000000000` passes the regex on both sides. That proves nothing.
   - Not fixed here.
2. **Ticket 58, tied ORDER BY: one `(order)` member on property-owner/dashboard.**
   - The query orders by `startDate desc` only. Under the dashboard's own filter (ownerId, companyId, isDeleted false, isActive true) the source holds **42 Ownerships in 7 owner groups**, and every one of the 42 shares its `startDate` with another row of the same owner (`ownership-ties.txt`, measured read-only on `127.0.0.1:27017` `sukaan_b23_test`, the lane copy's source, by `scripts/m2/measure-ownership-ties-global-platform.mjs`).
   - The one declared member is `khadija.owner@hamarhomes.test`: 2 rows on 2026-11-01 and 6 on 2025-08-01. The first two positions agree on both sides; only the six rows tied on 2025-08-01 move.
   - **Correction (PR #35 review):** this lane first wrote "all 48 Ownerships tie ... (8 owner groups)". That was not measured and is wrong: 48 is the unfiltered row count, and there are 7 groups. The reports under `superseded-before-ci-fix/` and `plant/` still embed that earlier reason text, because they record those runs as they were. The current `comparator-report-run1.json` and `-run2.json` (rerun after the CI fix) carry the corrected text. The class, its single member and its membersSha are unchanged.
   - The rule sorts both sides by resolved identity, then compares every member element by element, money included, and every one is equal.
   - Pinned by membersSha. Ticket 58 records that tie order can move between from-nothing builds. Both record runs here were on one build; the build before it showed the same single member.

## Shim check (ADR-018)

The undeclared runs held **no** `legacyId` and no translation-added column in any body: 808 differences in pass 1 and 132 in pass 2. The only one-side fields are the entitlements 400's `/error` and `/data`. **No shim gap.**

## Premises and scoping (measured on the lane copy `m2_glp_src`)

- **Platform:**
  - 1 Company, 14 Users (1 GLOBAL_ADMIN, 1 ADMIN, 2 MANAGER, 7 PROPERTY_OWNER, 3 TENANT), 4 SubscriptionPlans with 4 versions and 45 plan features, 15 feature definitions, 1 CompanyMembership
  - 3 Entitlements with 5 EntitlementChanges
  - 60 AuditLogs, 32 of them PROCESS_FAULT, all 32 without a companyId
- **Empty:** PlatformPayment, PromoCode, PromoCodeUsage, CompanyOverride, PostingFailure, AlarmSeen, UserModuleAccess, Facility, SmsBatch, UtilityBill.
- **Partly empty:**
  - `selling/:companyId/overrides` compares the billing picture on data, and an empty overrides list.
  - `admin/module-access` compares the 3 module switches ("off means gone") and the company's logins; no per-login access is stored.
  - `dashboard/overview`: saasBilling aggregates PlatformPayment (0 rows).
  - `dashboard/platform` and `selling/:companyId/billing`: no CompanyOverride exists, so the override arm of paysNow, effectiveMonthly and discountAmount was never exercised. The plan-version price arm is on data, and the plant proved it bites.
  - `admin/dashboard`: Facility (0) and SmsBatch (0) compare empty.
  - `tenant/dashboard`: UtilityBill (0) compares empty.
- **Scoping preserved, flagged for the reviewer:**
  - `GET /global/user/get-by-id/:id` returns any login of any role in any company. The plan asks for all 14, and both sides return all 14. That is the old system's scope, kept as it is, not a finding against the port.
  - `GET /global/user/get` lists GLOBAL_ADMIN logins only.
- **Property is outside the fixture,** as in the earlier lanes. `Unit.propertyId` on 6 units and one `Building.propertyId` are nulled on both sides. Also nulled: `ExpenseCategory.ledgerAccountId` (6) and `UtilityCompany.supplierId` (3) (`load2-report.json`).

## To recompute

From the monorepo root in Git Bash:

```
bash apps/api/scripts/m2/retake-global-platform.sh <outdir>
```

The plant runs on a live lane: `bash apps/api/scripts/m2/plant-global-platform.sh <outdir> plant|revert`. Run `docker cp <outdir>/measure.sql sukaan-pg:/tmp/m2glp-measure.sql` first.

`route-summary.txt` is computed with `node apps/api/scripts/m2/summarise-global-platform.mjs <report>`.
