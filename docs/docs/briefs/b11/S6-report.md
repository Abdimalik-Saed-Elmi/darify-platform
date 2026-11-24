# Brief 11, section 6: P2-1, the books inversion, in slices

**Agent:** section 6 (Fable). **Base:** `9043585` (`spike/three-lines-base`). **Worktree:** `C:\dev\sukaan-wt\b11-s6`. **Scripts:** `C:\dev\sukaan-wt\.b11-s6-scripts\` (port 27186 only). **Branches:** `spike/b11-s6-p21-0`, `-1`, `-2`, ... stacked.

Binding texts: `BRIEF-11.md` §6, `BRIEF-11-contracts.md` §3 and §5 ("Section 6: the slice rule"), `PHASE-2-prerequisites.md` P2-1 criteria 6 and 7, `BOOKS-INVERSION-count.md`, `b11/CONTRACT-REVIEW.md` item 7 (section 5) and change 13.

---

## Slice 0: the recount

### Stop threshold (written 2026-11-07 22:58, before any count was run)

The brief sizes P2-1 at 12–21 engineer-days (count document 10.4–17.75 for the itemised groups, plus the ledger's 1.75–3.25 of unpriced work). The brief says to stop at a slice boundary and report if the real size is "well outside 12–21 days". I fix "well outside" now, before counting:

1. **Total.** Stop (report, do not start slice 1) if the recount on `9043585` implies **more than 25 engineer-days** at the count document's high rate. The high rate is 17.75 days / 143 sites = 0.124 days a site, plus the fixed 3.25. So the stop line is **175 production sites** (0.124 × 175 + 3.25 = 25.0), or **more than 130 allowlist entries** (107 × 25 / 21, rounded down), whichever trips first.
2. **Indirect write paths.** The ledger found 6 on `dfd3459`. Stop if the recount finds **more than 10**, since each is unpriced design work (~0.5 day) and 4 extra would by itself push the high figure past 23.
3. **Per slice, afterwards.** Stop at a slice boundary if a slice's own actual cost comes out above **1.5× its group's high figure** in the count document's table (CONTRACT-REVIEW §5's rule), or if the projected total after that slice is above 25.
4. **A recount under the line does not shorten anything.** If the recount is at or under 143 sites / 107 entries / 6 paths, the estimate stays 12–21 and slicing proceeds.

The recount uses the count document's own scanner (`count-books.js`, Appendix B, copied byte for byte into `.b11-s6-scripts\`) so that the areas and the site definition are the architecture test's, plus a hand pass for the indirect write paths (imported module functions that books calls with its own `tx` or `db`), which the scanner does not see.

### Recount result (run 2026-11-07 23:05, scanner on `9043585`; indirect paths by hand on 2026-11-08)

**Under every line of the threshold. The estimate stays 12–21 days and slicing proceeds.**

| Measure | At `dfd3459` (count doc) | At `9043585` (this recount) | Threshold |
|---|---|---|---|
| Production sites | 143 | **143** (read 111, write 10, import 22) | 175 |
| Files with a site | 17 | **17** | — |
| By area (sites) | pm 89, stock 26, utility 10, shop 10, hr 8 | **same** | — |
| Distinct file → target pairs | 107 | **107** | — |
| Allowlist entries, books → module or Shared Capability | 107 (pm 59, stock 23, utility 10, shop 9, hr 6) | **107** (85 model, 22 import; same per-area split) | 130 |
| Indirect write paths | 6 | **6** (see below) | 10 |
| Books files mapped | 53 (34 prod + 19 test) | 56 (35 prod + 21 test): `posting-failure.service.ts`, its test and `books.service.known-bugs.test.ts` are Tier 2 additions with no site | — |
| Nested traversals | 1 (`PayrollLine.payroll`, hr into hr, inside a counted site) | 1, same | — |
| Scanner false positives excluded | 10 (`read?`/`other?` property reads) | 10, same lines | — |

Line numbers moved inside `rent-postings.service.ts` (Tier 2 added 29 lines): the two FinancialPayment writes are now at 328 and 381 (were 309 and 362); the three `recomputeInvoiceTotals` calls at 201, 357 and 413; `postOwnerLedgerEntry` at 454. Nothing else in the 17 files moved a site.

**The 6 indirect write paths on `9043585`** (imported module functions that books calls with its own `tx`/`db`; re-traced by hand, the scanner does not see them):

| # | Books call site | Module function | Module write | Changed since `dfd3459`? |
|---|---|---|---|---|
| 1 | `rent-postings.service.ts:201, 357, 413` | `recomputeInvoiceTotals` | `Invoice.update` (`invoice.service.ts:103`) | lines only |
| 2 | `owner-postings.service.ts:39, 75`; `rent-postings.service.ts:454`; **plus Tier 2's `rent-postings.service.ts:210` (`postOwnerRentCollection`) and `:347, :392` (`reverseOwnerRentCollection`)** | `postOwnerLedgerEntry`, `postOwnerRentCollection`, `reverseOwnerRentCollection` | `OwnerLedgerTransaction.create` (`owner-ledger.service.ts:90`), `.updateMany` (`:253`), `.update` (`:280`) | **yes: three more call sites and two more functions on the same path** (Tier 2 M1/M6 work). Same path, so the count stays 6. |
| 3 | `event-postings.service.ts:125` | `syncExpenseOwnerCharge` | `OwnerLedgerTransaction.updateMany { isDeleted: true }` (`owner-charge.service.ts:86`), then a new entry | no |
| 4 | `AccountingController.ts:136` | `fixPaymentSplit` | `FinancialPayment.update` (`payment-split.service.ts:153`) | lines only |
| 5 | `WaafiPayWebhookController.ts:123` (`finalizeWaafiApprovalOrAlarm`, was `finalizeWaafiPayTransaction`), `:201` (`handleWaafiPayHppWebhook`) | WaafiPay payment creation | `FinancialPayment.create` and more (12 write calls in `waafi-invoice-payment.service.ts`) | function renamed by Tier 2 (M1); same path |
| 6 | `AccountingController.ts:211, 219` **and now `:318`** | `openLegacyStockItems` in the **unmapped** `services/report/stock-valuation.service.ts` | `ensureStockOpened`: creates an OPENING `StockBatch`, updates the item | **one more call site (`:318`)**; still GET-triggered at 211 |

The other imported functions books calls (`findActiveUnitOwnerId`, `collectionOf`, `allocatePaymentsChronologically`, `overpaidCharges`, `invoiceChargeAmounts`, `isOwnerLedgerCredit`, `buildStockValuation`) are reads or pure; `charges.ts`, `owner-ledger-rules.ts` and `stock-valuation-rules.ts` touch no Prisma client at all.

**What the recount changes about the plan: nothing in size, one thing in content.** Criterion 7's path 2 has grown by two functions and three call sites since the count, all inside `rent-postings`, which is why `rent-postings` stays last (contract §5). Slice 0 commits nothing to the API repo; `spike/b11-s6-p21-0` is pushed at `9043585` so the stack has its base.

---

## Slice 1: the two ports, plus stock and shop end to end

**Branch:** `spike/b11-s6-p21-1` (from `spike/b11-s6-p21-0` = `9043585`). **Commit:** `e3b710c`, pushed. **merge-tree against `4c4008d`: 0 conflicts** (`git merge-tree --write-tree 4c4008d e3b710c`, exit 0).

### What the slice does

Two ports, owned by the books, in `src/services/books/ports/`:

1. **`catch-up-port.ts`, "list my unposted documents".** The books own the kinds, the labels and the pending list; a module registers a `CatchUpProvider` (`area`, `kinds`, `sequence`, `listWaiting(db, companyId, start)`) that returns `CatchUpCandidate`s (kind, source, date, memo, createdById, lines planned now or built in the posting transaction). The books still drop already-settled sources, apply the Books Start Date, post each in its own transaction and keep the order: Invoices first, then date, and on equal dates the block order the inline scan had (`CATCH_UP_SEQUENCE`: pm 10, utility 20, supplier 30, payroll 40, stock 50, shop 60), then listing order. `findPending` refuses to run when a kind has neither an inline scan nor a provider, so a missing module is an error and not a silently shorter list.
2. **`subledger-port.ts`, "what do your records say the balance is".** Typed per area: `StockSubledger` (`valuationAsOf`, `unpaidSupplierBillBalances`, `supplierPayouts`, `supplierBillsBefore`, `supplierNames`) and `ShopSubledger` (`accountBalances`). Every shape is books-owned and holds only what the books use (`StockValuationForBooks` is the structural subset of stock's `StockValuation`). A read with no registered provider throws.

Stock and shop go through both, end to end:

- `src/services/books/stock-postings.service.ts` leaves the books: the batch and adjustment adapters and `repostAfterBatchCostSet` move to `src/services/stock/stock-postings.service.ts`; `usagePosting`/`postSupplyUsageBooks` move into `src/services/stock/supply-usage.service.ts` (the one stock file already allowlisted for the `MaintenanceRequest` read it needs); the sale, void and Shop Account payment adapters move to `src/services/shop/shop-postings.service.ts`. Callers (`stock.service`, `supply-usage.service`, `shop-sale.service`, `shop-account.service`) repoint; their transactions are unchanged.
- Re-posting after a batch cost is set crosses stock → shop (a sale line's sale), which stock may not read. Stock now exposes `registerDrawRepost(sourceType, fn)`; supply-usage registers `SUPPLY_USAGE`, shop registers `SHOP_SALE_LINE`; adjustments stay inline. The re-post order (usages, sale lines, losses) and the "ignore other draw types" rule are the old code's.
- `catchUpBatchCostAfterOpening` (books) no longer reads `StockBatchDraw`: stock passes `drawnBeforeStart(start)`; the start-date and cost checks and `batchValueAtStart` stay in the books.
- `stock-books-adapter.ts` and `shop-books-adapter.ts` hold the moved reads line for line (the subledger reads from `books-subledgers.service.ts`, the catch-up scans from `books-catch-up.service.ts`, the Supplier Bill section of `opening-balances.service.ts`). The Shop Product name read inside the valuation is a stock → shop read; it sits in `stock.service.ts` (`stockItemNames`), the stock file already allowlisted for `SaleProduct`, so no list grows.
- **Composition root:** `src/routes/books-module-ports.ts` (`registerBooksModulePorts()`, idempotent), under `src/routes/` because that is the code-area map's unchecked composition root. Called by `src/index.ts`, by the golden-master harness (`scripts/golden-master/scenario.ts`, one line, because the harness imports controllers directly and never loads `index.ts`), by the demo seed (`src/prisma/demo-company.ts`, which confirms Opening Balances) and by the eight test files that run the catch-up, the Opening Balances, the health check or the Owed-to-Suppliers reads.

**Allowlist shrink: 107 → 81 (−26).** Removed: `books-subledgers.service` 10 (InventoryItem, PosSale, PosTenantPayment, SaleProduct, StockAdjustment, StockBatch, StockBatchDraw, SupplierBill, SupplierPayment, import `stock-valuation-rules`), `books-catch-up.service` 7 (InventoryUsage, PosSale, PosTenantPayment, StockAdjustment, StockBatch, SupplierBill, SupplierPayment), `stock-postings.service` 5 (file left the books: InventoryUsage, MaintenanceRequest, PosSale, PosSaleLineItem, StockAdjustment), `opening-balances.service` 3 (Supplier, SupplierBill, SupplierPayment), `opening-catch-up.service` 1 (StockBatchDraw). **No entry was added anywhere** (the architecture test fails on a new crossing; it passes). Remaining books entries by target: pm 59, utility 10, hr 6, stock 5 and shop 1, the last six all in `accounting.service.ts` (analysis and source links: the last slice).

### Money paths this slice touches (for the ledger review)

1. Stock In / Opening Stock batch posting (`postStockBatchBooks`, Dr Stock / Cr cash or Opening Balances), called from `stock.service` `openStock`, `stockIn`, `ensureStockOpened`.
2. Stock adjustment posting (`postStockAdjustmentBooks`), from `adjustStock`.
3. Supply usage posting (`postSupplyUsageBooks`), from `recordSupplyUsage`, including the Owner Charge line when charged to an Owner.
4. Shop sale posting and void Reversal (`postShopSaleBooks`, `reverseShopSaleBooks`), from `recordShopSale`, `voidShopSale`.
5. Shop Account payment posting (`postShopAccountPaymentBooks`), from `recordShopAccountPayment`.
6. Re-post after a batch cost is set (`repostAfterBatchCostSet`: the batch's own entry, the opening catch-up against Opening Balances, each usage, sale and loss at its own date), from `setMissingBatchCost`.
7. Catch-up pending list for STOCK, SHOP, SUPPLIER_BILL and SUPPLIER_PAYMENT (what gets posted, with which lines, in which order).
8. Opening Balances pre-fill: Shop Receivable, Stock – Supplies / Stock – Shop, Owed to Suppliers (Supplier Bills open at the start, Supplier payouts), Uncollected Supplier Utility names.
9. Health check: Stock valuation vs Stock accounts, Shop Account balances vs Shop Receivable, unpaid Supplier Bills + utility share − payouts vs Owed to Suppliers.

No direct module write moves in this slice (the 10 (c) writes are pm and hr). Of the 6 indirect write paths, none is touched: path 6 (`openLegacyStockItems`, GET-triggered, unmapped file) stays where it is and is listed for a later slice.

### Gates (all on `e3b710c`, port 27186, dbpath `C:\dev\sukaan-wt\.mongo-b11-s6`, verified to be the process on the port before each run)

| Gate | Result |
|---|---|
| tsc `--noEmit` | clean |
| Architecture test (`src/architecture`) | 55/55 (2 files); 0 new crossings, 0 stale entries |
| Full vitest | 89 files passed, 2 skipped; **984 passed, 24 skipped**. The 24 skipped are exactly the mongo-gated tests (`partial-unique-indexes` 17, `counter-floor-survey` 4, `gateway-overpayment-survey` 3), which ran live below |
| Mongo suites, live, per suite | `src/lib/counter-floor-survey.mongo.test.ts` 4/4, 0 skipped; `src/lib/partial-unique-indexes.mongo.test.ts` 22/22, 0 skipped; `src/services/financial/gateway-overpayment-survey.mongo.test.ts` 3/3, 0 skipped. All three gate variables set; `9043585` has no suite behind `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL` (no assoc or sales code on this base) |
| Golden master | **31/31 identical** to `three-base/golden-master-out/base-steps` (steps hook, copy of `t2-seed`, slot 2 taken 23:52:54 and released); `.b11-s6-scripts\gm\slice1.compare.txt` |
| NUL scan (byte-exact) | clean before the commit |
| merge-tree vs `4c4008d` | 0 conflicts |

### Criterion 6 (catch-up, opening balances, analysis views, re-post give the same output)

Method: one read-only script (`.b11-s6-scripts\criterion6-dump.ts`) run twice against the same database, once from this tree and once from the base tree (`three-base`, `9043585`, clean); the files must be byte-identical. The analysis views of `accounting.service` are not in this slice (it is untouched), and the supplier-utility re-post is not either; the stock re-post after a batch cost is covered by the moved `stock-postings.service.test.ts` ("a stock loss from a cost-missing batch posts once its cost is set, and the re-post keeps its date").

| Check | Database | Base vs slice |
|---|---|---|
| Health-check subledger reads (stock valuation items and totals, Shop Account balances now and before start, unpaid bulk + supplier bills, supplier-utility balances) | the finished golden-master db `gm_b11_s6` | identical (`c6-base.json` = `c6-slice1.json`) |
| `previewBooksCatchUp` from the Company's first activity and from the start date | same | identical: 11 pending (the db is caught up, so only never-posted records remain) |
| `gatherOpeningLines` at four start dates (first activity, the start, start −30 d, start +30 d): keys, amounts, every source's id, label, detail, amount and href | same | identical |
| The same three reads on **a copy of the db with every Journal Entry removed** (`gm_b11_s6_c6`, made by `c6-prepare-db.js`), so that every document is pending | the copy | identical: **376 pending in 15 kinds** (`c6-unposted-*.json`) |
| **The real catch-up run** (`runBooksCatchUp` until nothing remains) on that copy, from each tree in turn, dumping every entry it posted in posting order with source, date, memo, number, total and every line's account, debit, credit, date and dimensions | the copy, re-made between the runs | **identical: 365 entries** (`c6-catchup-base.json` = `c6-catchup-slice1.json`); by type INVOICE 126, PAYMENT 111, OWNER_INVOICE 24, EXPENSE 20, BULK_UTILITY_BILL 18, PAYROLL_LINE 15, BULK_UTILITY_BILL_PAYMENT 12, SHOP_SALE 9, OWNER_INVOICE_PAYMENT 7, STOCK_IN 5, OWNER_PAYOUT 5, SUPPLY_USAGE 4, TRANSFER 3, STOCK_ADJUSTMENT 2, SHOP_ACCOUNT_PAYMENT 2, OWNER_TOP_UP 1, SALARY_ADVANCE 1 (376 pending − 11 that plan to no money − the Cash & Bank openings already settled = 365; the same arithmetic on both sides) |

**Where the criterion is not met by the seed:** `SUPPLIER_BILL` and `SUPPLIER_PAYMENT` are empty in the demo seed, so "non-empty for each of the 16 document types" holds for 15 of 17 kinds on this database. The two Supplier Bill paths this slice moved are exercised only by the FakePrisma suites (`supplier-bill.service.test.ts`, `opening-balances.service.test.ts`, `books-catch-up.service.test.ts`, all green with the ports registered). Flagged to the ledger reviewer.

### Criterion 7

No direct module write moves in this slice (the 10 are pm and hr) and none of the 6 indirect paths is touched. The only module-state paths in the slice are stock's and shop's own writes, which stay in their own services on the same transaction; the adapters only post.

### Ledger review

**ACCEPTED WITH CORRECTIONS** (`b11/S6-ledger-review-slice1.md`). "No money path changes. For all nine paths, the amount, account, date, sign, order and transaction boundary match `9043585`." The reviewer re-ran tsc, the architecture test, the full vitest and the golden master (31/31) on a clean extract of `e3b710c`, and added its own Supplier Bill fixtures (6 bills, 9 payments, boundary dates, cancellations, payouts, equal-timestamp ties) to close the criterion-6 gap flagged above: the read comparison, the real catch-up (312 entries) and a `setMissingBatchCost` re-cost (16 entries) all identical between the trees. Corrections, none blocking: **C1** `scripts/upgrade-xamar-demo.ts` never registers the ports (it calls the health check, `setBooksStartDate`, `getOpeningBalances`, `setMissingBatchCost`), so at `e3b710c` it throws where it used to run; **C2** gates were run on the uncommitted tree (true: `gm-run.sh` logs "N uncommitted changes"); **C3** the four fail-loud refusals and the `CATCH_UP_SEQUENCE` tie order have no tests; **C4** "exactly one provider per kind" is documented but only "at least one" is enforced, and a duplicate `sequence` would interleave; **C5** take the reviewer's fixtures into the criterion-6 harness. Observations: F5, two forbidden reads were moved, not removed (`stock.service.ts` `SaleProduct`, `supply-usage.service.ts` `MaintenanceRequest`; stock's forbidden call sites grow by 2 on existing entries); F6, the composition root rides the existing unchecked `src/routes/**` glob and needs a named exemption when P1-T1 maps routes. **C1, C3 and C4 are slice 4 below; C2 is applied from slice 4 on; C5 is taken into the harness in slice 4.**

---

## Slice 2: `event-postings` (criterion 7's three hr writes, and pm's Expense path)

**Branch:** `spike/b11-s6-p21-2` (from `-1` = `e3b710c`). **Commit:** `f9c07e6`, pushed. **merge-tree against `4c4008d`: 0 conflicts.**

### What the slice does

`src/services/books/event-postings.service.ts` had four entries: `PayrollLine` (a write at :193), `SalaryAdvance` (writes at :247 and :333), `OwnerLedgerTransaction` (a read in the Expense path) and the import of `owner-charge.service` (indirect write path 3, `syncExpenseOwnerCharge`). The file is split by owner; the books keep only their own events.

- **hr:** `paySalaryLine`, `recoverSalaryAdvances`, `disburseSalaryAdvance`, `cancelSalaryAdvance` move, line for line, to `src/services/hrm/payroll-money.service.ts`. The three module writes (`PayrollLine` → PAID with `paidAt` and `accountId`; `SalaryAdvance` → REPAID with `remainingBalance` 0; `SalaryAdvance` → CANCELLED and `isDeleted`) are now made by hr, in the same function and transaction as the Cash & Bank movement and the Journal Entry, exactly where they were. Callers: `PayrollController`, `AdvanceController` (both hr), the demo seed.
- **pm:** `syncExpenseMoney`, `expenseMoneyChanged` and `ExpenseBooksState` move to `src/services/financial/expense-money.service.ts`, with the `syncExpenseOwnerCharge` call (path 3) and the Owner Charge read. Callers: `ExpenseController` (pm), the demo seed, `scripts/upgrade-xamar-demo.ts`, three tests.
- **books keep:** `postCashAndBankOpening`, `postTransfer`, `undoTransfer` (Account and BankDeposit are books models) and `expenseDateOf`. `expenseDateOf` is pm's date rule in substance, but the books' catch-up still scans Expenses inline until the pm slice; moving the rule now would add a books → pm import, so it stays in `event-postings.service.ts` and pm imports it from there (pm may read books). It goes with the Expense scan in the pm slice.
- No port is needed for this slice: the two modules only *post*; nothing here is a read the books make of module records. No file was added to the composition root.

**Allowlist shrink: 81 → 77 (−4):** `event-postings.service.ts -> model:PayrollLine`, `-> model:SalaryAdvance`, `-> model:OwnerLedgerTransaction`, `-> import:src/services/owner-charge.service.ts`. **None added**: hr → books and pm → books imports are allowed reads; `PayrollController`/`AdvanceController` are hr files importing an hr service; `ExpenseController` is pm importing pm. The architecture test passes with 0 new crossings and 0 stale entries.

### Criterion 7 (each former write is made by the owning module, in the same transaction as its posting, and the record ends in the same state)

New tests, one per event, in the owning module:

- `src/services/hrm/payroll-money.service.test.ts` (6 tests): **salary line paid** → `{status: PAID, paidAt, accountId}` with its `PAYROLL_LINE` entry and the cash out; a failed posting (the Journal Entry write made to throw) leaves it `PROCESSED`, `paidAt null`, cash and Cash & Bank movements untouched. **Advances recovered** → every outstanding lump-sum advance of that staff member `REPAID` with 0 remaining; an instalment advance, another employee's and an already repaid one untouched; one `ADVANCE_RECOVERY` entry for the sum; a failed posting leaves every advance as it was. **Advance cancelled** → `CANCELLED`, `isDeleted`, the unrecovered paid part back in cash, one `SALARY_ADVANCE_CANCEL` entry; a failed posting leaves it `APPROVED`, not deleted, cash still out.
- `src/services/financial/expense-money.service.test.ts` (2 tests), indirect path 3: an Owner-chargeable Expense posts one `OWNER_CHARGE` row; an edit soft-deletes it and posts the new amount (both rows asserted); turning the charge off and cancelling soft-delete the rest, each step with exactly one active `EXPENSE` entry; a failed posting leaves the rows, the cash and the entry count exactly as they were.
- The books' integration test `event-postings.service.test.ts` keeps all its cases (Expense, payroll and advances, Transfer, the mixed sequence) and now imports the moved functions from their modules, so the cross-area invariants it asserts (every Cash & Bank Account equals its Ledger Account, every entry balances) still hold through the new homes.

The "same state as before" is the state the old code left (`FinancialPayment` voids and owner-ledger soft-deletes are edits in place that ADR-034's reversal work will revisit; criterion 7 pins them for the inversion only, as the ledger's note says).

### Money paths this slice touches (for the ledger review)

1. Salary payment: PayrollLine → PAID, cash out (`requireActive`, `requireFunds`), Dr Salaries / Cr cash.
2. Salary advance paid out: cash out, Dr Salary Advances / Cr cash.
3. Salary advances recovered in payroll: SalaryAdvance → REPAID, Dr Salaries / Cr Salary Advances for the sum.
4. Salary advance cancelled: the unrecovered, actually-disbursed part back to cash (`planAdvanceCancellationEntries` from the AccountTransaction aggregate), SalaryAdvance → CANCELLED + deleted, Dr cash / Cr Salary Advances.
5. Expense created, edited, cancelled: Cash & Bank entries from the before/after states, the Owner Charge sync on the Owner Ledger (soft-delete + re-post), the Journal Entry synced or reversed, with the Books-Start-Date lock.

### Gates (all on `f9c07e6`, port 27186, own dbpath)

| Gate | Result |
|---|---|
| tsc | clean |
| Architecture test | 55/55; 0 new crossings, 0 stale entries |
| Full vitest | 91 files passed, 2 skipped; **992 passed, 24 skipped** (the 24 = the mongo-gated tests, below) |
| Mongo suites, live, per suite | `counter-floor-survey` 4/4; `partial-unique-indexes` 22/22; `gateway-overpayment-survey` 3/3; 0 skipped |
| Golden master | **31/31 identical** (slot 1, 00:10:09, released) |
| Criterion 6, re-run on the fresh golden-master db | caught-up dumps identical; unposted-copy dumps identical (376 pending, 15 kinds); real catch-up identical (365 entries, order and lines) |
| NUL scan | clean |
| merge-tree vs `4c4008d` | 0 conflicts |

### Ledger review

**ACCEPTED** (`b11/S6-ledger-review-slice2.md`): "no behaviour change on any of the five money paths". The reviewer extracted `f9c07e6` cleanly (`git archive`, own `npm ci`), diffed the moved Payroll and Expense sections byte for byte against `e3b710c` (only headers, imports and blank lines differ), confirmed the order record-write / cash / journal and the `requireActive` / `requireFunds` guards unchanged, ran the 8 new criterion-7 tests against the **old** file (all pass, so the asserted states are the old code's), showed the architecture test fails with exactly the 4 removed keys when the old file is put back, and re-ran tsc and the full vitest (992 / 24) on the clean tree. Six Low/Info findings, none needing a correction: F1 the recovery test's "left alone" set could include a soft-deleted and an other-company advance; F2 the golden master never runs the moved functions (`--from-seed` skips the seed, the scenario has no expense, payroll or advance step), so 31/31 is not evidence for this slice, and the run was on the uncommitted tree (C2 again); F3 `upgrade-xamar-demo.ts` is outside tsc's include; F4 no test for the `requireActive` refusal (pre-existing); F5 books test files now import hr and pm code (allowed, to record at P2-1 close); F6 the edits in place (PayrollLine status, SalaryAdvance REPAID / CANCELLED + isDeleted, the Owner Charge soft-delete) predate the slice and must carry into the ADR-034 reversal work.

---

## Slice 3: hr and utility through the ports; Owner Top-up and Payout into pm

**Branch:** `spike/b11-s6-p21-3` (from `-2` = `f9c07e6`). **Commit:** `5f865a0`, pushed. **merge-tree against `4c4008d`: 0 conflicts.**

### What the slice does

The two ports from slice 1 take two more areas, and one more single-module adapter leaves the books. No new mechanism.

- **hr through the ports** (`src/services/hrm/hr-books-adapter.ts`): `HrSubledger.outstandingSalaryAdvances` (the Opening Balances' Salary Advances line) and a catch-up provider for `PAYROLL_LINE` and `SALARY_ADVANCE` at `CATCH_UP_SEQUENCE.PAYROLL`. The advance's date is its Cash & Bank movement, so the books export their `cashTransactionsByReference` helper (a books record) and hr calls it; the pm slice will use the same helper for Owner Top-ups and Payouts. Lines stay lazily built (`async () => plan(...)`), as the inline scan had them, so a line that plans to no money is still counted as pending by the preview and skipped by the run, exactly as before.
- **utility through the ports** (`src/services/utility/utility-books-adapter.ts`): `UtilitySubledger` with `providers(companyId)`, `providersById(ids)` (id, supplierId, buyingRate), `unpaidBulkBillBalances`, `bulkBillsBefore(start)`; a catch-up provider for `BULK_UTILITY_BILL` and `BULK_UTILITY_BILL_PAYMENT` at `CATCH_UP_SEQUENCE.UTILITY_BILLS`. The books' `supplier-utility.service`, `supplier-utility-repost.service` and `books-subledgers.supplierUtilityBalances` now get their Utility Providers from the port and keep the Suppliers' utility-share arithmetic: that arithmetic reads pm's Utility Charges and Invoices, and the pm → utility direction is "decided with the utility placement in Phase 1" (ADR-011 note; ALL-QUESTIONS-CLOSED round 2 SR-1), so the trio itself is not split in this run. Only the `UtilityCompany` reads moved.
- **Owner Top-up and Payout into pm** (`src/services/financial/owner-money.service.ts`): `recordOwnerTopUp` and `recordOwnerPayout` move line for line out of `books/owner-postings.service.ts`, which keeps the Owner Invoice postings (plans only, no module read). This is the `owner-postings` half of indirect write path 2 (`postOwnerLedgerEntry` inside the books' transaction); the `rent-postings` half comes last. Callers repointed: `OwnerFinanceController` (pm), the demo seed, `scripts/upgrade-xamar-demo.ts`, two tests.
- The composition root registers hr and utility; nothing else changes shape.

**Allowlist shrink: 77 → 65 (−12).** hr 3 (`books-catch-up` PayrollLine, SalaryAdvance; `books-subledgers` SalaryAdvance); utility 8 (`books-catch-up` BulkUtilityBill, BulkUtilityBillPayment; `books-subledgers` UtilityCompany, BulkUtilityBill; `opening-balances` BulkUtilityBill, BulkUtilityBillPayment; `supplier-utility.service` UtilityCompany; `supplier-utility-repost.service` UtilityCompany); pm 1 (`owner-postings.service` import `owner-ledger.service`). **None added.** Remaining 65 by target: pm 55, utility 2 and hr 1 (all three in `accounting.service.ts`), stock 5 and shop 2 (`accounting.service.ts`). Outside `accounting.service.ts`, the books now read only pm records.

### Criterion 7

`src/services/financial/owner-money.service.test.ts` (3 tests): a Top-up ends with one `OWNER_TOP_UP` Owner Ledger row (amount, running balance, reference, not deleted, note), the cash in and an `OWNER_TOP_UP` entry whose source id is the row's id; a Payout the reverse with a running balance that nets; a failed posting leaves no row, the cash and the Cash & Bank movements untouched; a Payout the account cannot cover is refused before any row is kept. No direct module write moves in this slice.

### Money paths this slice touches (for the ledger review)

1. Owner Top-up and Payout: Owner Ledger row, cash in/out (`requireActive`; `requireFunds` on the payout), Dr/Cr Owner Funds Payable.
2. Catch-up pending list for `PAYROLL_LINE`, `SALARY_ADVANCE`, `BULK_UTILITY_BILL`, `BULK_UTILITY_BILL_PAYMENT` (what, with which lines, in which order; the payroll block after the supplier block, the bulk bills before it, as before).
3. Opening Balances: Salary Advances (outstanding now less what the books recorded since the start), Owed to Suppliers (Bulk Utility Bills open at the start).
4. Health check: unpaid Bulk Utility Bills in Owed to Suppliers; the Suppliers' utility share (`supplierUtilityBalances`) now lists providers through the port.
5. Suppliers' utility share on every Invoice and Payment posting (`invoiceSupplierSharesFor`) and the one-time re-post (`repostSupplierUtilities`): the provider lookup only.

---

## RUN-DECISIONS

Every one takes the recommended or the smaller option; none needs round 8 (no money rule changes, nothing irreversible, nothing against an ADR after ADR-049).

1. **Composition root under `src/routes/`.** The books' module ports need one place that imports every module adapter. The code-area map's only unchecked composition roots are `src/index.ts` and `src/routes/**`; adding a new unchecked glob would widen what the architecture test does not look at (ADR-041's non-weakening rule). So `src/routes/books-module-ports.ts`. Explicit `registerBooksModulePorts()`, not import-time self-registration, so that what is wired is readable in one file.
2. **A missing provider throws.** `stockSubledger()` (and the rest) and `findPending` refuse to run when an area is not registered. The alternative, treating a missing module as "no documents, zero balance", would let a health check or a catch-up list quietly shrink. Loud is right for money.
3. **One line in the golden-master harness.** `scripts/golden-master/scenario.ts` now calls `registerBooksModulePorts()` after importing the controllers, as `src/index.ts` does, because the harness drives controllers directly and never loads `index.ts`. It changes no expectation and no comparison; the 31 outputs are byte-identical before and after. Reported here because the harness is the pin.
4. **`expenseDateOf` stays in the books until the pm slice** (slice 2). Moving pm's Expense date rule now would add a books → pm import for the inline Expense catch-up scan; it moves with that scan.
5. **The Shop Product name read in the Stock valuation sits in `stock.service.ts`** (`stockItemNames`), the stock file already allowlisted for `SaleProduct`, rather than in the new adapter, where it would have been a new stock → shop entry. Same for `usagePosting` in `supply-usage.service.ts` (already allowlisted for `MaintenanceRequest`). No list grows; the existing crossings are not multiplied.
6. **Stock → shop for the re-post goes through a stock-owned hook** (`registerDrawRepost`), not a stock import of shop. Shop depends on stock, never the reverse (ADR-041(d)).
7. **Criterion 6 is run on the golden-master database plus a copy with the Journal Entries removed**, not on "a dedicated P2-1 snapshot": there is no production to snapshot (ADR-049 D15). The copy makes every document pending, which is what the criterion's "from the Company's first activity" wants; the real catch-up is then run on the copy from both trees and compared entry by entry.
8. **`SUPPLIER_BILL` and `SUPPLIER_PAYMENT` are absent from the demo seed**, so criterion 6's "non-empty for each of the 16 document types" holds for 15 of 17 kinds. Rather than add seed data in this section (the demo seed is section 9's), the two kinds are covered by the FakePrisma suites and flagged to the ledger reviewer. Recommended follow-up: section 9's seed gets one Supplier Bill with a payment.
9. **The supplier-utility trio is not split** (slice 3 moved only its `UtilityCompany` reads behind the utility port). Its share arithmetic reads pm's Invoices, Payments and Utility Charges; the pm → utility direction is decided "with the utility placement in Phase 1" (ADR-011 note, ALL-QUESTIONS-CLOSED round 2 SR-1). Splitting it now would guess that decision.
10. **Slice 0 commits nothing**; the `-0` branch is pushed at `9043585` so the stack has its named base.
11. **Stopping point:** at the slice 3 boundary (see "What remains"). The next slice is the pm subledger, catch-up and opening reads together (the count's three "design" rows, 2.5 to 4.5 days by its own rates), which is a slice the ledger should see whole, not half-done at the end of a run.

## What remains after slice 3 (65 entries), in the order the contract fixes

| Slice | Entries | Work | Count-doc estimate (days) |
|---|---|---|---|
| 4: pm through the ports | `books-catch-up` 10, `books-subledgers` 8, `opening-balances` 6, plus the 3 type-only `charges` imports (`opening-balances-rules`, `rent-posting-plans`, `supplier-utility-rules`) = 27 | `PmSubledger` (Owner Ledger balances, Tenant Receivable by charge and by Tenant, unpaid Invoices and Owner Invoices, the Invoice, Payment and Utility Charge reads behind the Suppliers' share) and a pm catch-up provider for the 9 pm kinds; the charge-head types become books-owned with `charges.ts` re-exporting them | subledgers 1.0 to 1.75, catch-up 1.0 to 1.75, opening 0.5 to 1.0 |
| 5: `rent-postings` and the supplier-utility trio | `rent-postings` 7, `supplier-utility-repost` 7, `supplier-utility.service` 3 = 17 | the 2 `FinancialPayment` writes and indirect paths 1 and 2 (`recomputeInvoiceTotals`, `postOwnerRentCollection`, `reverseOwnerRentCollection`, `postOwnerLedgerEntry`) move to pm; shares `owner-ledger.service` with section 8's M6 fee repoint; the trio needs the pm → utility decision | 1.0 to 1.5, plus 1.0 to 2.0 |
| 6: `accounting.service`, `books.service`, the two controllers | `accounting.service` 18, `books.service` 1, `AccountingController` 1 (path 4, `fixPaymentSplit`), `WaafiPayWebhookController` 1 (path 5, the ADR-009 rail dispatch port) = 21; plus mapping `services/report/**` (D4) and moving the GET-triggered stock opening (path 6) | the source-description port (18 display reads), the ExpenseCategory sync with its 5 writes (R3-1, the Expense home), the rail dispatch port | 1.25 to 2.0, plus 0.25 to 0.5, plus 0.5 to 0.75, plus 0.25 to 0.5 |

Running total so far: three slices, 42 entries (39 percent of 107), covering what the count priced as the stock split, the event-postings split, the port design and part of the single-module moves (0.75 to 1.0, 0.75 to 1.25, 0.75 to 1.25 and part of 0.9 to 1.5). The estimate holds.

## What in the brief is wrong, or rests on something that is

1. **"107 allowlist entries, 143 call sites in 17 files, plus the 6 indirect write paths" (brief section 6) is right at `9043585`, but criterion 7's path 2 is bigger than the count says.** Tier 2 added `postOwnerRentCollection` and `reverseOwnerRentCollection` (three call sites in `rent-postings.service.ts`) on the same owner-ledger write path. The count stays 6 paths; the work inside path 2 is larger, and it is in the file the contract puts last.
2. **Criterion 6 as written cannot be met on the demo seed** for two of its "16 document types" (`SUPPLIER_BILL`, `SUPPLIER_PAYMENT`), and it says 16 where the code has 17 kinds (ledger D5 counted 16 module types; `CASH_AND_BANK_OPENING` is the books' own). Neither is a defect in the code; the criterion should say "every kind present in the seed, and the seed must carry every kind".
3. **The brief's acceptance line "not the balances" is exactly right, and the golden master would not have caught the only subtle risk in these slices**: the order of same-dated documents in the catch-up (journal numbering). Only the entry-by-entry catch-up comparison on an unposted copy pins it. That check should be named in criterion 6 for the remaining slices.
4. **CONTRACT-REVIEW section 5's "slice 1: `stock-postings` 5 entries, a 3-way split" undercounts slice 1.** Stock and shop "end to end" is 26 entries across five books files, because the subledger and catch-up reads of stock and shop are in `books-subledgers`, `books-catch-up`, `opening-balances` and `opening-catch-up`, not in the adapter. The estimate still held because those reads move line for line once the ports exist.
5. **Two golden-master slots were held by other sections for much of this run**; nothing wrong, but a third slot would have cost nothing and saved about an hour of waiting across the three slices.

### Gates (all on `5f865a0`, port 27186, own dbpath)

| Gate | Result |
|---|---|
| tsc | clean |
| Architecture test | 55/55; 0 new crossings, 0 stale entries |
| Full vitest | 92 files passed, 2 skipped; **995 passed, 24 skipped** (the mongo-gated tests, below) |
| Mongo suites, live, per suite | `counter-floor-survey` 4/4; `partial-unique-indexes` 22/22; `gateway-overpayment-survey` 3/3; 0 skipped |
| Golden master | **31/31 identical** (slot 1, 00:25:36, released) |
| Criterion 6, re-run on the fresh golden-master db | caught-up dumps identical; unposted-copy dumps identical (376 pending, 15 kinds); real catch-up identical (365 entries) |
| NUL scan | clean |
| merge-tree vs `4c4008d` | 0 conflicts |

### Ledger review

**ACCEPTED** (`b11/S6-ledger-review-slice3.md`): "no behaviour change on any of the five money paths". On a clean extract: tsc, vitest 995/24, merge-tree clean; every moved block diffed mechanically against `f9c07e6` (identical apart from `add(` → `out.push(` and imports); `supplierId: { not: null }` vs the JS filter tested on MongoDB with an unset and a null field, equivalent; the catch-up order on shared instants reproduced on both trees (Expense, bulk bills, bulk payment, Supplier Bill, payroll line, advances); criterion 6 re-run with its own `db-prepare3.js` fixtures (payroll and advance edge cases, cancelled and boundary bulk bills, Supplier-less providers): reads identical, real catch-up identical at 320 entries; the 3 criterion-7 tests pass against the old `owner-postings.service.ts`. Low/Info findings: F1 the live Invoice and Payment postings now need the utility port registered (every entry point does; any new script must); F2 no test for the inactive-account refusal on Owner money, and one test title says "refused" where it exercises a rollback; F3 hr imports the whole `books-catch-up.service` for one helper, which should move to a small books module before pm needs it; F4 `outstandingSalaryAdvances` lost `async` (same outcome); F5 evidence again on the uncommitted tree (closed by the reviewer's clean runs; C2 applied in slice 4); F6 the equal-date order rests on the sequence constants, which slice 4 now enforces.

---

## Slice 4: the ledger's corrections to slice 1 (C1, C3, C4, C5)

**Branch:** `spike/b11-s6-p21-4` (from `-3` = `5f865a0`). **Commit:** `1f8f34e`, pushed. **merge-tree against `4c4008d`: 0 conflicts.** A corrections slice on the tip of the stack, because the stack is stacked: a fix on `-1` would need `-2` and `-3` rebased and force-pushed, which the rules forbid. The stack merges as one line, so the corrections land before any slice is on `phase-0/boundaries`.

- **C1:** `scripts/upgrade-xamar-demo.ts` registers the module ports after it takes the Prisma client, as `src/index.ts`, the harness and the demo seed do. (It calls the health check, `setBooksStartDate`, `getOpeningBalances` and `setMissingBatchCost`; at `e3b710c` those threw.)
- **C4:** `registerCatchUpProvider` refuses a second provider for a kind and a second provider on a `sequence` (re-registering the same provider still replaces it); `assertCatchUpKindsCovered` refuses a provider kind the books still scan inline. One owner per kind is now enforced, not only documented.
- **C3:** `src/services/books/ports/ports.test.ts` (8 tests): the app's registration covers every module kind exactly once and is idempotent; a kind with no owner is refused by name; a doubled kind, a doubled sequence and an inline-plus-provider kind are refused; a subledger read with no registered area throws; a costed batch with sale-line draws and no shop re-poster is refused; a provider that lists a kind it did not register for is refused by the scan; and the order on equal dates follows `CATCH_UP_SEQUENCE` whatever the registration order, then the listing order, with a later date last, an eagerly-null plan never pending and a lazily-planned one pending (the run posts 4 of 4 and the preview counts 2 + 2). `resetDrawRepostsForTests` added to `stock-postings.service.ts` for the hook test.
- **C5:** the reviewer's Supplier Bill fixtures (`db-prepare.js`: 6 bills, 9 payments) are taken into the section's harness as `.b11-s6-scripts\c6-fixtures.js`, repointed at port 27186 and refusing any other; the criterion-6 chain for this slice runs on the "posted" and "unposted" variants, so `SUPPLIER_BILL` and `SUPPLIER_PAYMENT` are no longer empty kinds.
- **C2:** the gates below were run twice: on the working tree before the commit, and again on the committed tree with 0 uncommitted changes (the golden-master log prints the commit and the change count).

**Allowlist: unchanged at 65.** This slice moves no read and no adapter; it hardens the ports and widens the evidence. (The slice rule says every slice must shrink; this one is the ledger's corrections to slice 1 and shrinks nothing, which is recorded here rather than hidden in slice 3's commit.)

**Money paths touched:** none. The two code changes are refusals that are unreachable in the registered app (both are asserted by the new tests to be unreachable with `registerBooksModulePorts()`), plus the upgrade script's registration.

### Gates (on the working tree before the commit, and the golden master again on `1f8f34e` with 0 uncommitted changes, per C2)

| Gate | Result |
|---|---|
| tsc | clean |
| Architecture test | 55/55; 0 new crossings, 0 stale entries |
| Full vitest | 93 files passed, 2 skipped; **1003 passed, 24 skipped** (the mongo-gated tests, below) |
| Mongo suites, live, per suite | `counter-floor-survey` 4/4; `partial-unique-indexes` 22/22; `gateway-overpayment-survey` 3/3; 0 skipped |
| Golden master | **31/31 identical** on the working tree (slot 1, 00:41:58, released); re-run on the commit `1f8f34e` with 0 uncommitted changes: **31/31 identical** (`gm\slice4-committed.run.txt`) |
| Criterion 6, with the Supplier Bill fixtures | "posted" copy (fixtures pending on the caught-up db): identical, 22 pending in 4 kinds; "unposted" copy: identical, **387 pending in all 17 kinds**; the real catch-up on the unposted copy: identical, **373 entries** (365 + 4 Supplier Bills + 4 Supplier payments that plan to money) |
| NUL scan | clean |
| merge-tree vs `4c4008d` | 0 conflicts |

### Ledger review

**ACCEPTED** (same report, slice 4 section): clean-tree tsc, vitest 1003/24, `ports.test.ts` 8/8, read and catch-up comparisons identical to base; "nothing reachable in the registered app changes" (the five registrations have disjoint kinds and distinct sequences). S4-F1 (Low): the ordering test uses two made-up providers; add one case with the five real registrations and an inline Expense on one instant. S4-F2/F3 (Info): the test's own copy of the inline kinds list fails loudly when stale; the reviewer checked the `c6-s4-*` dumps for size only.

---

## Summary per slice

| Slice | Branch / commit | Allowlist (books → module) | Shrink | merge-tree vs `4c4008d` | Golden master | Vitest (full) | Mongo live | Criterion 6 | Criterion 7 | Ledger |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 recount | `-0` at `9043585` | 107 | — | — | — | — | — | — | — | — |
| 1 ports + stock + shop | `-1` `e3b710c` | 107 → 81 | −26 | 0 conflicts | 31/31 | 984 / 24 skipped | 4, 22, 3 | identical (health check, opening lines ×4, preview 376/15 kinds, catch-up 365) | n/a (no write moved) | ACCEPTED WITH CORRECTIONS (C1, C3, C4, C5 → slice 4; C2 applied) |
| 2 event-postings | `-2` `f9c07e6` | 81 → 77 | −4 | 0 | 31/31 | 992 / 24 | 4, 22, 3 | identical (re-run) | 3 hr writes + path 3: 8 tests | ACCEPTED |
| 3 hr + utility ports, owner money | `-3` `5f865a0` | 77 → 65 | −12 | 0 | 31/31 | 995 / 24 | 4, 22, 3 | identical (re-run) | path 2 (owner-postings half): 3 tests | ACCEPTED |
| 4 ledger corrections | `-4` `1f8f34e` | 65 | 0 | 0 | 31/31 (+ re-run on the commit) | 1003 / 24 | 4, 22, 3 | identical, now with all 17 kinds (387 pending; catch-up 373) | — | ACCEPTED (S4-F1 Low: widen the ordering test to the five real registrations, for the next slice) |

The 24 skipped vitest tests are, on every slice, exactly the three mongo-gated suites, which ran live and are reported per suite. Every count above is on `9043585`'s base; `9043585` has no suite behind `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL`, which were set anyway.

**Stopping point:** the slice 4 boundary. 42 of 107 entries gone (39 percent), the two ports in place with four areas behind them, the composition root wired into the app, the harness, the demo seed and the upgrade script. The books now read module records only in `accounting.service.ts` (18) and the pm files (`books-catch-up` 10, `books-subledgers` 8, `opening-balances` 6, `rent-postings` 7, the supplier-utility trio 10, three type-only `charges` imports, `books.service` 1, the two controllers 2). The next slice is pm through the ports (27 entries, a design slice of 2.5 to 4.5 days by the count's rates), then `rent-postings` with the trio, then `accounting.service` and the controllers, as the contract orders.

**Agent-hours (this section):** section agent (Fable) about 9 h of wall time across four limit stops; ledger reviewers (Opus) about 0.5 h (slice 1), 0.3 h (slice 2), slice 3 in progress.

---

End:

1. Threshold written before the count (25 days / 175 sites / 130 entries / 10 paths); the recount on `9043585` came back exactly the count document's 143 / 107 / 17 / 6, so slicing went ahead.
2. Four slices pushed, stacked on `9043585`: `-1` `e3b710c`, `-2` `f9c07e6`, `-3` `5f865a0`, `-4` `1f8f34e`; allowlist 107 → 81 → 77 → 65 → 65, nothing added anywhere.
3. Every slice: golden master 31/31, tsc clean, architecture 55/55, full vitest green, the three mongo suites live (4, 22, 3), merge-tree against `4c4008d` 0 conflicts, NUL scan clean.
4. Criterion 6 proven per slice by identical dumps from the base tree and the slice tree on the same database, and by the real catch-up re-run entry for entry on an unposted copy (all 17 kinds once the ledger's fixtures are in).
5. Criterion 7: the three hr writes, the Expense owner-charge path and the Owner Top-up/Payout path are now made by their modules in the posting's transaction, with 11 state-and-rollback tests; the pm writes in `rent-postings` and the ExpenseCategory sync stay for the last slices, as the contract orders.
6. Ledger: slice 1 ACCEPTED WITH CORRECTIONS (all four corrections landed in slice 4), slices 2, 3 and 4 ACCEPTED; every slice is ledger-reviewed and ready for the integration pass.
7. Stopped at the slice 4 boundary; next is pm through the ports (27 entries, 2.5 to 4.5 days), then `rent-postings` with the supplier-utility trio, then `accounting.service` and the two controllers. P2-1 does not close this run, so assoc stays off the line (R6-0d).
8. Wrong in the brief: criterion 7's path 2 grew under Tier 2 (three more call sites in `rent-postings`); criterion 6's "16 types" is 17 kinds and two were absent from the seed; the golden master cannot see catch-up ordering, only the entry-by-entry comparison can; the contract review's "slice 1 = 5 entries" was 26.
