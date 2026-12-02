# M2 lane `m2-maintenance-suppliers` (ticket 51): 16 read routes, 2 December 2026

**Verdict: PASS, twice, stable, from nothing.** Every request agrees on status. No request answers 5xx on either side.

- **9 routes are identical on data.**
- **3 routes are identical on an empty or partial premise.** Their differences are predicted, not measured.
- **4 routes carry 4 declared `(order)` classes**, 8 members in all, from 2 causes. Each class needs a reviewer.
- **0 routes are unreached.**

**One port repair was needed.** GET `/admin/pm/buildings/:buildingId/attachments` answered **200 on MongoDB and 404 on PostgreSQL** for every Building. The cause was a hand-written ObjectId regex. It was repaired through `utils/record-id.ts`, which is ticket 54's class.

The from-nothing retake ran every step (`mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift moneytables stop`) and **exited 0**: see `retake-verdict.log`. Both comparator reports say `"verdict": "PASS"`, and both runs exited 0. The log records "report verdict PASS and exit code 0 - the two channels agree" for each run.

## The four numbers

| | count | routes |
|---|---|---|
| routes compared | 16 of 16 | 114 comparisons per run; `coverage.unplanned = []`, `coverage.foreign = []` (`route-summary.txt`) |
| identical, ON DATA | 9 | admin maintenance-requests, `/:maintenanceId`, `/:maintenanceId/costs`; manager maintenance-requests, `/:maintenanceId`, `/:maintenanceId/costs`; property-owner maintenance-requests, `/:maintenanceId`; admin pm/buildings/:buildingId/attachments |
| identical, reached on an EMPTY or PARTIAL PREMISE (differences predicted, not measured) | 3 | admin reservations and reservations/:reservationId (0 Reservation rows); tenant maintenance-requests (0 requests reported by a tenant) |
| declared to a reviewer | 4 | admin supplier-accounts, admin supplier-accounts/:supplierId, admin suppliers, manager suppliers. Each answers 200/200 or 404/404 everywhere. **Coverage: 13 counted + 3 held on ticket 64.** The 3 collation routes (admin supplier-accounts, admin suppliers, manager suppliers) are listed in `scripts/held-routes.json` and held out of COVERED until ticket 64's re-run deletes their classes. The tie route `supplier-accounts/:supplierId` is ticket 58's class and is not held. |
| unreached | 0 | no 5xx and no status disagreement on either side |

## Opening proof: the comparator bites (`plant/`)

The plant was run on the build **before** the final from-nothing retake. That build had the same code, rules and declarations. Its baseline PASS is `plant/baseline-before-plant.log`.

- **The plant.** One cent was added on the PostgreSQL side only. The row was Expense `6afd5968cb73743928a0270f`, the Expense on maintenance request `6afd5968cb73743928a0270e`. Its amount went from 120 to 120.01.
- **The plant landed.** `UPDATE ... RETURNING` gave 120.01, and the read-back gave 120.01. Exactly one in-PostgreSQL table checksum moved: the `expense` table (`plant/plant-landed.txt`).
- **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named the cent at **6 MONEY-tagged pointers**: `/data/expenses/0/amount`, `/data/summary/expensesTotal` and `/data/summary/total` (126 against 126.01). Each appeared on both the admin and the manager `.../costs` route (`plant/comparator-report-planted.json`, `plant/planted-retake.log`).
- **The plant was reverted.** The amount was set back to the literal 120, not to 120.01 minus 0.01. The full in-PostgreSQL measurement then matched that build's post-load measurement byte for byte: `cmp` exit 0 (`plant/plant-reverted.txt`).
- One edit was made on commit: the baseline file was renamed to `plant/measure-run2-of-the-plant-build.txt`, and the two plant texts were edited to use the new name.
- **PASS after the revert.** The final from-nothing retake then answered PASS, exit 0, twice.

## Data and money

- **The tables.** 41 models were loaded idempotently.
  - Load 1 and load 2 agree on every row count and every in-PostgreSQL sha256 over `to_jsonb(row)` (`byte-identical-cmp.txt`).
  - Every row carries `legacy_id`: in `measure-run*.txt` the second column (rows with `legacy_id`) equals the first (rows) on all 41 tables.
- **The nulled references** (`load1-report.json`):
  - Declared as outside the fixture: `Building.propertyId` and `addressId` (1 row each) and `Unit.propertyId` (6 rows). Property is outside every lane's fixture.
  - Also declared outside: `InventoryUsage.ownerLedgerTransactionId` (1 row). OwnerLedgerTransaction is not loaded, and the costs route does not select it.
  - Not declared, but not loaded: `Company.currentMembershipId` and `currentPlanId`. No route of this lane reads them.
  - Two nulls from the first attempt were **removed, not accepted**:
    - `ExpenseCategory.ledgerAccountId` (6 rows) had been nulled only because LedgerAccount loaded after ExpenseCategory. The load order was fixed.
    - `InventoryItem.baseUnitId` and `buyingUnitId` had been nulled because UnitOfMeasure was not loaded. UnitOfMeasure was added.
