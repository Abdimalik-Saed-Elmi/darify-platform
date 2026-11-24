# Brief 13 run 2, agent B: P2-1, the books inversion, slices 5 to 7

**Agent:** B (Fable). **Base:** `origin/phase-0/boundaries` @ `fcf7f55`. **Worktree:** `C:\dev\sukaan-wt\b13-p21`. **Scripts:** `C:\dev\sukaan-wt\.b13-p21-scripts\` (mongo port 27231 only). **Branches:** `spike/b13-p21-5`, `-6`, `-7`, stacked, each cut from the previous.

Binding texts: `RUN2-RULES.md`; `PHASE-2-prerequisites.md` P2-1 criteria 1 to 7; `BOOKS-INVERSION-count.md`; `b11/S6-report.md` (slices 0 to 4: the method, the ports, the slice order); ADR-041 (h) as amended (P2-1 is first-real-data gate 13); ADR-009; ADR-010.

---

## Slice 5 recount

### Stop threshold (written 2026-11-10, before any count was run on `fcf7f55`)

Slices 1 to 4 left **65** books -> module entries at `1f8f34e` (S6 report), in three remaining slices: pm through the ports 27, `rent-postings` plus the supplier-utility trio 17, `accounting.service` plus `books.service` plus the two controllers 21. Between `1f8f34e` and `fcf7f55` the line took the modules, the ACL, the Brief 9 integration and r7, which may have touched books files. I fix the lines now:

1. **Entries.** The recount on `fcf7f55` must give **65 entries, or fewer with every missing entry traced to a named landed commit** that removed the crossing in code (not by allowlist edit alone). Stop (report, start no slice) if it gives **more than 70**, or if any entry is present that is in neither the 65 nor an intervening commit's own addition recorded in its commit message.
2. **Sites.** The 65 entries carried 143 - (sites moved in slices 1 to 3) sites. I do not pin a site count; I pin that no site is a **new (c) write** by books into a module record beyond the 2 `FinancialPayment` writes in `rent-postings` and the 5 `ExpenseCategory` writes in `accounting.service` and `books.service`. One new write stops the run.
3. **Indirect write paths.** The 6 of the count (path 2 grown under Tier 2) and no more. A seventh stops the run.
4. **Per slice afterwards.** Stop at a slice boundary if a slice's cost exceeds 1.5x its count-document high figure, as S6 did.
5. **A recount under the lines does not shorten anything.**

The recount uses the count document's own scanner (`count-books.js`, byte for byte from `.b11-s6-scripts\`) run against `fcf7f55`, plus the allowlist regex from the count document section 4.

### Recount result (run 2026-11-10 on `fcf7f55`, the scanner read-only against `C:\dev\sukaan-wt\b12-int`)

**Under every line of the threshold. Slicing proceeds.**

| Measure | S6's close (`1f8f34e`) | At `fcf7f55` (this recount) | Threshold |
|---|---|---|---|
| Allowlist entries, books -> module or Shared Capability | 65 | **64** (pm 54, stock 5, shop 2, utility 2, hr 1) | 70 |
| Distinct file -> target pairs found by the scanner | — | **64**, the same set as the allowlist (set-equal after normalising the key format) | — |
| Production sites | — | **97** (72 reads, 7 writes, 18 imports) in 13 files | — |
| (c) writes | 7 | **7**: `accounting.service.ts` 309, 314, 357 and `books.service.ts` 275, 306 (ExpenseCategory); `rent-postings.service.ts` 406, 459 (FinancialPayment) | no new write |
| Indirect write paths | 6 | **6** (re-traced by hand in slice 6, where the `rent-postings` ones live) | 10 |
| Scanner false positives excluded | 10 | 10 (the same `read?`/`other?` property reads) | — |

**The one missing entry is traced:** `src/services/books/supplier-utility-repost.service.ts -> import:src/services/owner-charge.service.ts` was removed in code by `00e9024` (Brief 9 B1 re-review N4: "the utility re-post posts to the period's Owner"), which dropped the `owner-charge.service` import from the re-post. It is a shrink by code, not by allowlist edit. So the brief's "65 allowlist entries remain" is **64 on the line**, and the three slices are 27 + 16 + 21 (slice 6 is `rent-postings` 7, `supplier-utility-repost` 6, `supplier-utility.service` 3).

Per file (sites): `accounting.service` 32 (29 reads, 3 writes), `books.service` 6, `books-catch-up` 13 (10 reads, 3 imports), `books-subledgers` 13 (11, 2), `opening-balances` 7 (6, 1), `rent-postings` 12 (6 reads, 2 writes, 4 imports), `supplier-utility-repost` 6, `supplier-utility.service` 3, `opening-balances-rules` 1, `rent-posting-plans` 1, `supplier-utility-rules` 1, the two controllers 1 each.

Scripts: `C:\dev\sukaan-wt\.b13-p21-scripts\` (`count-books.js` byte-identical to S6's copy; `recount-raw.tsv`, `recount-real.tsv`, `scanner-pairs.txt`, `allowlist-keys.txt`).

---

## Slice 5: pm through the ports

**Branch:** `spike/b13-p21-5` (from `origin/phase-0/boundaries` = `fcf7f55`). **Commit:** `230f857`, pushed. **merge-tree against `fcf7f55`: 0 conflicts** (`git merge-tree --write-tree fcf7f55 230f857`, exit 0).

### What the slice does

The two ports from slice 1 take the last area, pm, and the books stop scanning any module record in the catch-up. No new mechanism beyond two small additions to the catch-up port (below).

- **`PmSubledger`** (`src/services/books/ports/subledger-port.ts`), with books-owned shapes `RentInvoiceForBooks` (the Invoice's charge heads already worked out by pm), `RentPaymentForBooks` (the Payment's split across the heads as pm records it: the stored split, or rent first in paid order for a legacy row; all rent when it has no Invoice), `OwnerInvoiceForBooks`, `OwnerInvoicePaymentForBooks`, `LeaseDepositSettlementForBooks`, `SupplierUtilityCollectionForBooks`. Methods: `ownerLedgerBalances`, `unpaidInvoiceBalances`, `unpaidOwnerInvoiceBalances`, `openInvoices`, `rentDocumentsAtStart(start)` (Invoices before / on or after the start, Payments before it), `ownerInvoicesBefore(start)`, `leaseDepositSettlements`, `tenantNames`, `tenantContacts`, `supplierUtilityCollections(before?)`.
- **`src/services/financial/pm-books-adapter.ts`** (pm by the code-area map's `src/services/financial/**`): every read the books made of pm records in `books-subledgers.service.ts`, `opening-balances.service.ts` and `books-catch-up.service.ts`, moved line for line, plus pm's own arithmetic on them (`invoiceChargeAmounts`, `storedPaymentCharges`, `allocatePaymentsChronologically`) applied before the records are handed over. The pm **catch-up provider** lists the 7 pm kinds (INVOICE, PAYMENT, EXPENSE, OWNER_TOP_UP, OWNER_PAYOUT, OWNER_INVOICE, OWNER_INVOICE_PAYMENT) with the same lines, memos, `createdById` and the same two warnings (refunded Payments after the start; Expenses with no Cash & Bank Account). It imports the books' plans, `invoiceOwnerForPosting`, `invoicePostedRentSide`, `invoiceSupplierSharesFor` and `paymentSupplierCollectionsFor` (pm may read books; the last two leave the books in slice 6).
- **The books keep their own records inline:** Transfers and Cash & Bank Opening Balances (`INLINE_KINDS` is now `["TRANSFER", "CASH_AND_BANK_OPENING"]`). The books keep the opening rule (`invoiceOpenAtStart`, now summing the splits pm hands over instead of allocating), the health-check arithmetic and every posting plan.
- **The charge-head vocabulary is the books' input contract** (`src/services/books/charge-heads.ts`: `CHARGE_TYPES`, `ChargeType`, `ChargeAmounts`, `UTILITY_CHARGE_TYPES`, `UtilityChargeType`, `CHARGE_LABELS`, `emptyCharges`, `sumCharges`, `totalOfCharges`, byte for byte from `charges.ts`). pm's `charges.ts` imports and re-exports them (a relative import, because `scripts/gateway-overpayment-survey.ts` loads it under plain ts-node), so every pm caller is unchanged; what stays in pm is how an Invoice's fields become charge amounts and how a Payment is split. This is what S6's closing table planned for the three type-only imports; it also frees `opening-balances-rules.ts`, which was not type-only (it called `allocatePaymentsChronologically`).
- **Two small port additions, both needed to keep the pre-inversion order on equal dates exactly:**
  1. `CatchUpCandidate.sequence?` (where the record's block sat in the scan), and `CATCH_UP_SEQUENCE` gains the pm blocks `INVOICES 10, PAYMENTS 11, EXPENSES 12, TRANSFERS 13, CASH_AND_BANK_OPENINGS 14, OWNER_MONEY 15, OWNER_INVOICES 16, OWNER_INVOICE_PAYMENTS 17` (utility 20 and the rest unchanged). Before, all nine inline blocks shared sequence 10 with one running index, so on equal dates the order was block order then listing order; pm's Transfers-and-openings neighbours are the books' own, so one provider sequence could not reproduce "Expenses, then Transfers, then Cash openings, then Owner money". With a block value per candidate the sort key (Invoices first, date, sequence, index) gives exactly the old order. Pinned by a new test (below).
  2. `listWaiting(db, companyId, start, warn)`: a provider reports the warnings the books used to collect in the scan. The four existing adapters ignore the extra parameter.
- **`expenseDateOf`** moves from the books' `event-postings.service.ts` to pm's `expense-money.service.ts` (S6 decision 4: "it goes with the Expense scan in the pm slice"). **`cashTransactionsByReference`** moves to its own books module `src/services/books/cash-transactions.ts` (slice 3 review F3); hr's adapter imports it from there.
- **Two reads the scanner never saw** are inverted as well: `opening-balances.service.ts`'s `namesOf(db, "tenant" | "employee", ...)` reached pm's Tenant and hr's Employee through a dynamic delegate (`db[model]`), which neither the count nor the architecture test counts as a site. They are now `pmSubledger().tenantNames` and `hrSubledger().employeeNames` (the one hr change in this slice: a five-line method on the hr adapter), each returning what the generic helper produced for that model (`String(displayName ?? "—")`; `String(fullName)`). `namesOf` now accepts only `"user" | "unit"` (platform, core). No allowlist entry existed for these, so the count does not move; recorded here so the reviewer sees the books read nothing of pm or hr by any route.
- The composition root registers pm (`registerPmBooksPorts()`); nothing else changes shape.

**Allowlist shrink: 64 -> 37 (-27).** Removed: `books-catch-up.service` 10 (Invoice, FinancialPayment, OwnerLedgerTransaction, Expense, OwnerInvoice, OwnerInvoiceLine, OwnerInvoicePayment; imports `charges`, `owner-charge.service`, `owner-ledger.service`), `books-subledgers.service` 8 (OwnerLedgerTransaction, Invoice, FinancialPayment, UtilityCharge, Tenant, OwnerInvoice; imports `owner-ledger-rules`, `charges`), `opening-balances.service` 6 (Invoice, FinancialPayment, OwnerInvoice, OwnerInvoicePayment, Lease; import `charges`), and the `charges` imports of `opening-balances-rules`, `rent-posting-plans`, `supplier-utility-rules` (3). **None added.** Remaining 37 by file: `accounting.service` 18, `rent-postings` 7, `supplier-utility-repost` 6, `supplier-utility.service` 3, `books.service` 1, the two controllers 2.

### Money paths this slice touches (for the ledger review)

1. Catch-up pending list for INVOICE, PAYMENT, EXPENSE, OWNER_TOP_UP, OWNER_PAYOUT, OWNER_INVOICE, OWNER_INVOICE_PAYMENT: what is listed, with which lines, in which order (now the pm provider; the two warnings).
2. Opening Balances pre-fill: Tenant Receivable (open Invoices before the start, less Payments made before the start on later Invoices), Uncollected Owner Rent, Owner Receivable, Security Deposits Held (Leases' deductions and refunds), Owner Funds Payable (Owner Ledger balances), Owed to Suppliers and Uncollected Supplier Utility (the Suppliers' share on pm's Invoices), Salary Advances (staff names only), Tenant names.
3. Health check: Owner Funds Payable vs the Owner Ledger, Tenant Receivable vs unpaid Invoices, Owner Receivable vs unpaid Owner Invoices, Owed to Suppliers (the utility-share part).
4. Tenant Receivable by charge and by Tenant (the two accounting screens that read `books-subledgers`).

No direct module write moves in this slice (the 7 are in `rent-postings`, `accounting.service` and `books.service`); none of the 6 indirect paths is touched.

### Where the arithmetic moved, and why it is the same

- `invoiceOpenAtStart` used to filter the Invoice's Payments to those before the start, sort them by `paidAt`, allocate them chronologically and sum. It now sums the per-Payment split pm hands over. pm computes that split over the same list the books allocated (the active Payments of the Invoice for the health check; the Payments before the start for the Opening Balances), sorted by `paidAt` with the same stable sort. The allocation is causal (a Payment's split depends only on the Payments sorted before it), so the split of each Payment is the same whichever of those lists it is computed in.
- `supplierUtilityBalances` is now pm's `supplierUtilityCollections` (its body moved line for line, in integer cents, divided once at the end as before) plus the stock area's payouts, merged by the books in the same Supplier order (pm's map first, then payout-only Suppliers).
- The catch-up Payment's `rentShare`, `paidNow` and owner collection are computed by the same code, now in pm.

### Gates (on the slice 5 tree, port 27231, dbpath `C:\dev\sukaan-wt\.mongo-b13-p21`, exact-dbpath check before every run; slot held 01:05 to 01:30)

| Gate | Result |
|---|---|
| tsc `--noEmit` | clean (one error on the first pass, the Shop Receivable block's tenant names still through `namesOf`; fixed, re-run clean) |
| Architecture test (`src/architecture`) | **135/135** (8 files); 0 new crossings, 0 stale entries after the 27 deletions |
| Books, pm, hr, stock, shop, utility, report, accounting-controller and PM-route suites | 68 files passed, 1 skipped (the gateway survey without a URL); **745 passed, 3 skipped** (`gates/s5.suites.txt`), the new order pin and the updated rules test among them |
| Golden master | **31/31 identical** to `three-base/golden-master-out/base-steps`, combined hook `scripts/phase0-through-step9-with-8.ts`, manifest `1807cdad82e4df41...` (the integration's), leak check clean, refused outbound calls 0 (`gm/s5.compare.txt`, `gm/s5.log`). The health check, trial balance and owner statements are among the 31, so the subledger path is pinned here |
| Mongo suites, live, per suite (passed/failed/skipped) | assoc-statements-fund 11/0/0; association 4/0/0; levy-payments 2/0/0; levy-run-cancel-race 2/0/0; levy-run 7/0/0; unit-handover 29/0/0; hidden-traces 2/0/0; mandate 13/0/0; deal.service 4/0/0; double-sale 24/0/0; role-tables 3/0/0; company-delete 7/0/0; user-delete 2/0/0; counter-floor-survey 4/0/0; partial-unique-indexes 22/0/0; gateway-overpayment-survey 3/0/0. **16/16 files, 139/139, 0 skipped** (`gates/s5.mongo.txt`), all three gate variables set |
| Full vitest | exit 0; **152 files passed, 15 skipped; 1,640 passed, 111 skipped, 0 failed** (120 s; `gates/s5.vitest-full.txt`). 1,639 + the new ports test; the 111 skipped are the mongo suites without a URL, run live above |
| Criterion 6, reads (`criterion6-dump.ts` from the base tree `b12-int` @ `fcf7f55` and from this tree, same database) | caught-up db `gm_b13_p21`: **identical** (11 pending in 2 kinds; opening lines at 4 start dates; the health-check subledger reads). Posted variant (the ledger's 6 Supplier Bills + 9 payments pending on the caught-up db): **identical**, 22 pending in 4 kinds. Unposted variant (every Journal Entry removed): **identical**, **387 pending in all 17 kinds** |
| Criterion 6, the real catch-up (`c6-run-catchup.ts` on the unposted copy, re-prepared between the runs) | **identical: 373 entries**, in posting order with every line (INVOICE 126, PAYMENT 111, OWNER_INVOICE 24, EXPENSE 20, BULK_UTILITY_BILL 18, PAYROLL_LINE 15, BULK_UTILITY_BILL_PAYMENT 12, SHOP_SALE 9, OWNER_INVOICE_PAYMENT 7, STOCK_IN 5, OWNER_PAYOUT 5, SUPPLY_USAGE 4, SUPPLIER_BILL 4, SUPPLIER_PAYMENT 4, TRANSFER 3, STOCK_ADJUSTMENT 2, SHOP_ACCOUNT_PAYMENT 2, OWNER_TOP_UP 1, SALARY_ADVANCE 1), one round, 0 failed. The same 373 as slice 4's |
| NUL scan (byte-exact) | clean |
| Allowlist count | **37** books entries (28 model, 9 import) |
| merge-tree vs `fcf7f55` | 0 conflicts |

C2 (slice 1 review): the gates ran on the working tree before the commit; `230f857` contains exactly the 19 files that were modified or new (`git status` showed nothing else), so the committed tree is the tested tree byte for byte. The golden master is re-run on the committed stack in slice 6's slot hold.

### Criterion 7

No direct module write moves in this slice (the 7 are in `rent-postings`, `accounting.service` and `books.service`); none of the 6 indirect paths is touched. The new ports test (`ports.test.ts`, "with the app's registration, records on one instant post in the order the books scanned them before the inversion") is the pin for the one behavioural risk of the slice, the equal-date order across pm's blocks and the books' own: an Invoice, a Payment, an Expense, a Transfer, a Cash & Bank opening, an Owner Top-up, an Owner Invoice, an Owner Invoice Payment and a Bulk Utility Bill on one instant post in that order (preview 9, run 9, 0 failed).

### For the reviewer

- `pm-books-adapter.ts` is best read beside the old `books-subledgers.service.ts`, `opening-balances.service.ts` and `books-catch-up.service.ts` at `fcf7f55`: each method is one of their blocks, moved, with `invoiceChargeAmounts` / `allocatePaymentsChronologically` applied at the end instead of by the caller.
- The one judgement call is in "Where the arithmetic moved" above: pm resolves each Payment's split once per list and the books sum it; the lists and sorts are the old ones.
- `supplierUtilityBalances` now rounds pm's cents to cents again (`toCents` of a value that was `cents / 100`), which is the identity on whole cents.
- `charges.ts` imports the books with a relative path (`../books/charge-heads`), the file's own rule for the plain-ts-node survey script.

---

## Slice 6: `rent-postings` and the supplier-utility trio into pm

**Branch:** `spike/b13-p21-6` (from `-5` = `230f857`). **Commit:** `26431f7`, pushed. **merge-tree against `fcf7f55`: 0 conflicts.**

### What the slice does

Three books files leave the books whole, by `git mv`, history kept; the fourth of the trio, `supplier-utility-rules.ts` (pure, no Prisma), stays in the books with the posting plans.

- **`src/services/financial/rent-postings.service.ts`** (was `services/books/`): Invoices, Payments, refunds and cancellations, Security Deposit settlement and refund, the Brief 9 B1 handover checks. Its two `FinancialPayment` writes (void: `isDeleted`, `cancelledAt`, `cancelReason`, `cancelledById`; refund: `status REFUNDED`, `notes`) and indirect write paths 1 (`recomputeInvoiceTotals`) and 2 (`postOwnerRentCollection`, `reverseOwnerRentCollection`, `postOwnerLedgerEntry`) are pm's own calls now, in the same transaction as the posting, as they always were. Only the import paths inside the file changed (`./books.service` and friends to `@/services/books/...`). Every caller is pm (`InvoiceController`, `PaymentController`, `LeaseController`, `TenantInvoiceController`, `deposit-settlement`, `payment-allocation`, `payment-delete`, `payment-split`, `waafi-invoice-payment`, `auto-invoice`, `bulk-invoice-generate`, `invoice.service`, `utility-charge.service`, which the map puts in pm), the demo seed, the upgrade script, the golden-master faults, and tests; `assoc` and `posting-failure.service` name it in comments only.
- **`src/services/financial/supplier-utility.service.ts`** and **`supplier-utility-repost.service.ts`** (was `services/books/`): the Suppliers' share of an Invoice's Utility Charges, what a Payment collects of it, and the one-time re-post. They read pm's Utility Charges, Invoices, Payments and Owner Ledger rows, and the Utility Providers through the books' utility port, exactly as before. Callers: pm (`rent-postings`, `payment-split`, `pm-books-adapter`), the live handover suite, tests.
- **What stays in the books, in a new small file `src/services/books/supplier-utility-version.ts`:** `UTILITY_SUPPLIER_VERSION`, `supplierUtilityRepostDue(settings)` (the books' settings view's `repostDue`, the same expression) and `markSupplierUtilitiesStale` (writes `BooksSettings.utilitySupplierVersion`, a books field). `UtilityCompanyController` (utility area) calls the last, and utility may not read pm, so it could not follow the re-post into pm.
- **The books' background catch-up no longer imports the re-post.** The catch-up port gains `CatchUpProvider.beforeCatchUp?(db, companyId): Promise<string | null>`: re-posting a module must do before the books catch up, returning a one-line summary when it did anything. `startBackgroundCatchUp` asks each provider in sequence order and logs the summary; pm's provider runs `repostSupplierUtilities` and returns the same log line the books used to write (`Supplier utility re-post for <company>: N Invoice(s), N Payment(s), N failed`) when any count is non-zero. The order (re-post, then catch-up rounds) is unchanged; pm is the only provider with the hook.
- **Criterion 7 tests** in the moved `rent-postings.service.test.ts` (3 new, beside the existing cancel and refund cases): voided ends `{ isDeleted: true, cancelledAt, cancelReason, cancelledById }` with its Owner Ledger rows soft-deleted, its Invoice back to `paidAmount 0 / balance 500` and exactly one Reversal; a failed Reversal posting (`journalEntry` made to throw) leaves the Payment `PAID`, the Invoice paid, the Owner Ledger rows, the cash balances and the entry count exactly as they were; refunded ends `{ status: "REFUNDED", notes }` with the same reopen and reversal, and the failed-posting case leaves it `PAID`.

**Allowlist shrink: 37 -> 21 (-16).** Removed: `rent-postings.service` 7 (Invoice, FinancialPayment, OwnerLedgerTransaction; imports `charges`, `invoice.service`, `owner-charge.service`, `owner-ledger.service`), `supplier-utility-repost.service` 6 (UtilityCharge, Invoice, FinancialPayment, OwnerLedgerTransaction; imports `charges`, `owner-ledger.service`), `supplier-utility.service` 3 (UtilityCharge, FinancialPayment; import `charges`). **None added.** Remaining 21: `accounting.service` 18, `books.service` 1 (ExpenseCategory), `AccountingController` 1 (import `payment-split.service`), `WaafiPayWebhookController` 1 (import `waafi-invoice-payment.service`): slice 7.

### The decision the reviewer should look at

pm's `supplier-utility.service` reads the Utility Providers (Supplier, buying rate) through the books' `utilitySubledger()` port, as the books did since slice 3. That is a pm -> utility read in substance, made through a books-owned contract; the architecture test sees a pm -> books import and no new entry. It is the same read `UtilityChargeController` makes of `UtilityCompany` directly today (an allowlisted pm -> utility entry, ADR-011), so no direction is decided here that the code does not already take; S6 decision 9 (the trio is not split into pm and utility halves until the utility placement is decided in Phase 1) still holds, the trio moved whole. Recorded so that the Phase 1 utility placement sees it.

### Money paths this slice touches (for the ledger review)

1. Invoice issue, edit, cancel (`syncInvoiceBooks`, `syncInvoiceBooksNow`), with the Suppliers' utility share and the handover Owner rule.
2. Payment recorded (`recordPaymentInBooks`: Invoice totals, Owner rent collection, the Supplier collections, the Journal Entry; the overpayment and handover refusals), voided (`cancelPaymentInBooks`), refunded (`refundPaymentInBooks`, with the kept part as Other Income).
3. Security Deposit settlement and refund.
4. The one-time Supplier-utility re-post and the per-Invoice `repostInvoicePayments` (also called by the split correction).
5. The books' background catch-up's first step (now the port hook).

Every function body is unchanged; the diff of each moved file against `230f857` is imports only (`git diff -M` shows the renames with the import hunks).

### Gates (on the slice 6 tree, port 27231, own dbpath; slot held 02:16 to 02:27)

| Gate | Result |
|---|---|
| tsc `--noEmit` | clean |
| Architecture test | **135/135**; 0 new crossings, 0 stale entries after the 16 deletions |
| Books, pm, hr, utility, stock, shop, report, the accounting / financial / utility / lease / tenant controllers and the PM-route suite | 70 files passed, 1 skipped; **760 passed, 3 skipped** (`gates/s6.suites.txt`), the three criterion-7 cases among them |
| Golden master | **31/31 identical**, combined hook, manifest `1807cdad82e4df41...` (`gm/s6.compare.txt`). This run is also slice 5's C2 re-run: the tree is `230f857` plus slice 6's moves, with every slice 5 file committed |
| Mongo suites, live, per suite | the same 16 suites with the same counts as slice 5 (association 4, assoc-statements-fund 11, levy-payments 2, levy-run 7, levy-run-cancel-race 2, unit-handover 29, hidden-traces 2, mandate 13, deal.service 4, double-sale 24, role-tables 3, company-delete 7, user-delete 2, counter-floor-survey 4, partial-unique-indexes 22, gateway-overpayment-survey 3): **16/16 files, 139/139, 0 skipped** (`gates/s6.mongo.txt`). `unit-handover.mongo` runs N4's re-post and D7's catch-up live through the moved code |
| Full vitest | exit 0; **152 files passed, 15 skipped; 1,643 passed, 111 skipped, 0 failed** (`gates/s6.vitest-full.txt`): 1,640 + the three criterion-7 tests |
| Criterion 6, reads | caught-up db: **identical** (11 pending in 2 kinds); unposted variant: **identical** (387 pending in 17 kinds) |
| Criterion 6, the real catch-up on the unposted copy | **identical: 373 entries**, same types, order and lines as slice 5 |
| **Criterion 6, the Supplier-utility re-post** (`c6-run-repost.ts`: `utilitySupplierVersion` reset to 0, `repostSupplierUtilities` run, every entry dumped in creation order with its lines; base tree vs this tree, the copy re-made between) | on the posted copy: **identical** (382 entries before and after, 0 Invoices / 0 Payments re-posted, version stamped 1: the entries already hold the share); on the unposted copy, where it must post: **identical, 85 Invoices and 73 Payments posted, 158 entries**, 0 failed, version 1 |
| NUL scan | clean |
| Allowlist count | **21** books entries (19 model, 2 import) |
| merge-tree vs `fcf7f55` | 0 conflicts |

### Criterion 7

The two `FinancialPayment` writes (void at the old `rent-postings.service.ts:406`, refund at `:459`) and indirect paths 1 and 2 are made by pm, in the Payment's transaction, by the same lines of code. Three tests (`src/services/financial/rent-postings.service.test.ts`, "criterion 7 (P2-1 slice 6)") pin the record's end state and the rollback; they pass against the moved file, whose body is the old one, so the asserted states are the old code's. Path 2's `rent-postings` half (`postOwnerRentCollection`, `reverseOwnerRentCollection`, `postOwnerLedgerEntry` in `postDepositSettlement`) is covered by the same tests' Owner Ledger assertions and by the existing "record + cash + Owner Ledger + invoice + journal roll back together".

---

## Slice 7a: the source-description port (ordered by the coordinator after slices 5 and 6; needs no ruling)

**Branch:** `spike/b13-p21-7a` (from `-6` = `26431f7`). **Commits:** `6ebe4a3` (the slice), then `c89e6d1` (review F1), both pushed. **merge-tree against `fcf7f55`: 0 conflicts.** **Ledger review of 7a:** ACCEPTED WITH FINDINGS (`docs/briefs/b13/run2-p21-7a-ledger-review.md`; 2 Low, 4 Info). **F1 closed in `c89e6d1`:** `DESCRIBED_SOURCE_TYPES` lists the 16 types (pm 8, hr 2, stock 4, shop 1, utility 1); registration refuses a type outside it; `assertSourceTypesDescribed` refuses to describe anything while a listed type has no describer, naming it, and `describeSources` runs it first; tests cover `DEPOSIT_SETTLEMENT` unregistered (check and lookup both refuse), a type outside the list, and the app's registration covering every type exactly once. Gates on `c89e6d1`: tsc clean; architecture + ports + the touched suites 13 files, 186/186; NUL clean; no mongo slot taken, the c6 dump and the moved reads untouched. **F2 (companyId on the describer reads) is left for slice 7**, as instructed.

**Criterion 5 (non-author, `docs/briefs/b13/run2-p21-criterion5.md`): PARTIAL, then closed by behaviour pins (tests only), one more commit on `spike/b13-p21-7a`.** Two new test files: `src/services/financial/pm-books-adapter.test.ts` (E3a allocation accumulates the earlier splits, directly and through the port; E4a deleted/refunded/cancelled left out; E4b `lt` at the exact start instant; E9a `charge-heads.ts` and `charges.ts` round 0.126 to 0.13 alike; E9b 3 x 0.015 sums to 0.06 cent by cent, not 0.05) and `src/services/books/ports/source-port.describers.test.ts` (A1 with a Payment referenced only as `PAYMENT_REFUND_KEPT`, A2 a two-Tenant Lease, A3, A4, A5, A6 with a Tenant whose login phone and profile phone differ and one with a blank name, A8, A9, utility). E5 is the S6-F1 test already on the branch. Each of the 14 edits re-applied to the tip fails the named test (`.b13-p21-scripts/c5-edits.sh`, `gates/c5-tip.txt`; A1 needed the fixture above, its first fixture also asked for the same Payment as `PAYMENT`). No moved code changed. Gates on the tip: tsc clean; architecture 135/135; full vitest 154 files, **1,660 passed, 0 failed**; live mongo **16/16, 139/139, 0 skipped**; NUL clean; slot held 06:59 to 07:08.

| Edit | Caught by |
|---|---|
| E3a split sum | `pm-books-adapter.test.ts` "E3a ... directly (charges.ts)" and "... through the port" |
| E4a `isDeleted: false` | "E4a: ... a deleted Payment and a refunded Payment are left out" |
| E4b `paidAt lt` | "E4b: ... a Payment at the exact start instant is not before it" |
| E5 drop `beforeCatchUp` | `supplier-utility.test.ts` "S6-F1: the books' background catch-up runs the re-post through ... beforeCatchUp" |
| E9a `round2` trunc | "E9a: ... 0.125 + 0.001 is 0.13 on both sides" |
| E9b `sumCents` | "E9b: ... 3 x 0.015 ... 0.06 ... not 0.05" |
| A1 refund-kept ids | `source-port.describers.test.ts` "pm: an Invoice, a Payment and what a refund kept name their Tenant (A1) ..." |
| A2 first Tenant | the same test (a Lease names its FIRST Tenant) |
| A3 Owner money | the same test |
| A4 usage kind | "stock: ... a Supply usage is always SUPPLY (A4)" |
| A5 supplier phone | "stock: Supplier name and phone, phone null when none (A5)" |
| A6 contactPhone | "pm: ... contactPhone is the profile's alone (A6)" |
| A8 Payroll id | "hr: a salary line and its advance recovery name the Payroll, not the line (A8)" |
| A9 shop parent | "shop: a Shop Account payment names its Tenant as the parent (A9)" | **Ledger review of slices 5 and 6:** ACCEPTED WITH FINDINGS (`docs/briefs/b13/run2-p21-ledger-review.md`; no High or Medium, three Low). S5-F1 and S6-F1 are folded into this slice's commit as the coordinator asked; S6-F2 is recorded below as a slice 7 item.

### What the slice does

- **The source-description port** (`src/services/books/ports/source-port.ts`): what a module says about the records behind its Journal Entries, for the accounting screens only (the Ledger Account history and the Journal Entry detail). Books-owned shapes: `SourceRef { type, id }` and `SourceDescription { tenantId?, parentId?, itemKind? }` (the Tenant a record is about; the record its "View" link opens from; a stock event's item kind). An area registers a `SourceDescriber { area, types, describe(db, refs) }`; one describer per `JOURNAL_SOURCE` type (a second is refused at registration), and a describer that describes a type it did not register for is refused by the lookup. `describeSources(db, refs)` hands each ref to the area that owns its type and merges. A type nobody describes gets no description (a bare link), as before for sources the books never looked up.
- **Five describers, each read moved line for line** from `accounting.service.ts`'s `lineContexts`, `sourceLinks` and `tenantOfLines`: pm (`INVOICE`, `PAYMENT`, `PAYMENT_REFUND_KEPT` -> `tenantId`; `DEPOSIT_SETTLEMENT`, `SECURITY_DEPOSIT_REFUND` -> the Lease's first `LeaseTenant`, first row kept as before; `OWNER_PAYOUT`, `OWNER_TOP_UP` -> `parentId` = the Owner; `OWNER_INVOICE_PAYMENT` -> the Owner Invoice), hr (`PAYROLL_LINE`, `ADVANCE_RECOVERY` -> the Payroll), stock (`STOCK_IN`, `STOCK_OPENING`, `STOCK_ADJUSTMENT` -> item and kind; `SUPPLY_USAGE` -> item, kind `SUPPLY`), shop (`SHOP_ACCOUNT_PAYMENT` -> the Tenant), utility (`BULK_UTILITY_BILL_PAYMENT` -> the bill). Registered inside each adapter's existing `register...BooksPorts()`, so the composition root is unchanged.
- **Party labels** through the subledger port: `StockSubledger.supplierContacts(db, ids) -> { name, phone }` (new; the books' two `prisma.supplier` reads, by id only as before), and `PmSubledger.tenantContacts` gains `contactPhone` (the profile's phone alone), because `lineContexts` named a Tenant `user.name || displayName || contactPhone || "Unnamed tenant"` while `accountParties` used `user.phone ?? contactPhone` as the detail; both expressions are kept exactly, in the books, over the port's three fields.
- **In `accounting.service.ts`:** `lineContexts`, `sourceLinks`, `tenantOfLines` and `accountParties` read the modules through `describeSources`, `supplierContacts` and `tenantContacts`; Units and Buildings (core) and Owners (platform `User`) are read as before. The returned shapes (`tenant`, `unit`, `party` texts; `source { type, id, parentId?, itemKind? }`; the parties table) are built by the same expressions. One difference in kind, not in output: the old `parentOf` and `kindOf` maps were keyed by `sourceId` alone across every source type, the port is keyed by `type:id`; they differ only if one ObjectId were shared by records of two types, which does not happen.
- **No money is read or moved** in this slice; `getFirstActivity`, `previewSystemStart` and the ExpenseCategory sync are untouched (slice 7).

**Allowlist shrink: 21 -> 12 (-9).** Removed from `accounting.service.ts`: PayrollLine, InventoryUsage, StockAdjustment, PosTenantPayment, LeaseTenant, OwnerInvoicePayment, BulkUtilityBillPayment, Supplier, Tenant. **None added.** Remaining 12: `accounting.service` 9 (Invoice, FinancialPayment, Expense, BulkUtilityBill, SupplierBill, PosSale, StockBatch, OwnerLedgerTransaction: all `getFirstActivity` / `previewSystemStart`; ExpenseCategory), `books.service` 1, the two controllers 2.

### The two ledger items folded in

- **S5-F1 (catch-up port):** a provider now declares every `CATCH_UP_SEQUENCE` value its candidates may carry (`sequences`, default `[sequence]`); registration refuses any overlap with another provider's declared values, any claim on the books' own blocks (`BOOKS_SEQUENCES` = Transfers 13, Cash & Bank openings 14), and a declaration that leaves out the provider's own `sequence`; the scan refuses a candidate in a block its provider did not declare. pm declares 10, 11, 12, 15, 16, 17; `NEXT_FREE_BELOW_UTILITY` = 18 names the next free block for a later module. Tests: the five refusals, and, with the app's registration, that a later provider on any of 10 to 12 or 15 to 17 is refused at registration.
- **S6-F1 (the re-post's new route):** `beforeCatchUp(db, companyId, run?)` carries the books' transaction runner and `startBackgroundCatchUp` accepts one (`options.run`, passed to the hook and to the catch-up rounds; production passes none, so it uses `withCashAndBankTransaction` on the global client as before). The new test in `supplier-utility.test.ts` sets `utilitySupplierVersion` to 0, calls `startBackgroundCatchUp` with the app's ports registered, waits for the job, and asserts the version is stamped 1, the Invoice re-posted (Utility Income 40 -> 7, Uncollected Supplier Utility 33) and exactly one Reversal. Dropping the hook from pm's registration, or skipping providers in the loop, fails it.

### Slice 7 item from the ledger review

- **S6-F2:** `BooksSettings.utilitySupplierVersion` has two writers in two areas (the books' `markSupplierUtilitiesStale` writes 0; pm's re-post reads it and stamps `UTILITY_SUPPLIER_VERSION`). Fix as the reviewer proposes: the books file exposes `stampSupplierUtilityVersion(db, settingsId)` beside `supplierUtilityRepostDue`, and pm calls both. Goes with slice 7's `accounting.service` work (the settings view) rather than into 7a, which touches no money path.

### Gates (on the slice 7a tree, port 27231, own dbpath; slot held 04:50 to 05:02)

| Gate | Result |
|---|---|
| tsc `--noEmit` | clean |
| Architecture test | **135/135**; 0 new crossings, 0 stale entries after the 9 deletions |
| Books, pm, hr, utility, stock, shop, report, accounting-controller and PM-route suites | 68 files passed, 1 skipped; **752 passed, 3 skipped** (`gates/s7a.suites.txt`): the describer refusal test, the two S5-F1 tests and the S6-F1 test among them |
| Golden master | **31/31 identical**, combined hook, manifest `1807cdad82e4df41...` (`gm/s7a.compare.txt`) |
| Mongo suites, live, per suite | the same 16 suites, the same counts (4, 11, 2, 7, 2, 29, 2, 13, 4, 24, 3, 7, 2, 4, 22, 3): **16/16 files, 139/139, 0 skipped** (`gates/s7a.mongo.txt`) |
| Full vitest | first run: **1 failed** (`src/routes/admin/module-switch-proof.test.ts`, "with assoc read_only ... they show it again": `ledgerHistory` false; the test's own express app never registered the books' module ports, and the history screen now names Suppliers through the stock port, which refuses unregistered). Fixed by slice 1's pattern (`registerBooksModulePorts()` at the top of the test, as the integration did for three tests). Re-run: exit 0; **152 files passed, 15 skipped; 1,647 passed, 111 skipped, 0 failed** (`gates/s7a.vitest-full.txt`): 1,643 + the four new tests |
| Criterion 6, reads (`criterion6-dump.ts`, base vs slice on `gm_b13_p21`) | **identical** (11 pending in 2 kinds; 4 opening dates; the health-check reads) |
| **Criterion 6, the accounting screens** (`c6-history-dump.ts`, new: `getLedgerAccountHistory` for every Ledger Account, with each line's `tenant`, `unit`, `party` text, `sourceType` and `source { type, id, parentId?, itemKind? }` and the parties table; `getJournalEntryDetail`'s source link for every entry; base tree vs slice on the same database) | **identical: 36 accounts, 1,744 history lines, 382 entry details** (`gates/c6-s7a-history-base.json` = `c6-s7a-history-slice.json`, 21,322 lines each). This is the proof for "source links and party names" that criterion 6 names and that no earlier slice could exercise |
| NUL scan | clean |
| Allowlist count | **12** books entries (10 model, 2 import) |
| merge-tree vs `fcf7f55` | 0 conflicts |

### Criterion 7

No write moves in this slice. The S6-F1 test is a criterion-7-style pin on slice 6's one changed money line (the re-post's route): record state (`utilitySupplierVersion` 1), entries (one Reversal, Utility Income 40 -> 7, Uncollected Supplier Utility 33) through `startBackgroundCatchUp` only.

### For the reviewer

- The one difference in kind: the old `parentOf` / `kindOf` / `bySource` maps were keyed by `sourceId` across every source type; the port is keyed by `type:id`. They differ only if one ObjectId were shared by records of two types. The history dump (1,744 lines, every `source.parentId` and `itemKind`) is identical.
- `tenantContacts` now returns three fields; `tenantReceivableByTenant` (slice 5) uses `name` and `phone` as before; `lineContexts` uses `name || contactPhone || "Unnamed tenant"`, the old expression.
- `startBackgroundCatchUp(companyId, db, { run })`: production passes no `run`, so the global `withCashAndBankTransaction` is used as before; only the S6-F1 test passes one.

---

## Slice 7: not started. The design, and the decisions it needs first

**Stopping point: the slice 7a boundary** (slice 7a, the source-description port, was taken out of slice 7 and done on the coordinator's instruction; it needed no ruling). **The four rulings are filed as R9-24 to R9-27 in `docs/questions/PHASE-0-questions-round-9.md`** (uncommitted, for the orchestrator to commit), each with options and a recommended default, each marked blocking P2-1 slice 7. What follows is the design as filed. Slice 7 is the design slice of the three (the count priced it at 1.25 to 2.0 days for `accounting.service` plus 0.25 to 0.5 for the source-description port, 0.5 to 0.75 for the rail-dispatch port and 0.25 to 0.5 for the report mapping and the stock opening), it is more than one slot hold of work with the slot waits this run had (40 to 75 minutes each), and it turns on decisions the orchestrator and the ledger should rule on before code is written, exactly as S6 stopped before its design slice. A local branch `spike/b13-p21-7` exists at `26431f7` with no commits; it is not pushed.

**The 21 entries, by what removes them:**

| Group | Entries | What it is | The design |
|---|---|---|---|
| `accounting.service` display reads: `lineContexts` (Invoice, FinancialPayment, Supplier, Tenant), `sourceLinks` (PayrollLine, StockBatch, InventoryUsage, StockAdjustment, PosTenantPayment, OwnerLedgerTransaction, OwnerInvoicePayment, BulkUtilityBillPayment), `tenantOfLines` (LeaseTenant and the two above), `accountParties` (Supplier, Tenant) | 9 removable on their own (PayrollLine, InventoryUsage, StockAdjustment, PosTenantPayment, LeaseTenant, OwnerInvoicePayment, BulkUtilityBillPayment, Supplier, Tenant); the rest share a model with the reads below | Names and links on the Ledger Account history, journal detail and party screens | **The source-description port** (P2-1's "18 display reads"): each area registers `describeSources(db, refs: { type, id }[]) -> Map<"type:id", { tenantId?, unitId?, ownerId?, href?, name?, phone? }>` in books-owned shapes; the books assemble the screens as today. No money. The one slice-7 piece that is pure move, and a candidate for a slice 7a on its own (21 -> 12) |
| `getFirstActivity` (Invoice, FinancialPayment, Expense, BulkUtilityBill, SupplierBill, PosSale, StockBatch, OwnerLedgerTransaction) and `previewSystemStart` (Invoice, FinancialPayment counts) | 8 (shared with the display reads) | The suggested Books Start Date and the "N Invoices and N Payments before it" preview | `firstActivity(db, companyId) -> { date, what }[]` per subledger; the books order the candidates by today's fixed label order before the earliest-wins reduce, so ties fall the same way; `countsBefore(start)` on the pm port |
| `getChartOfAccounts` (ExpenseCategory read), `createLedgerAccount` (1 read, 2 writes), `updateLedgerAccount` (1 write); `books.service` `linkExpenseCategory` (1 write), `ensureExpenseCategoriesLinked` (3 reads, 1 write), `resolveRef` (1 read) | 2 entries, 5 writes, 6 reads | The books keep every Expense Category pointing at an expense Ledger Account, create a category for a new expense account, rename it with the account, and resolve `category:<id>` at posting | **R3-1, the ExpenseCategory home: must be decided first** (P2-1 says so). Proposed: ExpenseCategory stays pm's. pm keeps `ledgerAccountId` in step through two pm-side listeners the books call by port (`expenseAccountCreated(name, ledgerAccountId)`, `expenseAccountRenamed`), pm owns `ensureExpenseCategoriesLinked` (calling the books' `ensureSystemLedgerAccount` / `createLedgerAccount` as it does today) and the books' `ensureChartOfAccounts` asks the pm port to run it; the Expense plan input carries `ledgerAccountId` resolved by pm instead of `expenseCategoryId` resolved by the books (`resolveRef` loses the `category:` kind). Criterion 7 test per event: category created, linked, renamed. Also removes the one unmapped books-like read `accounting-reports.service.ts:147` |
| `AccountingController -> import payment-split.service` (indirect write path 4, `fixPaymentSplit`) | 1 | Two routes under `/accounting` (`GET /split-problems`, `POST /payments/:paymentId/split`) whose handlers are pm's split correction | Move the two handlers verbatim to a pm controller (`src/controller/admin/financial/PaymentSplitController.ts`); `Accounting.Routes.ts` (the unchecked composition root) keeps the same paths and points at it. Frozen responses unchanged (ADR-018): the handler bodies do not move a byte |
| `WaafiPayWebhookController -> import waafi-invoice-payment.service` (indirect write path 5) | 1 | The books' payment rail (ADR-009) receives WaafiPay's callback, loads the `WaafiPayTransaction` and calls pm's `finalizeWaafiApprovalOrAlarm` / `handleWaafiPayHppWebhook` to record the rent Payment | **The rail-dispatch port** (`src/services/books/ports/payment-rail-port.ts`): a module registers the handler for its kind of transaction; the controller resolves the transaction and dispatches. Today there is one kind (a rent Invoice; assoc's levy gateway payments do not pass through this controller, `levy-payments.service.ts` handles its own `gatewayReference`), so the port has one registration, pm's, and the controller's behaviour is the same call through a registry. The M1 refusals (`AMOUNT_REFUSED`, terminal states) stay in the controller, which is the rail's |
| The 3 schema entries: `WaafiPayTransaction.invoice -> Invoice`, `.tenant -> Tenant`, `.financialPaymentId -> FinancialPayment` | schema, not code | The rail record points at pm's documents by relation | Criterion 1 says "made opaque or moved": drop the two `@relation`s and the `Invoice.waafiPayTransactions` / `Tenant.waafiPayTransactions` back-relations, keep the three ids as opaque references (ADR-041(e)/(g) list, with rationale). No data changes (MongoDB stores the ids). Four `include: { invoice ... }` reads in pm's `waafi-invoice-payment.service.ts` (lines 815, 833, 958, 1583) become explicit pm reads of the Invoice by id. The mirror snapshot (ADR-041(i)) shrinks by the two back-relations in the same commit, or the build fails stale |
| Indirect write path 6: `openLegacyStockItems` (AccountingController 211, 219, 318) in the unmapped `services/report/stock-valuation.service.ts`, triggered by GETs | none (unmapped) | The books' opening and valuation screens open legacy stock items (create OPENING batches) on read | Make it a stock port method (`stockSubledger().openLegacyItems`), code in a stock-mapped file, called where it is today, so the write is stock's; the GET-triggered write itself is a Phase 1 (ADR-034 class) item, not P2-1's to remove. D4: `services/report/accounting-reports.service.ts` (the health check, trial balance, P&L) is books code in an unmapped path and should be mapped to books by name under contract paragraph 1; `stock-valuation.service.ts` to stock. P1-T1 owns the general report mapping; these two lines are P2-1's criterion 1 |

**Criterion 5** (re-prove both architecture-test failure modes with fresh edits by someone other than the author) is not done by this agent for any slice and must be done at the close of P2-1 by the orchestrator or the reviewer, as ADR-041's non-weakening rule asks.

---

## Summary per slice

| Slice | Branch / commit | Allowlist (books -> module) | Shrink | merge-tree vs `fcf7f55` | Golden master | Vitest (full) | Mongo live | Criterion 6 | Criterion 7 |
|---|---|---|---|---|---|---|---|---|---|
| recount | on `fcf7f55` | 64 (the brief's 65 less one removed in code by `00e9024`) | — | — | — | — | — | — | — |
| 5 pm through the ports | `spike/b13-p21-5` `230f857` | 64 -> 37 | -27 | 0 conflicts | 31/31 | 1,640 / 111 skipped / 0 failed | 16 files, 139/139, 0 skipped | identical: reads (caught-up, posted 22/4 kinds, unposted 387/17 kinds), catch-up 373 entries | n/a (no write moved); the equal-instant order pin |
| 6 rent-postings and the trio | `spike/b13-p21-6` `26431f7` | 37 -> 21 | -16 | 0 conflicts | 31/31 | 1,643 / 111 / 0 | 16 files, 139/139, 0 skipped | identical: reads, catch-up 373, **re-post** (0 on the posted copy; 85 Invoices + 73 Payments on the unposted copy) | 2 FinancialPayment writes + paths 1 and 2 in pm, 3 state-and-rollback tests |
| 7a the source-description port (+ S5-F1, S6-F1) | `spike/b13-p21-7a` `6ebe4a3` | 21 -> 12 | -9 | 0 conflicts | 31/31 | 1,647 / 111 / 0 (after the module-switch test registered the ports) | 16 files, 139/139, 0 skipped | identical: reads; **the history and detail screens, 1,744 lines + 382 details** | n/a (no write moved); the S6-F1 re-post pin |
| 7 accounting and the controllers | not started; four rulings filed (R9-24 to R9-27) | 12 | — | — | — | — | — | — | — |

Running total: 107 -> 64 (slices 1 to 4 and `00e9024`) -> 37 -> 21 -> 12. **52 of the 64 entries this run started with are gone (81 percent); 95 of 107 overall (89 percent).** Nothing was added to any allowlist, snapshot or opaque list; `areas.ts` and `code-area-map.ts` are unchanged.

## What remains

- **Slice 7** as designed above (12 entries: `accounting.service` 9, `books.service` 1, the two controllers 2; 5 ExpenseCategory writes; indirect paths 4 to 6; the 3 schema entries), after the owner rules on R9-24 to R9-27. Plus the ledger's S6-F2 (one writer for `BooksSettings.utilitySupplierVersion`).
- **Criterion 5** for slices 5, 6 and 7a (fresh negative edits by someone other than the author; the coordinator has assigned a non-author agent for 5 and 6).
- **Ledger review** of slice 7a (Opus); slices 5 and 6 are ACCEPTED WITH FINDINGS, two of the three folded into 7a.
- The three charges-based books tests (`opening-balances-rules.test.ts`, `books-catch-up.service.test.ts`, `opening-balances.service.test.ts`) import pm's `charges.ts` for fixtures and the split helper: books tests importing module code, allowed and already recorded by S6 (F5) for the close of P2-1.

## What in the brief is wrong, or rests on something that is

1. **"65 allowlist entries remain" is 64 on `fcf7f55`.** `00e9024` (Brief 9 B1 N4) dropped `supplier-utility-repost`'s import of `owner-charge.service` in code; S6's 65 was counted at `1f8f34e`, before that landed. Slice 6 was therefore 16 entries, not 17.
2. **"Slices 1 to 4 ... 107 → 81 → 77 → 65" leaves out that slice 4 shrank nothing**; the chain is right but the fourth step was the ledger's corrections.
3. **S6's closing table called the three `charges` imports "type-only".** Two were (`rent-posting-plans`, `supplier-utility-rules`); `opening-balances-rules` called `allocatePaymentsChronologically`, which is why the opening rule's signature had to change (it now sums the splits pm hands over).
4. **"pm through the ports" in S6's plan said "a pm catch-up provider for the 9 pm kinds".** Two of the nine (TRANSFER, CASH_AND_BANK_OPENING) are books records (BankDeposit, Account) and stay inline; the provider lists seven. Keeping the pre-inversion order across that split needed the per-candidate block sequence, which nothing in the plan foresaw.
5. **The slot discipline cost more than the code.** Slice 5's code took about an hour and its gates 25 minutes; the slot waits before them took 80 minutes, and slice 6's another 45. Two agents each held the slot for 40 to 45 minutes back to back. The 60-minute guidance held, but with four agents sharing one slot a 25-minute gate batch waits an hour for its turn.

## Agent-hours

This agent (Fable): about 6.9 hours of wall time from launch to the second hand-back, of which about 4.2 hours were bounded waits for the run slot (23:45 to 01:05, 01:30 to 02:16, 02:39 to 04:50: the last because two other agents held it 02:57 to 03:56 and 03:56 to 04:50 back to back, and a minute-granular poller lost both gaps to faster ones), 48 minutes were slot holds (01:05 to 01:30, 02:16 to 02:27, 04:50 to 05:02) and the rest reading, design, code and this report. No Opus time was used by this agent; the ledger review of slices 5 and 6 was Opus, separately.

---

End:

1. Threshold written before the recount; the recount on `fcf7f55` gave 97 sites in 13 files and 64 entries, set-equal to the allowlist; the one entry short of the brief's 65 is traced to `00e9024`.
2. Slice 5 (`230f857`): pm through the ports, 64 -> 37; slice 6 (`26431f7`): `rent-postings` and the trio into pm, 37 -> 21; both pushed, stacked on `fcf7f55`, merge-tree clean, nothing added anywhere.
3. Every slice: golden master 31/31 identical; live mongo 16/16 files, 139/139, 0 skipped; full vitest 0 failed (1,640; 1,643); tsc clean; architecture 135/135; NUL scan clean.
4. Criterion 6 per slice by identical dumps from the base tree and the slice tree on the same database, the real catch-up entry for entry on the unposted copy (373), and, new in slice 6, the Supplier-utility re-post entry for entry (158 on the unposted copy).
5. Criterion 7: the two `FinancialPayment` writes and indirect paths 1 and 2 are pm's, in the posting's transaction, with three state-and-rollback tests; the ExpenseCategory writes and paths 4 to 6 are slice 7's.
6. Slice 7a (`6ebe4a3`): the source-description port, 21 -> 12, with the ledger's S5-F1 and S6-F1 folded in; the accounting screens proven identical line for line (1,744 history lines, 382 details); one test needed the slice 1 port registration.
7. Stopped at the slice 7a boundary; slice 7 is designed above and its four rulings are filed as R9-24 to R9-27 (uncommitted). Port 27231 is closed, the mongod stopped, the run slot released at 05:02:25, no slot held.

**Slot wait log.** The slice 5 code was finished at about 23:45 on 2026-11-10. The run slot (`.b13-run-slot`) was held by another agent from 23:31 to 00:14, and by another from 00:14 on; this agent's bounded waits (9, 9, 35, 35 minutes, one `mkdir` a minute) did not get it before 00:45. The node_modules copy, tsc, the architecture test, vitest and the golden master all take the slot, so nothing in slice 5 could be proven in that time.
