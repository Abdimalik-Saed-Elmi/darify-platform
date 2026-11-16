# Brief 13 run 2, P2-1 slice 7a: ledger review

**Reviewer:** ledger (Opus). **Slice 7a:** `6ebe4a3` on `spike/b13-p21-7a` (base `26431f7`, `spike/b13-p21-6`).

**Verdict: ACCEPTED WITH FINDINGS.** No money figure is computed differently, no history line or label changes, and no read gained or lost a company scope. There are 2 Low findings and 4 Info findings. None blocks landing. F1 should be closed before slice 7 adds more describers.

## How I tested

- I worked in my own detached worktree, `C:\dev\sukaan-wt\b13-rev7a-api`, at `6ebe4a3`. I read every hunk of `git diff 26431f7 6ebe4a3` (14 files).
- I linked `node_modules` from `b13-p21` and ran the following:
  - `tsc --noEmit`: clean.
  - `src/architecture` together with `ports.test.ts`: 9 files, 147/147. That is architecture 135/135 plus ports 12/12.
  - `supplier-utility.test.ts` together with `module-switch-proof.test.ts`: 28/28.
- I took no Mongo slot.
- **Gate evidence:** `cmp` shows `.b13-p21-scripts/gates/c6-s7a-history-base.json` and `c6-s7a-history-slice.json` are byte-identical. The dump covers:
  - 21 source types;
  - 125 `parentId` and 29 `itemKind` links;
  - the parties tables for all three groups (OWNER x3, SUPPLIER x2, TENANT x2);
  - 1,239 tenant labels.

## What I verified

### 1. Each moved read returns what the old read returned

- **`lineContexts`** (`accounting.service.ts:396-439`):
  - **Invoices and Payments.** The refs are still only INVOICE and PAYMENT. The pm describer's `paymentIds` therefore holds PAYMENT ids only, as the old query did. PAYMENT_REFUND_KEPT got no tenant before and gets none now.
  - **Tenant name.** pm's `tenantContacts.name` is `user.name.trim() || displayName.trim() || null`. The books then apply `|| contactPhone || "Unnamed tenant"`, so the result is the old expression. `contactPhone` is untrimmed, as before.
  - **Supplier name.** It comes from the same rows, read by id only, with no company filter, as before. The added `phone` column is not used here.
  - **Units, Buildings and Owners** are unchanged.
- **`sourceLinks`** (`:448-460`):
  - All 11 old parent types and all 4 kind types reach describers that run the same query, with the same `select`, by id.
  - Usage still reports `itemKind: "SUPPLY"`.
  - pm's descriptions of INVOICE, PAYMENT and Lease records carry only `tenantId`, which `sourceLinks` ignores. No link gains a `parentId`.
- **`tenantOfLines`** (`:585-606`). This read drives the per-Tenant money totals in the parties table, so it is the one read here that touches money.
  - The Invoice, FinancialPayment (PAYMENT and PAYMENT_REFUND_KEPT) and LeaseTenant queries are the same. The first LeaseTenant row per Lease is still kept, with the same unordered `findMany`.
  - The old empty-`in` queries became guarded skips. The result is identical.
  - The accumulation and `roundMoney`/`accountBalance` are untouched.
- **`accountParties`** (`:612-660`):
  - Supplier rows are `{name, phone ?? null}`, as before.
  - For Tenants, the name is `name ?? "Unnamed tenant"`, which equals the old `user.name.trim() || displayName.trim() || "Unnamed tenant"`. The detail is `user.phone ?? contactPhone ?? null`.
  - The rows are built from `totals`, so the order of the name map does not matter.
- **Null handling.** Every described field is a required `@db.ObjectId` in the schema: `Invoice.tenantId`, `FinancialPayment.tenantId`, `LeaseTenant.tenantId`, `ownerId`, `ownerInvoiceId`, `payrollId`, `bulkUtilityBillId`, `itemId` and `itemKind`. The describers' `if (t)` skips match the old truthiness checks.
- **Client.** The `db()` at `accounting.service.ts:70` is the same global `prisma` client the old code used.

### 2. Describers, keying, and unregistered types

- **Every type the old code looked up has exactly one describer.** That is 16 types:
  - pm: 8;
  - hr: PAYROLL_LINE and ADVANCE_RECOVERY;
  - stock: STOCK_IN, STOCK_OPENING, SUPPLY_USAGE and STOCK_ADJUSTMENT;
  - shop: SHOP_ACCOUNT_PAYMENT;
  - utility: BULK_UTILITY_BILL_PAYMENT.
- **Types with no describer.** EXPENSE, TRANSFER, the openings, OWNER_INVOICE, BULK_UTILITY_BILL, SUPPLIER_*, SHOP_SALE, SALARY_ADVANCE*, ASSOC_LEVY and SALES_* were never looked up, so a bare link is correct for them.
- **The keying change (`sourceId` to `type:id`) is neutral.**
  - I mapped every `source: { type, id }` in production code.
  - Each pair of types that shares a record (PAYMENT/PAYMENT_REFUND_KEPT, PAYROLL_LINE/ADVANCE_RECOVERY, DEPOSIT_SETTLEMENT/SECURITY_DEPOSIT_REFUND, OWNER_PAYOUT/OWNER_TOP_UP) is described as a pair.
  - No undescribed type reuses a described record's id.
  - Reversals copy the original's `sourceType` (`books.service.ts:578`), so a reversal resolves exactly as its original does.
- **The `key.split(":")[0]` type check is safe.** Type names contain no colon. SALES_DEPOSIT_CORRECTION has colons in its id, but it has no describer, so its key is never checked.

### 3. Company and tenant scoping