- **The opaque id columns** were measured on `sukaan_b23_test` before being declared. The measurement is written into `maintenance-suppliers-opaque-ids.json`'s note.
  - `JournalLine.supplierId` is 334 of 334 Supplier ids, so it is declared as Supplier rather than as polymorphic. `listSupplierAccounts` reads the journal lines by `supplierId IN` the PostgreSQL Supplier ids.
  - `StockBatchDraw.sourceId` is polymorphic. Its 4 SUPPLY_USAGE draws translate, and the costs route reads draws by `sourceId IN` the usage ids.
  - `JournalEntry.postingKey` and `LedgerAccount.uniqueKey` embed the Company id. They are rewritten, following the m2-associations precedent.
- **The money gate.** `node scripts/m2/assert-money-verdicts.mjs <the 41 models>` was run from `apps/api`: **exit 0**. It found 80 Float fields across 41 models, each with a verdict and none transformed (`money-verdicts.json`).
- **Money in the bodies.** Money was compared exactly, with no epsilon: `money.comparedExactly = true`, `money.epsilonUsed = false`, 0 money-tagged differences. The money leaves of the costs, supplier-accounts and supplier-profile shapes are tagged at the narrowest pointer in `rules-m2-maintenance-suppliers.ts`. The plant shows the tags fire.
- **Money the responses omit.** `compare-money-tables.mjs` ran over all 41 models: **PASS, exit 0**. It compared 9775 numeric values exactly, row by row by `legacy_id`, with 0 unpaired rows.
  - One value differs. It is the m2-associations `Account.balance` one-ulp BSON case, re-verified against the application's own read (`money-tables.json`).
  - To recompute it, run `bash apps/api/scripts/m2/retake-maintenance-suppliers.sh <outdir> moneytables` with the lane mongod and database up.
- **Drift.** The comparator's reads wrote nothing:
  - PostgreSQL: `cmp` exit 0.
  - MongoDB: 0 of 41 collections moved (`reads-wrote-nothing.txt`).
- **PR #16's ruling holds.** `.../costs` answers 200 = 200 on both providers. The cancelled-Expense exclusion is the ruled behaviour. It is not declared, and it excludes nothing here: the costed request has 0 cancelled Expenses (`premise.txt`).

### What was NOT compared

- **The SupplierBill and SupplierPayment arm** of supplier-accounts and the supplier profile. The source holds 0 of each, so those bills, payments and statement lines are never exercised. The profile's bills, payments and statement come from BulkUtilityBill and BulkUtilityBillPayment only.
- **The `unitCost` fallback** of `costSupplyUsage`. The one costed usage has a Stock Batch draw, so only the draw arm is measured.
- **Reservation money** (`depositMinor`) and the reservation event log. There are 0 rows, so neither is measured.

## Shim check (ADR-018)

The first undeclared run had 985 differences (`comparator-report-undeclared.json`). It held **no** `legacyId` and no column added by the translation in any body. No difference was of the "field present on the PostgreSQL side only" kind, apart from the PM 404's error body.

The differences fell into three groups:

- **Id spellings.** These became 94 derived `resolve-id` rules: 87 from the first undeclared run and 7 from the second. None was written by hand.
- **One multi-model id group, measured.** `/data/statement/[]/id` resolves to two models.
- **The order classes and the PM status difference.**

**No shim gap.**

## The two causes (declared, NEED A REVIEWER)

1. **Text order is collation order on PostgreSQL.** This is **ticket 64's class** (text collation is code-unit, not locale; the text version of ticket 57). Ticket 64 was opened from this lane's finding, and its proof deletes these classes. It produces 3 classes, 6 members.
   - `listSuppliers` and `listSupplierAccounts` order by `name` asc.
   - MongoDB compares by code unit, so "BECO" sorts before "Bakaara" and "Banadir".
   - The lane database's `datcollate` is `en_US.utf8` (measured), which sorts Bakaara, Banadir, BECO.
   - Members are compared per Supplier after a resolved-id sort, with every totals money leaf included. All are identical.
   - The port fix is ticket 64's: `COLLATE "C"` on the translated `orderBy`, or a per-column `C` collation.
   - **Page-boundary caveat, not measured by this fixture.** `listSuppliers` (behind `/admin/suppliers` and `/manager/suppliers`) also has `take: 500` (`supplier.service.ts:35`). For a Company with more than 500 matching Suppliers, collation changes **which** Suppliers come back, not only their order. The fixture's 5 Suppliers cannot show that, so these classes bound the order difference only. The membership risk belongs to ticket 64, whose amendment makes its gate prove a page-boundary case.
   - `listSupplierAccounts` reads every Supplier with no `take`, so on `/admin/supplier-accounts` collation can only reorder the rows.
