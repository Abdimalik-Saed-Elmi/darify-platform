# Backend conventions: service and data layer (outside money)

**Area:** `Backend/src/services/` (not `books/`, `financial/`, `owner-ledger*`, `owner-invoice/` or `waafipay*`), `Backend/src/lib`, `Backend/src/utils`, `Backend/src/prisma`, `Backend/src/services/jobs`, `Backend/scripts/`, tests (`*.test.ts`, `src/test-support/fake-prisma.ts`, `vitest.config.ts`).
**Written:** 2026-11-06, read-only survey. It describes what exists, not what should exist.
**Read with:** `CONTEXT.md` and `docs/decisions/ADR-001…015`. ADR-001 applies throughout: "schema" means `Backend/prisma/schema.prisma` on MongoDB, "migration" means an up/down script pair in `Backend/scripts/` with `--dry-run`, and nothing relational (foreign keys, cascades) is enforced by the database.

Where the code disagrees with itself, each section names the **majority** version and the **most recent** one. "Most recent" is judged from ticket numbers in comments (ticket 03 → 16) and the newer, consistent style of the `stock/`, `shop/`, `supplier/` and `utility/bulk-*` folders. There is no git history in this checkout to date files.

---

## 1. Layout and naming

| Kind | Pattern | Examples |
|---|---|---|
| DB-touching service | `<thing>.service.ts`, functions exported one by one (no classes) | `services/lease.service.ts`, `services/stock/stock.service.ts`, `services/supplier/supplier-bill.service.ts` |
| Pure business rules | `<thing>-rules.ts`, no Prisma import, unit-tested | `shop/shop-sale-rules.ts`, `stock/stock-rules.ts`, `supplier/supplier-rules.ts`, `utility/bulk-utility-bill-rules.ts`, `owner-ledger-rules.ts` |
| Pure helper outside a rules file | `utils/<thing>.ts` | `utils/occupancy.ts` ("Pure: no Prisma client here, so it is unit-tested directly"), `utils/money.ts`, `utils/unit-order.ts` |
| Job | `services/jobs/<name>.job.ts` exporting `run<Name>Job` | `lease-auto-expire.job.ts` → `runLeaseAutoExpireJob` |
| Test | next to the file, `<file>.test.ts` | `shop/shop-sale.service.test.ts`, `utils/occupancy.test.ts` |

The newer folders (`stock/`, `shop/`, `supplier/`, `utility/bulk-*`) always split work this way: `plan…()` functions in `*-rules.ts` decide, and `*.service.ts` loads, calls the plan, and writes. For example `planShopSale` / `recordShopSale`, `planSupplierBill` / `createSupplierBillTx`, and `planStockAdjustment` / `adjustStock`. Older services (`lease.service.ts`, `rent-schedule.service.ts`, `membership.service.ts`, `promo-code.service.ts`) mix rules and queries in one file.

**Rule errors.** Each newer area has its own error class and a message mapper that controllers use. Examples: `class ShopSaleRuleError` + `shopSaleRuleMessage(err)` (`shop/shop-sale-rules.ts:18,26`), `StockRuleError` + `stockRuleMessage` (`stock/stock-rules.ts:10,23`), `SupplierRuleError` + `supplierRuleMessage`, and `BulkUtilityBillError` + `bulkUtilityBillRuleMessage` (which returns `{ message, status }`). Older services `throw new Error("Owner not found")` (`ownership-creation.service.ts`, `lease.service.ts`).

**Function names:**
- `create…` / `record…` / `cancel…` / `void…` for writes. The newer code never names a write "delete" (`voidShopSale`, `cancelSupplierBillTx`).
- `…Tx` means "runs inside the caller's transaction". A sibling without the suffix opens its own (see §3). Used in `supplier/supplier-bill.service.ts` and `utility/bulk-utility-bill.service.ts`.
- `run…Transaction` is the older name for "opens its own transaction": `runCreateLeaseTransaction` (`lease.service.ts:150`), `runCreateOwnershipTransaction` (`ownership-creation.service.ts:72`).
- `with…Transaction` is a retrying runner: `withStockTransaction` (`stock/stock.service.ts:83`) and `withCashAndBankTransaction` (financial).
- `ensure…` means an idempotent lazy setup or backfill: `ensureSaleCounter`, `ensureStockOpened`, `ensureStockSetup`, `ensureTenantProfileForOwner`.
- `getOrCreate…` is used for singleton settings rows: `getOrCreateCompanySettings`, `getOrCreateCompanyPdfSettings`, `getOrCreatePlatformIntegrationSettings`.
- `assert…InCompany` is a tenancy check that returns the row or null: `assertUnitInCompany`, `assertBuildingInCompany`, `assertLeaseInCompany`.

## 2. How a service gets the Prisma client or a transaction

The one client is `src/lib/prisma.ts`. It is a global singleton outside production, with longer transaction timeouts:

```ts
// Atlas round-trips are slow; the 5s default expires multi-step transactions.
transactionOptions: { maxWait: 10_000, timeout: 20_000 },
```