- No old read was company-scoped. All of them selected by ids taken from the Company's own Journal Entries and lines, and the new reads do exactly the same. Nothing leaks that did not before. F2 is about the shape of the port, not about a leak.
- Brief 9 SW's `journalEntryVisible` and `ledgerAccountVisible` gates are untouched.

### 4. S5-F1 and S6-F1

**S5-F1 is correct.**
- pm declares 10, 11, 12, 15, 16 and 17. These include its own `PM_DOCUMENTS` (10), and they cover every `sequence:` the pm adapter emits (`pm-books-adapter.ts:278-451`).
- Registration refuses:
  - an overlap with another provider, in both directions, because the check is symmetric;
  - a claim on 13 or 14 (`catch-up-port.ts:184`);
  - a declaration that omits the provider's own `sequence`.
- The scan refuses an undeclared block (`books-catch-up.service.ts:150`).
- No other provider emits a candidate `sequence`, so production cannot trip the new throw. Stock's two providers (30 and 50) are distinct keys and distinct blocks.
- Tested at `ports.test.ts:71` and `:237`.

**S6-F1 is correct.**
- In production `run` is undefined, so `repostSupplierUtilities` and `runCatchUp` fall back to `withCashAndBankTransaction` as before.
- The new test (`supplier-utility.test.ts:199`) reaches the re-post only through `startBackgroundCatchUp`.
- It waits on `BACKGROUND`, which `isBooksCatchUpRunning` includes, so the wait does not race.
- It asserts the version stamp, both balances and exactly one Reversal. A swallowed error would fail the stamp assertion.

### 5. The allowlist shrink is real

- `code-check.ts` finds model use by AST at any receiver (`<x>.<delegate>.<method>(` and the bare delegate). A `db()` cast or a re-export cannot hide a read.
- In `accounting.service.ts` and `source-port.ts` I found:
  - no remaining use of the 9 removed delegates;
  - no string-indexed delegate;
  - no `as any`.
- The new imports are books-internal only (`./ports/source-port`, `./ports/subledger-port`). `source-port.ts` imports only Prisma types.
- Architecture 135/135 with 0 stale entries confirms that each of the 9 deletions was live.

## Findings

**7A-F1 (Low): an unregistered describer fails silently, and the test that claims coverage does not check it.**
- **Where:**
  - `src/services/books/ports/source-port.ts:60-73`: `describeSources` skips types with no describer.
  - `src/services/books/ports/ports.test.ts:93`: the title says "the app's registration covers the linked types once", but the test only asserts that `registerBooksModulePorts()` does not throw when called twice.
- **The gap:** the subledger getters throw when unregistered, and the catch-up has `assertCatchUpKindsCovered`. The source port has neither.
- **Failure scenario:** a later edit drops a type from one adapter's `types`, for example DEPOSIT_SETTLEMENT from pm.
  - Every gate stays green. The c6 history dump would catch it only for types present in its data, and STOCK_OPENING is absent (I1).
  - For DEPOSIT_SETTLEMENT or SECURITY_DEPOSIT_REFUND, the Security Deposits Held parties table then moves those lines' money from the Tenant's row into "Opening Balances and Manual Journals". The total is unchanged, but the per-Tenant figure is wrong.
- **Fix:** a books-owned `DESCRIBED_SOURCE_TYPES` list of the 16 types, and an `assertSourceTypesDescribed` check pinned in `ports.test.ts` after `registerBooksModulePorts()`, in the same pattern as `assertCatchUpKindsCovered`.

**7A-F2 (Low): the new party and description port methods take no company.**
- **Where:**
  - `src/services/stock/stock-books-adapter.ts:126` (`supplierContacts`; its sibling `supplierNames` at `:120` is scoped by `companyId`);
  - `src/services/financial/pm-books-adapter.ts:194` (`tenantContacts`);
  - `source-port.ts:39` (`describe`).
- **Behaviour:** this matches the old reads exactly, so nothing changes today.
- **The risk:** the books' reads were private before. They are now a reusable port surface that resolves any Company's Supplier, Tenant or source record by id. `JournalLine.supplierId` is opaque (ADR-041(g)) and not validated against the Company. Under ADR-022, a label from another Company must never appear on a screen.
- **Fix:** add `companyId` to these three signatures and filter on it. Every one of these models carries `companyId` except LeaseTenant and PayrollLine, which can be filtered through their parent.
- **Caveat:** this changes behaviour only if a line already carries another Company's id. If so, that is a defect worth surfacing, so pair the fix with a criterion-6 dump.

**7A-I1 (Info): STOCK_OPENING is the one described type that no evidence exercises.**
- It does not appear in the c6 history dump, and no unit test covers it.
- Its describer shares the STOCK_IN batch query, so the risk is low.

**7A-I2 (Info): the S5-F1 test does not prove that block 18 is free.**
- At `ports.test.ts:83`, block 18 is refused with `/one provider per kind/` because SHOP is already taken.
- `NEXT_FREE_BELOW_UTILITY` also leaves only 18 and 19 free below utility. If assoc and sales each need more than one block, they will have to take theirs above 60.

**7A-I3 (Info): `describeSources` awaits each describer in turn** (`source-port.ts:62`). The old reads ran in parallel `Promise.all`. This affects latency only, not output.

**7A-I4 (Info): housekeeping.**
- My worktree `C:\dev\sukaan-wt\b13-rev7a-api` is left in place, detached and clean. I removed the `node_modules` junction.
- Criterion 5 (fresh negative edits made by someone other than the author) is still open for P2-1, as the report says.
- S6-F2 is carried to slice 7, as the report records.

## What needs doing before P2-1 closes

Nothing in 7a needs correcting before it lands. Close F1 before slice 7 or assoc/sales register more describers. F2 should go into slice 7's port work.