2. **A tied JS sort over an unordered read.** This is ticket 58's class. It produces 1 class, 2 members.
   - `getSupplierProfile` reads bills with no `orderBy`, then sorts them in JS by `billDate`. Three bulk bills per Supplier share each billDate.
   - The final from-nothing rebuild reproduced the class's `membersSha`. If it moves on a later rebuild, that is ticket 58's subject.

## Declared premises (measured, not manufactured: `premise.txt`)

- **0 Reservation and 0 ReservationEvent rows.** The list (default, `live=true`, `state=HELD`) compares `[] = []`, and the detail compares only the not-found answer. **Reached on an empty premise: differences predicted, not measured.**
- **Reservation tokens.** The reservation reads return Reservation rows and their events. A reservation link's token lives elsewhere: `pm_reservation_links.tokenHash`, 1 row, which these routes do not read. No raw token appears in any report or log (searched).
- **No MaintenanceRequest was reported by a TENANT.** All 4 were reported by the ADMIN login. `tenant/maintenance-requests` filters on `reportedById` = the tenant's own user, so all 3 tenants compare `[] = []`. **Partial premise: differences predicted, not measured.**
- **Costs.** 1 of the 4 requests carries supplies and expenses (1 InventoryUsage, 1 StockBatchDraw, 1 Expense). The other 3 compare empty arrays and a zero summary.
- **Property-owner maintenance.** 2 of 7 owners see requests (3 in all), through their Ownership units. 5 owners compare `[]`.
- **PM attachments.** 2 of 4 Buildings have a PM period, 1 each. The other 2 compare `periods: []`.

## The repair: the PM validator (ticket 54's class; NEEDS A REVIEWER)

`building-attachment.controller.ts` checks `:buildingId` against the regex `OBJECT_ID = /^[a-f0-9]{24}$/i` from `building-attachment.validation.ts`. On PostgreSQL every real Building id is a cuid, so the read answered "Building not found" (404) for every Building.

- **The change.** `OBJECT_ID` now reads `RECORD_ID_PATTERN` from `utils/record-id.ts`. This is the m2-tenancy-people precedent and ticket 54's convention.
- **On MongoDB it is the same regex**, so nothing there changes.
- **Write schemas.** The same constant also validates the write schemas in that file (unit ids). Those become correct on PostgreSQL too.
- **Tests.** `vitest` on the PM building-attachment suites plus `record-id.test.ts`: 66 of 66 pass, success true (`vitest-pm-validator.json`).
- **Not touched, for ticket 54's sweep to list.** Two more hand-written ObjectId regexes sit near this lane, both on write paths only:
  - `areas/pm/reservation/reservation.service.ts:100`
  - `areas/core/building-owner.validation.ts:23`. This regex checks the owner Person id (`ownerPersonIdField`). The attach schema uses that field, not `OBJECT_ID`, so attaching a Building with a Person owner is **still refused on PostgreSQL**. That half stays with ticket 54.

## inline isSet

None of this lane's read paths uses an inline `isSet`. The only `isSet` near these routes is `reservation-link.service.ts:164-166`, `NOT_USED` / `NOT_REVOKED`. It is used only on the link-consume write path, never by `listReservations` or `getReservation`. No ticket-59 fix was needed.

## Review fixes (PR #37, fresh-context review: land with fixes)

1. **Merged `origin/main`.** Both lanes are kept in `lanes.ts` and `lane-mounts.ts` (m2-messaging-webhooks and m2-maintenance-suppliers). The mounts were proven by booting the harness on the merged tree: `boot-proof-after-merge.log`.
2. **The collation reasons point at ticket 64,** in `difference-reasons-maintenance-suppliers.json` and in this README. The `/suppliers` reason carries the `take: 500` page-boundary caveat. Both copies of `expected-differences-maintenance-suppliers.json` were regenerated by `declare-differences.mjs`; every `membersSha`, `members` and `keyPattern` is unchanged.
3. **The cause count.** `declare-differences.mjs` counted reason RULES as causes, which wrote "from 3 cause(s)" for this lane's 2 causes. It now counts distinct rule names, since each class's `cause` is its rule's name. It writes "2 cause(s) in 3 reason rule(s)". The "in N reason rule(s)" suffix appears only when the rule count differs from the cause count, so a lane with one rule per cause regenerates exactly the note it had. Proved by regenerating m2-owner-tenant-financials' declaration: byte-identical to the committed file.
4. **Held routes (second review round).** After merging `origin/main` again (36d0ee45, a3d36dca), this lane's 3 ticket-64 collation routes are added to `scripts/held-routes.json`. `node scripts/coverage-across-refs.mjs` on the pushed branch (`d59a6bc5`, exit 0) prints:

   ```
   held on fix tickets (excluded):                6  of 6 listed (scripts/held-routes.json; declared enum/NULL/collation semantics - tickets 57/63/64)
   COVERED (identical + owner-ruled - held):      355  <- the coverage number
   ```