Services import it as `import prisma from "@/lib/prisma"`. How they accept a transaction is **not consistent**. There are four shapes:

| Shape | Where | Code |
|---|---|---|
| **A. `tx` first and required** (most recent, majority in new folders) | `stock/stock.service.ts`, `shop/*.service.ts`, `supplier/supplier-bill.service.ts`, `utility/bulk-utility-bill.service.ts`, `stock/units-of-measure.service.ts` | `export async function recordShopSale(tx: Prisma.TransactionClient, input: RecordShopSaleInput)`; `export async function createSupplierBillTx(tx: Db, input: {...})` with a local `type Db = Prisma.TransactionClient;` |
| **B. `db` last, defaulting to the global client** | `unit-occupancy.service.ts`, `rent-schedule.service.ts`, parts of `lease.service.ts` | `export async function syncUnitOccupancy(unitId: string, db: DbClient = prisma)` |
| **C. optional `tx?` last, then `const db = tx ?? prisma`** | `ownership-occupancy.service.ts`, `ownership-creation.service.ts` (`getActiveOwnershipForUnit`) | `resolveOccupancyTypeForUnit(unitId, companyId, _requested?, tx?: Prisma.TransactionClient) { const db = tx ?? prisma; …` |
| **D. `tx` inside the input object** | `membership.service.ts:54` | `createMembershipPeriod(input: { …; tx?: Prisma.TransactionClient }) { const db = input.tx ?? prisma;` |

`createOwnershipRecord(input, tx)` puts a **required** `tx` **last**. `releaseUnitIfNoActiveLease(db, unitId)` and `seedUnitsOfMeasure(db, companyId)` put it **first**, while `countActiveLeasesOnUnit(unitId, excludeLeaseId, db)` and `ensureStockSetup(companyId, db = prisma)` put it **last**. So two functions in the same file can order it differently.

The union type `DbClient = Prisma.TransactionClient | typeof prisma` is declared in an unexpected place, `services/rent-schedule.service.ts:35`, and other files import it from there (`unit-occupancy.service.ts:3`, `lease.service.ts:15`).

## 3. Where and how `$transaction` is opened

There are three ways to open a transaction.

