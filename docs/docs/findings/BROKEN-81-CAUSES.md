# The 81 routes counted by report-level PASS but never status-clean, and the 4 that agreed only on a 5xx: their causes

**Measured 2 December 2026.** Refs: `git fetch origin` then every ref `scripts/coverage-across-refs.mjs` walks.
`origin/main` = `fdced52d`, and `origin/m2-reports-manager` = `1653688e` (that ref holds the 10 manager-report
routes; `origin/main` holds the other 75 of the 85). Code lines cited are at `origin/main` `fdced52d`.
This is static reading of committed reports, committed harness logs and `apps/api/src`. Nothing was booted.

## Reconciliation, copied from the artifact

`node scripts/coverage-across-refs.mjs`, run from the monorepo root at `fdced52d`:

```
DISTINCT routes in a committed PASS report:    376
DISTINCT routes ANSWERING IDENTICALLY:         291
  agreed only on a 5xx (excluded):             4
COVERED (identical + owner-ruled):             291
counted by report-level PASS but never status-clean: 81
```

The per-route list was computed with the gate's own logic: the same ref walk (`origin/<lane>` preferred over
a local `<lane>`), the same `comparator-report*.json` files, PASS verdicts only. A route is *clean in a report*
when every one of its requests has `status[0] === status[1]`. A route is *serving* when it is clean, and its
worst status is below 500, in some PASS report. Recomputed: serving **291**, never status-clean **81**,
agreed only on a 5xx **4**. Those match the gate line for line. The causes table below gives each of the 81 routes
exactly one primary cause: 19 + 14 + 28 + 16 + 2 + 2 = **81**.

## The headline the table hides

**44 of the 81 routes (C1 + C2) have NO code defect left at `fdced52d`.** The throwing site named in their last
PASS report has since been fixed on main, either by the isSet translation (`5b5c8043`, 26 Nov) or by ticket 53
(PR #28, `f91f9107`, 1 Dec). No PASS report has run them since. For 22 of the 44 (C1a 10, C1b 7, and the 5 utility routes in C2), a later run that is committed
but FAILed already shows status-clean answers. The lane failed on some other route, so the gate cannot count them.
These routes need a **re-run, not a repair**. A repair ticket for them would fix nothing.

**19 routes (A) do have a live defect that no ticket covers.** Each is an `isSet` written inline, outside
`utils/mongo-filters.ts`. The isSet translation could not see those sites. Its own header says so: *"THIS FILE IS
NOT THE WHOLE `isSet` SURFACE"*.

## 1. Causes

| # | Cause | Exact mechanism at `fdced52d` | Routes | Route list (prefix `/api/v1/`) | Ticket that covers it | Proposed shape if uncovered |
|---|---|---|---|---|---|---|
| **A1** | Inline `isSet` on `ExpenseCategory.ledgerAccountId` | `services/books/books.service.ts:321` `UNLINKED = { OR: [{ ledgerAccountId: null }, { ledgerAccountId: { isSet: false } }] }`, spread at `:330` in `ensureExpenseCategoriesLinked`, reached from `ensureChartOfAccounts` `:254`. Evidence: `M2-accounting-isset-payoff-1126` run2 (FAIL report, taken **after** `5b5c8043`) still 200/500 on these three, and its declared reason names `:321`/`:329` | **3** | `admin/accounting/chart` · `admin/accounting/ledger-accounts` · `admin/accounting/opening-balances` | **none** (not 53, 54 or 57; the isSet translation missed it because it is inline) | New ticket **"Port the inline isSet sites"** (A1+A2+A3 together, see below) |
| **A2** | Inline `isSet` on `SaleProduct.baseUnitId` / `InventoryItem.baseUnitId` | `services/stock/units-of-measure.service.ts:56` `baseUnitNotSet()`. First throw is at `:96` (`db.saleProduct.findMany` in `mapLegacyItemUnits`). Also used at `:108`. Reached through `ensureStockSetup`: `InventoryController.ts:325/516/646`, `ProductController.ts:277/360/504`, and the units-of-measure read. Runs **before** the product lookup, so a missing product answers 404 on MongoDB and 500 on PostgreSQL. Evidence: still 200/500 in `M2-inventory-1201` (1 Dec) and in `M2-core-manager-isset-payoff-1126` (after `5b5c8043`) | **10** | `admin/units-of-measure` · `manager/units-of-measure` · `admin/inventory/items` · `admin/inventory/items/:itemId` · `manager/inventory/items` · `manager/inventory/items/:itemId` · `admin/pos/products` · `admin/pos/products/:productId` · `manager/pos/products` · `manager/pos/products/:productId` | **none** | same new ticket |
| **A3** | Inline `isSet` on `PosSale.status` | `services/shop/shop-account.service.ts:37` `NOT_VOIDED_SALE = { OR: [{ status: { isSet: false } }, { status: null }, { status: COMPLETED }] }`. Read at `:48` (`getShopAccountBalance`, `/ledger/:tenantId`), at `:69` (`listShopAccounts`, `/ledger`) and at `controller/admin/pos/PosController.ts:346` (`/sales?status=COMPLETED` only) | **6** | `admin/pos/ledger` · `admin/pos/ledger/:tenantId` · `admin/pos/sales` · `manager/pos/ledger` · `manager/pos/ledger/:tenantId` · `manager/pos/sales` | **none** | same new ticket |
| **B** | Hand-written ObjectId regex rejects a cuid | `controller/admin/association/AssociationStatementController.ts:19` → 400 `associationId must be an id` (4 routes). `controller/admin/building/BuildingBusinessesController.ts:18` → 404 (1). `controller/admin/building/BuildingController.ts:190`, tested at `:834` in `getBuildingLocation` → 404 (admin and manager mounts, 2). `validation/admin/financial/OwnerInvoiceValidation.ts:9` (`[a-f\d]{24}` on `ownerId`) → 400 `{"ownerId":["Invalid id"]}` (5). `areas/pm/reservation/reservation-link.service.ts:154`, tested at `:534` in `listReservationLinks` → 400 `Choose the unit` (1). **`controller/admin/accounting/AccountingController.ts:299` (1, see the note):** the `buildingId` filter is dropped **silently**, so the route answers status-clean 200/200 but returns the whole company's money under one building's name (`M2-accounting-isset-payoff-1126` README: `/data/total` 2406.5 vs 12332.1) | **14** | `admin/associations/:associationId/statement` · `…/owners/:personId/statement` · `…/reconciliations` · `…/reconciliations/unresolved` · `admin/buildings/:buildingId/businesses` · `admin/buildings/:buildingId/location` · `manager/buildings/:buildingId/location` · `admin/financial/owner-invoices` · `admin/financial/owner-invoices/draft` · `admin/financial/owner-invoices/kpis` · `admin/financial/owner-invoice-payments` · `manager/financial/owner-invoices/draft` · `admin/units/:unitId/reservations/links` · `admin/accounting/reports/expenses` | **54** (every site uses one of its four named spellings) | Covered. **Two notes for 54's sweep:** (1) `AccountingController.ts:299` is not a validator that refuses. It is a filter that silently widens, and a money difference sits behind it. 54 must not give it the "non-validator, keep as is" verdict meant for `process-fault.ts`. (2) `reservation-link.service.ts:164-165` (`NOT_USED`/`NOT_REVOKED`, inline `isSet`) sits behind the regex on the write paths (`:357/:406/:560/:620`). The `links` **read** does not reach it, but the create and revoke routes will 500 as soon as 54 lands, unless the new isSet ticket lands too |
| **C1** | **Fixed on main by the isSet translation `5b5c8043`; no PASS report since** | The helper sites named in the last PASS reports (`COMPANY_BOOK` books.service, `notCancelled("Expense")` `services/report/dashboard-financials.service.ts:137`, `nullOrUnsetArms("stockOpenedAt")` `services/stock/stock.service.ts:161`, and the report services) now emit a measured PostgreSQL arm. **C1a (10) and C1b (7) are already status-clean** in committed FAIL reports: `M2-accounting-isset-payoff-1126` run1/run2 failed on the B route `accounting/reports/expenses?buildingId`, and `M2-isset-translation/comparator/m2-isset-run1` failed on undeclared id/row-order differences. **C1c (7) and C1d (4) have no run after the fix at all** | **28** | **C1a:** `admin/accounting/settings` · `admin/accounting/system-start/preview` · `admin/accounting/system-start/change-preview` · `admin/accounting/reports/balance-sheet` · `…/trial-balance` · `…/profit-and-loss` · `admin/expenses` · `admin/expenses/summary-by-category` · `manager/expenses` · `manager/expenses/summary-by-category`. **C1b:** `admin/reports/{building-performance, expense-analysis, expenses, maintenance-costs, monthly-income, rent-collection, stock-valuation}`. **C1c:** `manager/reports/{same seven}`. **C1d:** `admin/branches/:branchId/report` · `…/reports` · `…/reports/summary` · `admin/buildings/:buildingId/report` | fix landed (m2-isset-translation, not a numbered ticket) | **Re-run ticket, no code.** C1a: the accounting lane can only PASS once 54 fixes `:299` (an undeclared money difference cannot be declared away). C1b/C1c: re-run admin-reports and reports-manager, and declare the id/order classes (ties go to 58). C1d: re-run hrm-branches and core-admin. **UNKNOWN for C1c/C1d:** whether a further defect sits behind the fixed one. Admin `dashboard-financials` had one (C2). The probe that decides it is the re-run itself, with the PostgreSQL harness log committed |
| **C2** | **Fixed on main by ticket 53 (PR #28, `f91f9107`): the PostgreSQL client seam `lib/postgres-translated-fields.ts` rewrites `parentCompanyId`, `User.utilityCompanyIds` and `assignedBuildingIds`; no PASS report since** | The throwing sites the reports named: `services/utility/utility-books-adapter.ts:32` (health-check, surfaced behind isSet). `services/utility/utility-charge.service.ts:97-99` `inHouseRatesForBuilding` (bulk-generate preview, and utility-charges/units via `UtilityChargeController.ts:137`, both behind isSet). `UtilityChargeController.ts:451-452` (utility-charges/report). `services/report/utility-profit.service.ts:24-25` (utility-profit, and dashboard-financials behind isSet: 12 of 12 `Unknown argument parentCompanyId` in `M2-isset-translation/comparator/harness-postgres-run1.log`). `User.utilityCompanyIds` in the utility portal context (5 utility routes). The call sites still spell the old names; the seam translates them at runtime, which is ticket 53's design. **The 5 utility routes are already status-clean** in `M2-core-manager-merged-1202/compare1` (FAIL only because three `(order)` tie classes changed, ticket 58) | **16** | `admin/accounting/reports/health-check` · `admin/financial/invoices/bulk-generate/preview` · `manager/financial/invoices/bulk-generate/preview` · `admin/financial/utility-charges/units` · `manager/financial/utility-charges/units` · `admin/financial/utility-charges/report` · `manager/financial/utility-charges/report` · `admin/reports/dashboard-financials` · `manager/reports/dashboard-financials` · `admin/reports/utility-profit` · `manager/reports/utility-profit` · `utility/my-companies` · `utility/occupied-units` · `utility/units/:unitId/billing-context` · `utility/units/:unitId/pending-bills` · `utility/units/:unitId/statement-reminder-context` | **53** (merged) | **Re-run ticket, no code.** The 5 utility routes need the core-manager lane to PASS, which needs **58** (or the tie classes re-declared). The other 11 need the financial-admin, financial-manager, accounting, admin-reports and reports-manager lanes re-run. **UNKNOWN:** a third defect behind the second. The re-run is the probe |
| **D** | `orderBy` on a native enum | `controller/admin/financial/AccountController.ts:39` `orderBy: [{ type: "asc" }, { name: "asc" }]`. `AccountType` is sorted alphabetically by MongoDB and in declaration order by PostgreSQL. After `5b5c8043` the admin route answers 200/200 but in a different order: 48 undeclared positional differences, including `/data/[]/balance` (`M2-financial-admin-isset-payoff-1126` README). The manager mount has had no run since its last run (pre-isSet, 25 Nov); it uses the same handler | **2** | `admin/financial/accounts` · `manager/financial/accounts` | **57** | Covered |
| **E** | **The old system answers 500 and the port answers 200** | MongoDB's query engine panics (`PrismaClientRustPanicError … aggregate.rs:96`) inside `prisma.smsMessage.groupBy({ by: ["buildingId","status"] })` at `services/communication/communication-report.service.ts:175`, on an SmsMessage that has no `buildingId` field. PostgreSQL holds NULL there and answers `{"buildingId":null,"label":"Unassigned / company…"}`. 1 of 5 requests per mount. **Not a port defect** | **2** | `admin/reports/communication/sms-by-building` · `manager/reports/communication/sms-by-building` | none, and none is needed | **Owner ruling**, issue #25 class ("PostgreSQL keeps working"), then an entry in `scripts/owner-ruled-differences.json` |
| | | | **81** | | | |

### The new ticket A1–A3 needs, shaped like ticket 53

**"Port the inline isSet sites the helpers cannot see."** 19 routes. Shape: send each inline site through
`utils/mongo-filters.ts` with its model named, so it inherits the helper's rule (*an unmeasured column THROWS*).
Each column must first be measured into `ABSENT_BECAME_ON_POSTGRES`. Four are needed for these routes, and
**none is in the table today**: `ExpenseCategory.ledgerAccountId`, `SaleProduct.baseUnitId`,
`InventoryItem.baseUnitId`, `PosSale.status`. `PosSale.status` is a three-arm OR (unset, null, COMPLETED), so the
measurement must say what the import wrote for a sale that had no status. Acceptance in ticket 53's form:

- a sweep produced by at least two named searches, plus a plant found by both. **One search's sample** (the literal
  `isSet`, excluding tests, comments, `ts.isSet…` and the helper file) finds 17 live sites in 13 files at
  `fdced52d`: `books.service.ts:321`, `shop-account.service.ts:37`, `units-of-measure.service.ts:56`,
  `reservation-link.service.ts:164,165`, `alarm-feed.service.ts:168,216,260`, `association.service.ts:47`,
  `building-attachment.service.ts:88`, `levy-run.service.ts:264`, `hidden-traces.ts:42`,
  `user-invitation.service.ts:72`, `inventory-item.service.ts:40`, `title-chain.service.ts:375`,
  `UtilityPortalController.ts:162`, `prisma/seed.ts:216`. That is a sample, not the reach
- `tsc` clean, the harness **boots**, and the accounting, inventory, POS, core-admin and core-manager lanes
  re-run with these 19 routes status-agreeing, counted by the gate in the ANSWERING IDENTICALLY union
- **money actually compared** on the routes that 500 today: chart debit/credit, opening balances, shop-account
  balances, product prices and stock on hand. `assert-money-verdicts.mjs` must pass for every model touched
- reviewed in a fresh context (money path, shared filter code)

**Blocked by:** none. **Blocks:** the POS and inventory modules' entry into Phase 2, and the accounting lane's
remaining 3 routes.

### The re-run ticket C1+C2 needs

**"Re-run the lanes whose code was fixed after their last PASS report."** 44 routes, no source change.
Per lane: re-run on main, commit the report **and** the PostgreSQL harness log, and declare what is not a
defect. **Blocked by:** 54 (for the accounting lane, because of `AccountingController.ts:299`) and 58 (for the
core-manager lane's tie classes). The re-run is also the probe for the two UNKNOWNs above.

## 2. The 4 routes that agreed only on a 5xx

| Route | Status pair | Mechanism | Verdict | Ruling needed? |
|---|---|---|---|---|
| `global/company/analytics` | 501 / 501, every request | `controller/global/company/CompanyController.ts:806-808` `getAllCompaniesAnalytics` returns `notImplemented(res, "All companies analytics")` (`:68-72`: `501 … is not implemented in Sukaan yet`). It takes no input and reads nothing | **PRODUCT STATE**: an unimplemented feature, answered faithfully by both sides. Not a defect | Yes, a PR #16-class ruling that 501 is the product's answer. Otherwise it stays excluded. It can never be *serving* until the feature is built |
| `global/company/analytics/:id` | 501 / 501, every request | `CompanyController.ts:753-755` `getCompanyAnalytics` → `notImplemented(res, "Company analytics")` | **PRODUCT STATE**, as above | Yes, same ruling |
| `manager/units/:unitId/fee-settings` | 500 / 500 on 38 of 42 requests (200/200 on 4) | `areas/pm/mandate/mandate.service.ts:195` throws `FeeTermsStrandedError`: the unit has a live fee row but no open Management Mandate. `UnitFeeSettingsController.ts:57-62` catches it and answers 500. Committed logs: `docs/docs/findings/M2-core-manager-merged-1202/serve/harness-mongo.log` from line 29 and `harness-postgres.log`, **152 occurrences on each side** (38 × 4 passes) | **DATA STATE plus error mapping, not a port defect.** The refusal is deliberate (*"by design that state never arises"*). The comparator's source database never had the Phase 0 step 8 Mandate sync, so every fee row is stranded. A secondary product question: should a deliberate refusal answer 500? | Yes. Owner to rule either (a) run the step 8 Mandate sync on the comparator source before comparing, after which the route answers 200 and is countable (recommended), or (b) accept 500 as preserved behaviour |
| `manager/units/:unitId/assignment` | 500 / 500 on 2 requests (units G03, G04); 200/200 on the rest | `areas/pm/rental-profile/rental-profile.service.ts:142` throws `RentalProfileMissingError` (*"the Phase 0 step 9 backfill has not run for them"*), via `readRentalProfile` `:147` and `controller/admin/owner/UnitAssignmentController.ts:626`. Committed logs: `harness-mongo.log:465,476` and the PostgreSQL twin, **8 occurrences on each side** (2 × 4 passes) | **DATA STATE, not a port defect.** Two units in the source have no RentalProfile because the step 9 backfill has not run for them | Yes, same shape: (a) run the step 9 backfill on the comparator source (recommended), or (b) rule the 500 preserved |

**4 routes: 2 product state, 2 data state, 0 port defects.** All four need an owner decision to count. For the
two data-state routes the cheaper decision is a data step, not a ruling.

## Totals

| | routes |
|---|---|
| A: inline isSet, **no ticket** (A1 3 + A2 10 + A3 6) | 19 |
| B: ObjectId regex, ticket 54 | 14 |
| C1: fixed by isSet `5b5c8043`, re-run only | 28 |
| C2: fixed by ticket 53 `f91f9107`, re-run only | 16 |
| D: enum orderBy, ticket 57 | 2 |
| E: MongoDB-side panic, owner ruling | 2 |
| **never status-clean (gate: 81)** | **81** |
| agreed only on a 5xx (gate: 4): 2 product state (501), 2 data state (step 8 / step 9 backfill) | 4 |
| **total** | **85** |

Each route belongs to one cause. Where a route had two causes stacked (isSet first, then `parentCompanyId`;
isSet first, then the enum order), it is filed under the cause still standing at `fdced52d`.

## 3. Second defects found by ticket 66 (appended 2 December 2026)

Found while porting the Nov-26 lanes onto main, on routes that now answer 200 on PostgreSQL where
they answered 500 when their lanes were taken. Each is declared in its lane, never silently.

| # | Defect | Mechanism | Where it was seen | Status |
|---|---|---|---|---|
| **F1** | Money summed from Floats in an engine-dependent order | `GET /admin/accounting/chart` totals each Ledger Account's journal lines as JavaScript doubles; the lines arrive in ObjectId order on MongoDB and in PostgreSQL's own order, and Float addition is not associative, so 4 account totals differ in their last binary digits, measured per value: 32611.46 vs 32611.45999999999 (3 ulps), 2565.4 vs 2565.400000000001 (2 ulps), 5170.1 vs 5170.099999999999 (1 ulp), 5254 vs 5253.999999999999 (1 ulp). (Corrected 2 Dec 2026 on PR #47 review: first written as "one ulp" for all four.). Not a cent wrong when rounded; unrounded money on the wire on both sides. | m2-accounting port, `M2-accounting-port66-1202/contact-2-loader-repaired` | Declared at the leaf pointers (`chart /data/groups/[]/accounts/[]/credit` and `/debit`, pinned by membersSha). The fix is ADR-010/ADR-056's integer minor units, not a lane. |
| **F2** | Ids embedded inside string keys, carried verbatim by a lane-owned loader (a **migration** finding, not a product one) | `LedgerAccount.uniqueKey` = `${companyId}:${systemKey}` (chart-of-accounts.ts:115) and `JournalEntry.postingKey` = `${companyId}:${type}:${sourceId}` (books.service.ts:110). Verbatim on PostgreSQL, `ensureChartOfAccounts` found no existing key and the first `GET /chart` re-seeded every built-in Ledger Account (36 new rows; 660 undeclared differences on first contact), and `findActiveJournalEntry` found no opening entry. m2-associations met the same thing and main's fixture-lane.ts carries `rewriteEmbedded`; the Nov-26 loaders predate it. | m2-accounting port, `M2-accounting-port66-1202/first-contact` | The lane-owned loaders gained an opt-in, measured rewrite (`P66_EMBEDDED_IDS`, `measure-embedded-ids-port66.mjs`). **For the import (M1b / T-import): every string column that embeds an id must be translated by declaration.** |
| **F3** (2 Dec 2026, ticket 66 follow-up) | A cyclic optional relation inside a lane's declared set: no load order can satisfy it | `Company.currentMembershipId -> CompanyMembership` (relation `CompanyCurrentMembership`, optional) while `CompanyMembership` points back at `Company`. A lane-owned loader resolves an optional key through the id map in load order, so whichever model loads first has its edge **silently nulled** (prove-load-order.mjs's own claim). Measured on `sukaan_b23_test`: 1 of 1 Company holds a `currentMembershipId`. The relation was already on the Nov-26 branch's schema; the port66 driver's load-order gate is what surfaced it. | m2-financial-admin boot (`findings/M2-port66-followup-1202/financial-admin/boot/08-load-order.txt`, BOOT-EXIT-CODE 1). The gate listed one other forward edge, `User.utilityCompanyId -> UtilityCompany`. It was fixed by moving UtilityCompany after Company. Supplier moved with it, because otherwise the reorder would CREATE a forward edge (`UtilityCompany.supplierId -> Supplier`); that edge was not one of the gate's findings. The gate proves the result (`08-load-order-after-reorder.txt`), leaving only this cycle. (Wording corrected on PR #48's review.) | **Closed 3 Dec 2026 (ticket 71, the financial-admin unpark).** The model set declares the edge (deferredEdges, by name); prove-load-order.mjs admits a forward edge ONLY under that name (an undeclared cycle still exits 1, a stale declaration exits 2); the lane loader writes the column NULL in pass 1, writes the resolved id in pass 2 after every model loads, pins @updatedAt, and verifies every deferred value resolved (a dangling one exits 1). Proved by three plants and the lane run to PASS - findings/M2-financial-admin-unpark-1203. |
| **F4** (3 Dec 2026, ticket 71 unpark) | A tied ORDER BY whose tie spans the page boundary makes a route UNDECLARABLE between from-nothing builds (ticket 58 at its sharpest) | `GET /api/v1/admin/financial/invoices` orders by `{ invoiceDate: "desc" }` and nothing else (InvoiceController.ts list read), and the fixture ties many invoices on one date across the skip/take boundary. Between pass-a and pass-b of the financial-admin unpark - two from-nothing builds whose PostgreSQL content was BYTE-IDENTICAL on every table checksum (measure-run2.txt equal) and whose Mongo arm reported the SAME order both times - the PostgreSQL side returned a different tie order, so a different page 1, so 40 declared classes moved and 8 new per-row pointer families appeared. The impossibility is structural: a declaration set can pin at most ONE of the engine's order modes, and the judge then reds on the other mode either as moved classes (membersSha) or as stale classes (a mode-specific class claiming nothing). No declaration can make a multi-modal route pass twice from nothing. | financial-admin unpark pass-a vs pass-b (`findings/M2-financial-admin-unpark-1203/runs/`, comparator reports committed; the (order) difference's left side byte-equal across passes, right side moved) | **Open: ticket 57/58 own the fix** (a deterministic tiebreak on the query, proved against Mongo, or an owner ruling). The route is HELD out of COVERED (ticket 57, scripts/held-routes.json) and is the ONLY red left in the lane; the deferred-edge mechanism (F3) is proved independently of it. |