**In a NestJS area module (`src/areas/*/*/`), a write and its audit row share one transaction through a unit-of-work port**: the application layer declares `<Area>Transactions { run(work: (tx: { <repo>, audit }) => Promise<T>) }`, the infrastructure file `prisma-<area>-transactions.ts` implements it with `prisma.$transaction` and hands `work` the repository and audit trail bound to `tx`, and the module binds it to a token; a batch calls `run` once per item. Copy `unit-type/application/unit-type-ports.ts` (`UnitTypeTransactions`) with `unit-type/infrastructure/prisma-unit-type-transactions.ts`, as `unit/` already does (#146, #171).

**3a. Retrying runner (most recent; required for stock and money).** `withStockTransaction` delegates to `withCashAndBankTransaction` (`financial/cash-and-bank-posting.service.ts:212`). That runner retries up to 5 times on `P2034` or `/write conflict|WriteConflict|TransientTransactionError/`, with a random back-off:

```ts
for (let attempt = 1; ; attempt++) {
  try { return await client.$transaction(work); }
  catch (err) {
    if (attempt >= maxAttempts || !isRetryableWriteConflict(err)) throw err;
    await sleep(Math.random() * 20 * attempt);
```

Concurrency is made safe by writing a shared document so that MongoDB aborts one writer: "Every operation writes the item document, so two operations on one item at once conflict and one is re-run" (`stock/stock.service.ts:44`). Services in this style turn a unique-index violation into a retryable conflict:

```ts
// supplier/supplier-bill.service.ts:407
export const createSupplierBill = (input) =>
  withCashAndBankTransaction(async (tx) => {
    try { return await createSupplierBillTx(tx, input); }
    catch (err) {
      if (isUniqueViolation(err)) throw Object.assign(new Error("Write conflict"), { code: "P2034" });
```

The `…Tx` / wrapper pairs are in `utility/bulk-utility-bill.service.ts:327-337` (`createBulkUtilityBill = (input) => withCashAndBankTransaction((tx) => createBulkUtilityBillTx(tx, input))`). Controllers also call the runner directly, for example `PosController.ts:287` `withStockTransaction((tx) => recordShopSale(tx, …))` and `InventoryController.ts:963`.

**3b. A plain interactive `prisma.$transaction(async (tx) => …)` with no retry (older, and still the majority by count).** Services: `lease.service.ts:197,526,649,716`, `ownership-creation.service.ts:73`, `rent-schedule.service.ts:413`, `utility/utility-charge.service.ts:170,254,394`. Controllers: `TenantController.ts:622,913`, `OwnerController.ts:511`, `UnitAssignmentController.ts:818,971`, `CompanyUsers.Controller.ts:455,737`, `PayrollController.ts:235`, `CompanyController.ts:193` and others. A write conflict on these surfaces to the user as an error.

**3c. The array form `prisma.$transaction([...])`.** It is used for paged reads (`AuditLogController.ts:117`, `SystemFeeController.ts:113`) and for small batches of writes, for example soft-deleting a lease (`LeaseController.ts:873`) and resetting templates (`integration/email-template.service.ts:474`).

So transactions are opened in **both** services and controllers. The newer code keeps the transaction body in a service that takes `tx` and lets the caller (controller, script, or a non-`Tx` wrapper) pick the runner.

Some work happens outside the transaction it depends on:
- `ensureSaleCounter(prisma, companyId)` must run *before* the transaction, as documented at `shop/sale-number.service.ts:10`.
- `generateInvoiceNumber` runs before `prisma.$transaction` in `utility-charge.service.ts:161→170`.
- `expireLease` bills waiting utility charges after its transaction commits (`lease.service.ts:540`).

## 4. Soft delete

**Vocabulary.** There is no `deletedAt` or `deletedBy` anywhere in the schema. Records are retired in three ways:

1. `isDeleted Boolean @default(false)`. 47 of 96 models have it, for example Unit, Building, Lease, Tenant, Ownership, Invoice, RentSchedule, PosSale and AuditLog.
2. `isActive`. This means either "current" (`Ownership.isActive`, the current Owner; `LeaseTenant.isActive`) or "available for new use" (`Supplier`, `UnitOfMeasure`, `LedgerAccount`, `PlatformEmailTemplate`, which have no `isDeleted`). Many models carry both flags, with different meanings.
3. Document status or cancellation. Money-shaped and stock documents never use `isDeleted`. They use `status: "CANCELLED"`, `isCancelled` (SupplierPayment, BulkUtilityBillPayment, OwnerInvoicePayment) or `cancelledAt` (Expense), and StockBatch / StockBatchDraw / StockAdjustment have no flag at all (they are append-only).

**Filtering.** Each query writes `isDeleted: false` inline. It appears 1,016 times in `src`. Three typical cases:

```ts
// utils/unit-access.ts
where: { id: unitId, companyId, isDeleted: false }
// services/ownership-creation.service.ts
where: { unitId, companyId, isDeleted: false, isActive: true }
// services/report/types.ts (scopedLeaseWhere)
const base = { companyId: scope.companyId, isDeleted: false };
… unit: { isDeleted: false, buildingId: { in: scope.buildingIds } }
```

Related records are filtered by hand too, for example `ACTIVE_LEASE_WHERE = { status: "ACTIVE", isDeleted: false }` (`utils/occupancy.ts`) and `tenants: { where: { isDeleted: false } }` (`lease.service.ts`).

The helper library `utils/softDelete.ts` (`createSoftDeleteWhere`, `softDeleteRecord`, `SoftDeleteQueryBuilder`, `hardDeleteRecord`, …) is **imported nowhere**. It is dead code.

**Legacy documents with a missing field.** `utils/mongo-filters.ts` has `notTrue(field)`, `nullOrUnset(field)` and `notCancelled()`, because "a plain `field: null` or `field: { not: true }` skips those documents". They are used for newer flags (`notTrue("isUtilityOnly")`, `nullOrUnset("invoiceId")`, `notTrue("fromSecurityDeposit")`) but never for `isDeleted`. Every soft-delete filter assumes the field was written.

**How a soft delete is written.** The usual shape is: check dependants, then `update({ data: { isDeleted: true } })`, then `createAuditLog`.
- `BuildingController.ts:692` (refuses while staff, units or maintenance exist).
- `BuildingUnitController.ts:969` (refuses while any non-deleted Ownership, *including ended ones*, or maintenance exists).
- `LeaseController.ts:840` (refuses with payments, then `$transaction([leaseTenant.updateMany…isDeleted:true,isActive:false, rentSchedule.updateMany…, lease.update…])`, then `releaseUnitIfNoActiveLease`).
- `OwnershipController.ts:254`.
- Services: `utility-charge.service.ts:422`, `rent-schedule.service.ts:356` (`softDeleteSchedulesForRegenerate`), `owner-charge.service.ts:88`.
- `subscription-plan.service.ts:113` and `promo-code.service.ts:161` set `isActive: false, isDeleted: true` together.
- `PosController.ts:678` voids the sale through `voidShopSale` first and then sets `isDeleted: true`.

### Every hard delete (`.delete(` / `.deleteMany(` / raw)

| Location | Target | Reason (from code or comments) |
|---|---|---|
| `controller/global/company/CompanyController.ts:571` | `company.delete` | Global-admin "Delete company". It is a hard delete although Company has `isDeleted`. No child data is removed (see Observations). |
| `controller/global/user/UserController.ts:325` | `user.delete` | Global-admin "Delete user". It is a hard delete although User has `isDeleted`. |
| `controller/admin/hrm/PayrollController.ts:897` | `payrollLine.delete` | Removes a *draft* payroll line (`isLineEditable` check). PayrollLine has no soft-delete flag. |
| `controller/admin/hrm/SalaryStructureController.ts:41,44` | `salaryStructureAllowance/Deduction.deleteMany` | `syncJunctions` replaces join rows by deleting them all and recreating them. It does this **outside a transaction**. |
| `services/financial/invoice.service.ts:259-261` (money, listed for completeness) | `invoiceReminder.deleteMany`, `waafiPayTransaction.deleteMany`, `invoice.delete` | Deleting an Invoice after its payments are reversed, in an array `$transaction`. |
| `services/financial/expense-delete.service.ts:65` (money) | `expense.delete` | Permanent delete, allowed only when `expenseDeleteBlocker` finds nothing (not cancelled, no active journal, no cash out, no owner charges). |
| `services/integration/email-template.service.ts:531` | `emailTemplate.delete` | A non-default, inactive Company template. The model has no `isDeleted`. |
| `services/integration/platform-email-template.service.ts:347` | `platformEmailTemplate.delete` | Same rule for platform templates. |
| `services/subscription-plan.service.ts:138` | `subscriptionPlanFeature.deleteMany` | Removing a feature definition. The join rows are hard-deleted and the definition is soft-deleted. |
| `services/utility/utility-integration-resolver.ts:90,98,106` | `utilityCompany{IntegrationSettings,SmsSettings,WhatsAppSettings}.deleteMany` | "Clear override": deleting the row makes the Utility Provider inherit the parent Company's settings. |
| `src/prisma/purge-company-data.ts:49-142` | about 75 `deleteMany()` on every collection, plus `$runCommandRaw({ delete: "RentPayment", … })` for a collection no longer in the schema | `npm run db:purge -- --confirm`. Wipes all data except GLOBAL_ADMIN users and PlatformIntegrationSettings. |
| `utils/softDelete.ts:115,239` | generic `hardDeleteRecord` / `bulkHardDelete` | Unused. |

The schema has `onDelete: Cascade` on seven relations: SalaryStructureAllowance/Deduction → SalaryStructure, PayrollLine/Payslip → Payroll, Payslip → PayrollLine, SubscriptionPlanFeature → SubscriptionPlan, and PosSaleLineItem → PosSale. Prisma emulates these on MongoDB.

## 5. Document numbering and sequences

Five numbering schemes exist. They protect against races in different ways.

| Number | Format | Generator | Race protection |
|---|---|---|---|
| Shop sale | `POS-00001` (`formatSaleNumber`, `shop-sale-rules.ts:195`) | `allocateSaleNumber(tx, companyId)` (`shop/sale-number.service.ts:48`) increments the one `PosSaleCounter` document per Company (`companyId @unique`, `lastNumber Int`) inside the sale's transaction | **Counter document plus write conflict.** "Two sales at once both write that document, so MongoDB aborts one with a write conflict and it is re-run with the next number." It skips numbers older sales already hold, and `@@unique([companyId, saleNumber])` backs it up. The counter is created by `ensureSaleCounter` outside the transaction, which swallows `P2002` ("Another request created it first"). It is tested concurrently in `shop-sale.service.test.ts:221,236,290`. |
| Supplier bill | `SB-0001` (`nextSupplierBillNumber`, `supplier-rules.ts:143`) | Reads **all** of the Company's bill numbers inside the transaction and takes max+1 | **Unique index plus retry.** `@@unique([companyId, billNumber])` → `P2002` is rethrown as `P2034` → `withCashAndBankTransaction` re-runs it. |
| Owner invoice / receipt (money; pattern only) | `OSC-YYYY-NNNN` (`nextSequenceNumber`, `owner-invoice-rules.ts:335`) | Inside the transaction: `findMany({ invoiceNumber: { startsWith: "OSC-2026-" } })`, then highest+1 | Unique index plus a hand-written 5-attempt loop around `prisma.$transaction` (`owner-invoice.service.ts:424`). |
| Rent / utility Invoice (money; used from `utility-charge.service.ts:161`) | `INV-YY-NNNN` with **4 random digits** (`financial/account-ledger.service.ts:13`) | Up to 20 random draws, each checked with `findFirst`, **outside** the transaction | `@@unique([companyId, invoiceNumber])` only. A collision between the check and the create fails the request with no retry. |
| Receipt (money) | `RCP-YYYY-NNNNN` = `count(financialPayment)+1` (`account-ledger.service.ts:6`) | Count, then create | **None.** `FinancialPayment.receiptNumber` has no unique index (schema line 1790), so concurrent payments can share a number. |

Separate cases:
- `utils/generateUniqueId.ts` (prefix + random digits, checked up to 10 times) is not imported anywhere.
- `utils/unit-numbering.ts` is pure layout generation for a building's units (`sequential | floor_based | floor_letter`). It is backed by `@@unique([buildingId, unitNumber])`.
- Manual journals use `BooksSettings.lastManualJournalNumber` (`MJ-0001`), which is a counter field like PosSaleCounter (books area).

The **most recent** pattern is the counter document (PosSaleCounter, ticket 07+). The **majority** among non-money services is "scan existing numbers and take max+1, guarded by a unique index".

## 6. Derived caches and their single writers

| Cache | Single writer | Notes |
|---|---|---|
| `Unit.status` (`AVAILABLE`/`OCCUPIED`, legacy `MAINTENANCE`) and the active `Ownership.occupancyType` | `syncUnitOccupancy(unitId, db)` in `services/unit-occupancy.service.ts:22` | The header says "The single writer of the Occupancy caches … Call after every Lease state change … Safe to call repeatedly; writes only on change." The truth comes from the pure `utils/occupancy.ts` (`deriveOccupancy`, `ACTIVE_LEASE_WHERE`, `occupancyUnitWhere`, `withDerivedOccupancy`), and reads are told to use that, not the columns. Callers: `applyLeaseStatusSideEffects` (`lease.service.ts:519`), `createOwnershipRecord` ("occupancyType is a derived cache — let its single writer fill it in"), `releaseUnitIfNoActiveLease` (now just an alias), `syncUnitsOccupancy` (unit swaps), `reconcileOwnershipOccupancy`, and the healing step `resyncRetiredUnitStatuses` run by `lease-auto-expire`. I grepped for other writes: `UnitAssignmentController.ts:284,291` only *computes* response values, and unit creation does not set `status`. The single-writer rule holds. |
| `InventoryItem.quantityOnHand` / `SaleProduct.quantityOnHand` (Σ `StockBatch.quantityLeft`) | `updateItem` inside `stock/stock.service.ts`, reached only through `openStock`, `receiveStock`, `stockIn`, `drawStock`, `returnDrawnStock` and `adjustStock` | "only changes here, in the same transaction as the batch rows". It rounds after each increment ("Float increments drift"). `InventoryController.ts:734` rejects edits: "Quantity on hand cannot be edited. It changes only through Stock In, usage, or a Stock Adjustment." Creation writes `quantityOnHand: 0` and then calls `openStock`. |
| `SupplierBill.paidAmount/balance/status`, `BulkUtilityBill` totals | A private recompute at the end of each `…Tx` writer (`supplier-bill.service.ts:123` `tx.supplierBill.update({ where: { id: billId }, data: totals })`, `bulk-utility-bill.service.ts:160`) | Recomputed from the payment rows. |
| `UnitOfMeasure` list per Company | `seedUnitsOfMeasure` ("Inside a transaction (new Company) it must be the only writer of the Company's units") | |
| `Account.balance`, `Invoice.paidAmount/balance`, owner running balances | Money area (`postCashAndBank`, `recomputeInvoiceBalances`, `recalculateOwnerRunningBalances`) | Out of scope here, but the same single-writer idea applies. |

## 7. Scheduled jobs

- **Registry:** `services/jobs/registry.ts` maps the names to `JobRunner = (opts?: { companyId?: string }) => Promise<JobRunSummary>`. The names are `rent-due-reminders`, `rent-overdue`, `owner-invoice-overdue`, `lease-expiry-reminders`, `lease-auto-expire`, `maintenance-idle`, `auto-generate-invoices`, `membership-expiry`, and `scheduled-demo-messages` (marked "TEMP — remove later").
- **Summary shape:** every job returns `{ jobName, startedAt, finishedAt, companiesProcessed, itemsAffected, errors: string[] }` (`types.ts`).
- **Runner:** `runner.ts` `executeJob(name, opts)` stores the last summary in an in-memory `Map`. `listJobStatuses()` reads that map, so it is empty after a restart.
- **Scheduler:** `scheduler.ts` `startAutomationScheduler()` registers one `node-cron` tick (`AUTOMATION_CRON`, default `'0 * * * *'`, hourly UTC) that runs **every** job in sequence, plus a 1-minute tick for the demo job that has an in-process overlap guard. `AUTOMATION_DISABLED=true` turns it off. **The call is commented out in `src/index.ts:344` (`// startAutomationScheduler();`)**, so nothing runs on a schedule at present.
- **Manual trigger:** `POST /admin/automation/run/:jobName` (`AutomationController.ts:21`) passes `companyId` from `req.query.companyId`, falling back to `req.user.companyId`. A `companyId` puts a job in "force" mode, which skips the day/hour gates (`auto-invoice.job.ts:40`, `rent-due-reminders.job.ts:30`).
- **Job body pattern** (all jobs except membership-expiry): load `company.findMany({ isDeleted: false, isActive: true, …(companyId ? { id } : {}) })`, then for each Company `getOrCreateCompanySettings`, check `automationEnabled`, apply the local-time gate with `c.timezone || 'UTC'`, and work inside a per-Company `try/catch` that pushes to `errors`.
- **Each job is made idempotent its own way:**
  - auto-invoice uses `autoInvoiceLastRunAt` plus `isSameLocalMonth`, and invoice dedupe.
  - The reminder jobs use `dedupeKey` (`invoiceDueReminderKey`, `maintenance_idle:<id>:day:<key>`) backed by `NotificationDelivery @@unique([companyId, dedupeKey, channel])`.
  - lease-auto-expire is naturally idempotent (it only touches `ACTIVE` leases).
- **Module wind-down (ADR-008)** is not checked by any job yet.

## 8. Data-migration and maintenance scripts

They are run with `ts-node -r tsconfig-paths/register` through npm scripts in `Backend/package.json` (`db:migrate:*`, `db:dedupe-units`, `db:seed:demo`, `db:purge`). Schema changes go through `npx prisma db push`, which the script headers say to run first.

Two styles:

| Style | Scripts | Dry run | Idempotency |
|---|---|---|---|
| **Through the app's services and Prisma** (most recent, tickets 03/07/11/16) | `migrate-units-of-measure-and-stock-batches.ts`, `open-shop-product-stock-batches.ts`, `migrate-books-chart-of-accounts.ts`, `seed-demo-company.ts`, `upgrade-xamar-demo.ts` | `--dry-run` **or** `DRY_RUN=1/true` ("npm on Windows may not forward `--` args"). Also exposed as `…:dry-run` npm scripts. A dry run counts and prints, then `continue`s before any write. | "Safe to re-run: every step skips what is already done", and the same `ensure…` code also runs lazily in the app (`ensureStockOpened`, `ensureStockSetup`, `ensureChartOfAccounts`). Each item's writes run in `withStockTransaction`. The scripts use `process.exitCode = 1` and `.finally(() => prisma.$disconnect())`. |
| **Raw MongoDB driver** (older) | `migrate-business-type-to-pm.ts`, `migrate-owner-ledger-types.ts`, `dedupe-units.ts`, `src/prisma/backfill-is-own-company-utility.ts` | `dedupe-units` and `migrate-owner-ledger-types` support `--dry-run` (owner-ledger: flag only, no env var). `migrate-business-type-to-pm` and `backfill-is-own-company-utility` have **no dry run**. | Business-type and owner-ledger use `updateMany` value renames, so a re-run is harmless. `dedupe-units` writes an audit file `scripts/dedupe-units.log.json` (committed; last real run 2026-05-08, 1 rename). `backfill-is-own-company-utility` is idempotent only because it `$unset`s the old field. |

Guards on scripts that destroy or seed data:
- `db:purge` requires `--confirm` and aborts if no GLOBAL_ADMIN exists.
- `seed-demo-company` goes through `src/prisma/demo-seed-guard.ts` `decideDemoSeedRun`: `--confirm-demo`, local hosts only unless `--allow-remote`, and it refuses the production host read from `.env`.
- `upgrade-xamar-demo` needs `XAMAR_UPGRADE_CONFIRM=yes` and refuses the database name `skyproperty`.

None of the scripts has a matching "down" script yet. ADR-001 requires up/down pairs.

Other scripts:
- `backfill-staff-assignments.ts` is a documented no-op.
- `sync-invoice-schedules.js` is a plain-JS wrapper around `syncAllInvoiceSchedules`.
- `check-billing-month-tz.ts` is a diagnostic.
- `validate-database-url.js` and `deploy.sh` are not migrations.

## 9. Tests

- **Config:** `vitest.config.ts` uses `include: ["src/**/*.test.ts"]`, the node environment, and the `@` → `src` alias. Run with `npm test` (`vitest run`). There are 59 test files and about 665 `it(...)` cases.
- **Naming:** `describe("<function name>")` with `it("<plain-English behaviour>")`. Examples: `it("a Unit with no active Lease is vacant")`, `it("two sales at once get different numbers and never sell the same stock twice")`, `it("numbers bills SB-0001 onwards")`.
- **Three test styles:**
  1. **Pure rules tests** with no mocks: `*-rules.test.ts`, `utils/occupancy.test.ts`, `service-charge-rate.test.ts`, `utils/money.test.ts`. This is the majority by file count.
  2. **Service tests on `FakePrisma`** (most recent). These start with `vi.mock("@/lib/prisma", () => ({ default: {} }))` and use a `setup()` that builds `new FakePrisma()` (or `{ schema: true }`), seeds rows with `db.seed(model, doc)`, and sets per-model defaults through `db.defaults.<model> = {...}`. Writes run through `withStockTransaction(work, { client: db.runner })`, so the real retry loop is exercised. Assertions read the stored state with `db.all("posSaleLineItem")`. `db.direct` is a client without a transaction, and `db.failOn.add("model")` forces a rollback. Examples: `shop/shop-sale.service.test.ts`, `supplier/supplier-bill.service.test.ts`, `utility/bulk-utility-bill.service.test.ts`, and most of `books/*`.
  3. **Whole-app fake.** `prisma/demo-company.test.ts` routes the global client to the fake through a hoisted proxy (`default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] })`) and builds the demo Company through the real services ("the balanced-books test").
- **`fake-prisma.ts`** (733 lines) is a test-only in-memory Prisma. It supports find*/count/create*/update*/upsert/delete*/aggregate/groupBy and most where operators. Its `runner.$transaction` gives snapshot isolation and aborts the later writer with `P2034`, and every call yields with `setImmediate` "so concurrent work interleaves". In `schema: true` mode it reads the DMMF to fill defaults, resolve `include`/`select`, follow relation filters and enforce `@unique`/`@@unique` (`P2002`). Without the schema, `select`/`include` are ignored.
- **Exceptions:** `stock/stock.service.test.ts` keeps its **own** hand-written in-memory fake, an older copy of the same idea, and does not import `FakePrisma`. `messaging/logged-send.test.ts` mocks modules with `vi.fn()`.
- **Fixtures:** constants such as `const C = "c1"`, fixed dates such as `new Date("2026-10-02T09:00:00Z")`, and small builder functions (`sale(over)`, `lease({...})`). There is no shared fixture folder. The fake's clock starts at `2026-10-01T00:00:00Z` and ids look like `id0001`.
- **What is covered:**
  - Covered: stock, shop, supplier bills, bulk utility bills, utility rules, messaging plans, reminder rules, occupancy derivation, plan limits, the demo seed guard and the books (other agent).
  - **Not covered:** `lease.service.ts`, `rent-schedule.service.ts`, `unit-occupancy.service.ts` (only the pure part in `utils/occupancy.ts` is tested), `ownership-*.service.ts`, `membership.service.ts`, all `jobs/*`, all controllers, and every migration script.
  - ADR-013 notes that none of this runs against real MongoDB.

## 10. companyId tenancy scoping

There is no Prisma middleware or extension that adds `companyId` automatically. Scoping is applied by hand in each query.

1. **Get the company from the token in the controller:** `getCompanyIdOrRespond(req, res)` (`utils/company-context.ts`) returns `req.user.companyId` or responds 400. This is used by nearly every admin controller.
2. **Pass `companyId` into the service** explicitly, either as a parameter (`deletePendingUtilityCharge(companyId, chargeId)`, `ensureStockSetup(companyId, db)`), inside an input object (`recordShopSale(tx, { companyId, … })`, `createSupplierBillTx(tx, { companyId, … })`), or inside a ref (`StockItemRef { companyId, kind, itemId }`).
3. **Read with id and companyId (and usually `isDeleted: false`), then write by `id` alone.** This is the dominant pattern:
   ```ts
   // utility/utility-charge.service.ts:412-422
   const charge = await prisma.utilityCharge.findFirst({ where: { id: chargeId, companyId, isDeleted: false } });
   …
   await prisma.utilityCharge.update({ where: { id: chargeId }, data: { isDeleted: true } });
   ```
   The same shape appears in `stock.service.ts` (`findItem` with `{ id, companyId, isDeleted: false }`, then `updateItem` with `where: { id: ref.itemId }`), `supplier-bill.service.ts:123`, and `BuildingUnitController.ts:969→1009`.
4. **Narrower scopes** are added on top of companyId:
   - `ManagerScope { companyId, buildingIds }` (`utils/manager-scope.ts`, re-validated against `building.findMany({ id: { in }, companyId, isDeleted: false })`).
   - `PropertyOwnerScope { companyId, userId, unitIds }` (`utils/property-owner-scope.ts`, from active Ownerships).
   - `ReportScope { companyId, buildingIds?, unitIds? }` with `scopedLeaseWhere` (`services/report/types.ts`).
5. **Rows with no `companyId`** are scoped through their parent: `LeaseTenant` (through `leaseId`), `PayrollLine` (`payroll: { companyId, isDeleted: false }`, `PayrollController.ts:881`), and the `SalaryStructure*` join rows.
6. **Lookups by id alone with no company check** happen inside trusted internal paths: `syncUnitOccupancy` (`unit.findFirst({ where: { id: unitId } })`), `expireLease`, `attachPendingUtilityCharges` (`invoice.findUnique({ where: { id } })`), `promoteUserToTenantIfNeeded`, and `getBuildingCompanyId`. These rely on the caller having checked first.

---

## Observations (inconsistencies and apparent bugs; nothing was changed)

1. **Scheduled jobs never run.** `startAutomationScheduler()` is commented out at `src/index.ts:344`, so invoices, reminders, lease auto-expiry, membership expiry and the occupancy healing step run only when someone calls `POST /admin/automation/run/:jobName`. On Vercel (`vercel.json`) an in-process `node-cron` would not persist anyway. `listJobStatuses` keeps its history only in memory.
2. **The job trigger crosses tenants.** `AutomationController.runAutomationJob` takes `companyId` from `req.query.companyId` for any `ADMIN` (`routes/admin/index.ts:76`), so a Company admin can force jobs (invoice generation, reminders to tenants) for another Company. A query `companyId` also switches on "force" mode, which skips the day/hour gates.
3. **The hourly tick runs every job every hour**, including `lease-auto-expire`, which is described as "daily". `lease-auto-expire` uses `startOfDay(new Date())` in server time, while the other jobs use the Company's `timezone`.
4. **`utils/softDelete.ts` (296 lines) and `utils/generateUniqueId.ts` are dead code.** No file imports them.
5. **Soft-delete vocabulary is mixed:** `isDeleted`, `isActive` (with two meanings), `status: CANCELLED`, `isCancelled`, `cancelledAt`, or nothing. Models that carry both `isDeleted` and `isActive` (Ownership, LeaseTenant, Tenant, User) need both filters, and some queries apply only one. For example `supplier-bill.service.ts:68` `tx.unit.findFirst({ where: { id: plan.unitId, companyId } })` accepts a soft-deleted Unit, and `shop-sale.service.ts` loads categories without `isDeleted`. `isDeleted: false` filters never match legacy documents where the field is missing, and `notTrue("isDeleted")` is never used.
6. **Hard deletes where a soft-delete flag exists:**
   - `company.delete` (`CompanyController.ts:571`) and `user.delete` (`UserController.ts:325`) bypass `isDeleted`. Deleting a Company leaves all its Buildings, Units, Leases and so on orphaned. If Prisma's emulated default `Restrict` applies to required relations, the delete may instead fail; I did not verify this against a database.
   - `SalaryStructureController.syncJunctions` deletes and recreates join rows outside a transaction, so a failure part-way leaves a structure with no allowances.
7. **Ownership is soft-deleted** by `OwnershipController.deleteOwnership` (`data: { isDeleted: true }`), against ADR-004 ("never deleted, ended by setting an end date"). This is pre-ADR code that the ADR has yet to change.
8. **`AuditLog` can be soft-deleted** through `DELETE /global/audit-logs/:id` (`AuditLogController.ts:474`). This is consistent with ADR-012's note, but it means the audit trail is not append-only.
9. **Numbering races outside the counter pattern** (money area, recorded because the non-money `utility-charge.service.ts:161` uses one of them):
   - `generateInvoiceNumber` draws 4 random digits (10,000 numbers per Company per 2-digit year). It is checked outside the transaction with no retry, so it collides more often as volume grows.
   - `generateReceiptNumber` is `count + 1` with no unique index, so duplicate receipt numbers are possible.
   - `nextSupplierBillNumber` and the OSC numbers load *every* existing number on each create.
10. **`getOrCreateCompanySettings` (and the other `getOrCreate…` helpers)** do find-then-create without catching `P2002`. Two first requests at once make one fail. `ensureSaleCounter` handles this case correctly, so the two disagree.
11. **Transactions are opened inconsistently:**
    - Older services (`lease.service.ts`, `rent-schedule.service.ts`, `utility-charge.service.ts`, `ownership-creation.service.ts`) and many controllers use a plain `prisma.$transaction` with no write-conflict retry, while stock and money use the retrying runner. Lease creation checks for "one active lease per unit" with a count inside a plain transaction and has no index or document write behind it, so two concurrent creates may both pass.
    - `rent-schedule.service.ts` `softDeleteSchedulesForRegenerate` updates rows one at a time inside the transaction, which risks the 20 s timeout on long leases.
    - `deletePendingUtilityCharge` checks `invoiceId` and then soft-deletes outside any transaction, which races with invoicing.
12. **Four ways to pass `tx`** (§2), with the parameter first in some functions and last in others. `DbClient` lives in `rent-schedule.service.ts` rather than `lib/`.
13. **There are two loggers:** `lib/logger.ts` (chalk, used by 8 files) and `utils/logger.ts` (ANSI codes, used by 94).
14. **Test infrastructure is duplicated.** `stock/stock.service.test.ts` keeps its own in-memory fake alongside `test-support/fake-prisma.ts`. Lease, rent-schedule, occupancy-sync, ownership, membership and job code have no tests.
15. **Scripts:**
    - `scripts/backfill-warehouse-kind-and-retail-stock.ts` uses `prisma.warehouse` / `prisma.branch` and `WarehouseKind` / `StockLocationKind`, none of which exist in the current schema, so it cannot compile.
    - `run-xamar-upgrade.ps1` hard-codes `C:\Users\Ahmed\Desktop\saas\property\server`.
    - Script headers say to run "from server/" or "from server-skyproperty", but the folder is `Backend/`.
    - `package.json` `db:migrate` runs `prisma migrate dev`, which does not support MongoDB.
    - `migrate-business-type-to-pm.ts` and `src/prisma/backfill-is-own-company-utility.ts` have no dry run, and the latter has no npm script.
    - No migration has the "down" half that ADR-001 requires.
16. **`purge-company-data.ts` misses Company data:** StockAdjustment, Supplier, SupplierBill, SupplierPayment, OwnerInvoice(+Line, +Payment), WaafiPayTransaction, WaafiPayWebhookEvent, CompanyWaafiPaySettings, EmailTemplate, ScheduledDemoMessage, UtilityCompanyPdfSettings, PlatformPayment, PromoCodeUsage. These survive a purge and are left orphaned.
17. **ADR numbering clash.** Code comments cite four-digit ADRs that are not in `docs/decisions/`, for example `stock/stock.service.ts:36` "(ADR-0003)", and also `stock-rules.ts`, `stock-adjustment-rules.ts`, `maintenance-cost.ts` and several books and financial files. The repo's ADR-003 is about Person identity, so "ADR-0003" is easy to misread.
18. **The ADR-005 direction is pending:** `Unit.status` and `Ownership.occupancyType` are still core columns (now caches with one writer), not yet moved to `pm`.
