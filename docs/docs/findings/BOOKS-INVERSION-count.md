# Books inversion: an independent count of books' reach into module records

**Date:** 2026-11-06
**Code counted:** worktree `C:\dev\sukaan-wt\archtest`, branch `spike/architecture-test`, commit `dfd3459`.
**For:** Phase 2 prerequisite P2-1 (`docs/plans/PHASE-2-prerequisites.md`), BRIEF-6 section D.
**Status:** read-only count. No code, database, server or bucket was touched.

## Result in one table

| Class | Sites | pm | stock | utility | shop | hr |
|---|---|---|---|---|---|---|
| (a) reconciliation and subledger reads | **91** | 49 | 22 | 9 | 7 | 4 |
| (b) posting-adapter reads | **20** | 12 | 3 | 1 | 3 | 1 |
| (c) writes | **10** | 7 | 0 | 0 | 0 | 3 |
| (d) imports | **22** | 21 | 1 | 0 | 0 | 0 |
| **Total** | **143** | **89** | **26** | **10** | **10** | **8** |

- **143 sites in 17 files.** Reads (a)+(b) = 111, writes 10, imports 22.
- **107 distinct file → target pairs**, which is exactly the 107 books entries in the code allowlist: pm 59, stock 23, utility 10, shop 9, hr 6.
- **3 schema entries** (`WaafiPayTransaction.invoice → Invoice`, `.tenant → Tenant`, `.financialPaymentId → FinancialPayment`), unchanged.
- **The old numbers all hold.** Every one of 107 / 143 / 111 / 10 / 22 / 17 is reproduced exactly. What is new is the (a)/(b) split of the 111 reads, the per-area site split, and an itemised estimate.

## Method

### 1. What is books, and what each model belongs to

- Models: `src/architecture/area-register.ts`. Books owns 11 models (LedgerAccount, JournalEntry, JournalLine, BooksSettings, Account, AccountTransaction, BankDeposit, PaymentMethod, CompanyWaafiPaySettings, WaafiPayTransaction, WaafiPayWebhookEvent).
- Rule: `src/architecture/areas.ts` says books may read platform and core only. Every other area is a target: pm, assoc, sales, billing, utility, shop, stock, hr.
- Files: `src/architecture/code-area-map.ts`, first matching rule wins. It gives books **53 files**, 34 production and 19 tests:
  - `src/services/books/**` (40 files, 17 of them tests);
  - `src/services/financial/cash-and-bank-*` (4 files, 2 tests);
  - `src/controller/admin/accounting/AccountingController.ts`;
  - `src/controller/admin/financial/AccountController.ts`, `BankDepositController.ts`, `PaymentMethodController.ts`;
  - `src/controller/admin/setting/WaafiIntegrarion.ts`, `src/controller/public/WaafiPayWebhookController.ts`;
  - `src/services/waafipay.service.ts`, `src/services/waafipay-webhook.service.ts`;
  - `src/validation/waafipay/WaafiPayValidation.ts`.
- The register maps nothing in `src/lib/**` or `src/routes/**` to books (`lib` is platform, `routes` is an unchecked composition root). It maps nothing outside `src/`.
- Excluded, as the architecture test does: `*.test.ts`, `src/test-support/**`, `src/architecture/**`.

### 2. What one site is

- **Model access.** One site per Prisma delegate call `<receiver>.<delegate>.<method>(` where the delegate is a model outside books/platform/core. Any receiver counts (`prisma`, `tx`, `db`, or anything else). The site's line is where the call expression starts. Methods: the 18 the architecture test knows (`findMany`, `findFirst`, `findUnique`, the two `OrThrow`s, `count`, `aggregate`, `groupBy`, `findRaw`, `aggregateRaw`, `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `upsert`, `delete`, `deleteMany`).
- **Writes** are calls with `create*`, `update*`, `upsert` or `delete*`. All other model calls are reads.
- **Nested include/select.** Counted as its own site **only** when the outer call is on a books, platform or core model and the include, select or relation filter reaches a module model. A nested traversal inside a call that is already a site is **not** counted again; it is listed below for information. The scanner walks `include`, `select`, `where`, `data`, `orderBy`, `_count`, `AND/OR/NOT`, `some/every/none/is/isNot` and nested-write keys through the schema's relation fields.
  - Result: **0** own-site traversals. The only books model with relations into a module is `WaafiPayTransaction`, and no books file includes through them. **1** traversal inside an existing site: `books-catch-up.service.ts:432` (`PayrollLine.payroll → Payroll`, hr into hr).
- **Imports.** One site per `import`, `export … from`, `require()` or dynamic `import()` statement that resolves (via `@/` or a relative path) to a file the code-area map puts outside books/platform/core. `import type` counts.
- **Not counted** (listed in "Outside the count" below): imports of generated Prisma types or enums from `@prisma/client`, object property reads such as `input.invoice.id`, test files, and files the register does not map to books.

### 3. How the classes are assigned

- **(c)** every write. **(d)** every import. These are mechanical.
- Reads are **(b)** when the enclosing operation builds, guards or re-posts the journal posting of **one identified document event**: its input names one Invoice, Payment, Expense, Usage, Sale, Adjustment, Batch or Salary event.
- Reads are **(a)** in every other case: the operation scans a set of documents (company-wide or a date range) to check, reconcile, catch up, re-post in bulk, report, analyse, or compute balances.
- **Borderline rules, applied every time:**
  1. A catch-up that posts what it finds is **(a)**. The read exists to find what is missing; the posting is done by a (b) adapter it calls. So `books-catch-up.service` is (a).
  2. A per-document catch-up adapter is **(b)**. `opening-catch-up.service.ts:55` (one Stock Batch after its cost is set) and `stock-postings.service.ts:248` (re-post the draws of one batch) are (b).
  3. A bulk re-post is classified by its entry point. `repostSupplierUtilities` scans every Utility Provider and Invoice, so its reads (`supplier-utility-repost.service.ts:45, 47, 60`) are (a). `repostInvoicePayments` takes one Invoice and is also called by the payment-split event (`services/financial/payment-split.service.ts:165`), so its reads (`:112, :120`) are (b).
  4. A guard inside a posting path is **(b)**: `assertInvoiceCancellable` (`rent-postings.service.ts:147`) and `assertNotOverpaid` (`:260, :263`).
  5. The posting engine's ref resolver, `books.service.ts:329` (`resolveRef` looks up an Expense Category to find its Ledger Account while posting), is **(b)**.
  6. **Expense Category sync reads are (a)** by the default rule. They build no posting, but they are not reconciliation either: `accounting.service.ts:297` and `books.service.ts:267, 275, 280`. This is the least certain call in the file (4 sites). They belong with the 5 Expense Category writes and move together, whichever class they carry.
  7. Display and analysis reads (`accounting.service` line contexts, source links, party names, first activity, chart of accounts) are **(a)** under "report".

### 4. Commands to re-run

All counts come from one scanner, `count-books.js`, given in full at the end of this file. It reuses the repo's own register, code-area map and schema parser (transpiled in memory), so the area of every model and file is the test's, not mine. It writes nothing.

```sh
# from any directory; the script needs only Node 22 and the worktree's node_modules/typescript
node count-books.js "C:/dev/sukaan-wt/archtest" > out.tsv
# production sites, without the 10 false positives described below
sed -n '/^# SITES/,/^# TEST/p' out.tsv | grep -vE '^#|\?' > real.tsv
wc -l < real.tsv                                   # 143
cut -f1 real.tsv | sort | uniq -c                  # c 10, d 22, read 111
cut -f4 real.tsv | sort | uniq -c                  # hr 8, pm 89, shop 10, stock 26, utility 10
cut -f2 real.tsv | sort -u | wc -l                 # 17 files
awk -F'\t' '{print $4"\t"$2" -> "$5}' real.tsv | sort -u | cut -f1 | sort | uniq -c
                                                   # distinct pairs: hr 6, pm 59, shop 9, stock 23, utility 10 (= 107)
```

Cross-check the allowlist directly:

```sh
cd C:/dev/sukaan-wt/archtest
grep -oE 'key: "[^"]*"' src/architecture/known-code-violations.ts | sed 's/key: "//;s/"$//' \
 | grep -E '^src/(services/books/|controller/admin/accounting/|validation/waafipay/|services/financial/cash-and-bank-|controller/admin/financial/(Account|BankDeposit|PaymentMethod)Controller|controller/admin/setting/WaafiIntegrarion|controller/public/WaafiPayWebhookController|services/waafipay)' \
 | wc -l                                             # 107
```

The scanner's raw output also has 10 lines tagged `read?` or `other?`. They are property reads on plain objects, not Prisma calls, and are excluded: `books-subledgers.service.ts:321, 325, 325` (`r.tenant`), `owner-postings.service.ts:122, 126, 127, 128` (`input.invoice.*`), `supplier-utility.service.ts:56, 58, 61` (`input.invoice`). The architecture test ignores them too (it only treats a bare delegate on `prisma`, `tx`, `db`, `client`, `trx`, `prismaClient` as access).

The (a)/(b) split is applied to `real.tsv` by this rule (it encodes section 3):

```sh
awk -F'\t' 'BEGIN{OFS="\t"} {c=$1; f=$2; l=$3;
 if(c=="read"){ c="a";
  if(f ~ /(event-postings|rent-postings|stock-postings|supplier-utility\.service|opening-catch-up)/) c="b";
  if(f ~ /books\.service\.ts/ && l==329) c="b";
  if(f ~ /supplier-utility-repost/ && (l==112||l==120)) c="b"; }
 print c,$0}' real.tsv | cut -f1,3- > classed.tsv
cut -f1 classed.tsv | sort | uniq -c                # a 91, b 20, c 10, d 22
```

## By file

| File (under `src/`) | (a) | (b) | (c) | (d) | Total | Group (P2-1 table) |
|---|---|---|---|---|---|---|
| `services/books/accounting.service.ts` | 29 | | 3 | | **32** | accounting.service |
| `services/books/books-subledgers.service.ts` | 23 | | | 3 | **26** | subledgers and health check |
| `services/books/books-catch-up.service.ts` | 21 | | | 3 | **24** | catch-up |
| `services/books/opening-balances.service.ts` | 12 | | | 1 | **13** | opening balances |
| `services/books/rent-postings.service.ts` | | 5 | 2 | 4 | **11** | single-module adapter |
| `services/books/supplier-utility-repost.service.ts` | 3 | 2 | | 3 | **8** | split per module |
| `services/books/books.service.ts` | 3 | 1 | 2 | | **6** | books.service ExpenseCategory |
| `services/books/event-postings.service.ts` | | 2 | 3 | 1 | **6** | split per module |
| `services/books/stock-postings.service.ts` | | 6 | | | **6** | split per module |
| `services/books/supplier-utility.service.ts` | | 3 | | 1 | **4** | split per module |
| `services/books/opening-catch-up.service.ts` | | 1 | | | **1** | single-module adapter |
| `services/books/owner-postings.service.ts` | | | | 1 | **1** | single-module adapter |
| `services/books/opening-balances-rules.ts` | | | | 1 | **1** | single-module adapter |
| `services/books/rent-posting-plans.ts` | | | | 1 | **1** | single-module adapter |
| `services/books/supplier-utility-rules.ts` | | | | 1 | **1** | split per module |
| `controller/admin/accounting/AccountingController.ts` | | | | 1 | **1** | single-module adapter |
| `controller/public/WaafiPayWebhookController.ts` | | | | 1 | **1** | single-module adapter |
| **17 files** | **91** | **20** | **10** | **22** | **143** | |

The other 17 production books files have no site: `account-opening.service`, `books-start-change.service`, `chart-of-accounts`, `financial-statements`, `journal-rules`, `posting-plans`, `stock-posting-plans`, `utility-posting-plans`, the two `cash-and-bank-*` files, the four books controllers outside `accounting/`, the two WaafiPay services and the WaafiPay validation.

Group totals match the P2-1 table exactly: single-module adapters 17, split per module 25, subledgers 26, catch-up 24, opening balances 13, accounting.service 32, books.service 6.

## Imports by target

| Imported file (under `src/`) | Area | Sites |
|---|---|---|
| `services/financial/charges.ts` | pm | 9 (2 of them `import type`) |
| `services/owner-ledger.service.ts` | pm | 4 |
| `services/owner-charge.service.ts` | pm | 4 |
| `services/financial/invoice.service.ts` | pm | 1 |
| `services/financial/payment-split.service.ts` | pm | 1 |
| `services/financial/waafi-invoice-payment.service.ts` | pm | 1 |
| `services/owner-ledger-rules.ts` | pm | 1 |
| `services/stock/stock-valuation-rules.ts` | stock | 1 |

`charges.ts` alone is 9 of the 22. It is pm's rent-charge arithmetic (charge heads, payment allocation). Whether it is moved, split or turned into a port settles almost half the import work.

## The 10 writes

Same 10 sites as round 3, R3-1, re-read in the code:

| Site | Model | What books changes |
|---|---|---|
| `accounting.service.ts:302` | ExpenseCategory (pm) | `update`: links an existing category to a new expense Ledger Account |
| `accounting.service.ts:307` | ExpenseCategory (pm) | `create`: creates the category for a new expense Ledger Account |
| `accounting.service.ts:347` | ExpenseCategory (pm) | `updateMany`: renames categories when the Ledger Account is renamed |
| `books.service.ts:255` | ExpenseCategory (pm) | `update`: stores the linked Ledger Account id |
| `books.service.ts:286` | ExpenseCategory (pm) | `create`: creates a missing category during the link sweep |
| `event-postings.service.ts:193` | PayrollLine (hr) | `update`: marks the line paid |
| `event-postings.service.ts:247` | SalaryAdvance (hr) | `updateMany`: marks advances recovered |
| `event-postings.service.ts:333` | SalaryAdvance (hr) | `update`: marks an advance cancelled |
| `rent-postings.service.ts:309` | FinancialPayment (pm) | `updateMany`: voids the payment |
| `rent-postings.service.ts:362` | FinancialPayment (pm) | `update`: records the refund |

5 allowlist entries carry these 10 sites (ExpenseCategory in 2 files, PayrollLine, SalaryAdvance, FinancialPayment).

## Reconciliation with the old numbers

Source of the old numbers: `ARCHITECTURE-TEST-report.md` revision 2, section (h), copied into P2-1.

| Measure | Old | New | Difference and reason |
|---|---|---|---|
| Code allowlist entries, books → module/shared capability | 107 | **107** | None. Also equals the 107 distinct file → target pairs in my site list, so no allowlist entry lacks a site and no site lacks an entry. |
| Per target area (entries) | pm 59, stock 23, utility 10, shop 9, hr 6 | **same** | None. |
| Call sites | 143 | **143** | None. Same site definition (one call or import statement per line). |
| Reads | 111 | **111** | None. New: split into (a) 91 and (b) 20. |
| Writes | 10 | **10** | None. Same 10 lines. |
| Imports | 22 | **22** | None. |
| Files | 17 | **17** | None. |
| Schema entries | 3 | **3** | None. |
| Sites per target area | not given | pm 89, stock 26, utility 10, shop 10, hr 8 | New measure. |
| Estimate | 8–12 engineer-days plus review | **10.5–18 engineer-days, tests and review fixes included** | Different method: itemised per file group (below) instead of a site-count guess. The old range left out tests; tests and review fixes are 1.25–2.25 of the new range. Split-by-owner and `accounting.service` came out larger once read. |

Nothing is untraced. The old count and this one agree to the site, which also tells us the code has not changed under the count.

## Outside the count (for completeness, not in any total)

- **Test files: 34 sites in 9 files, excluded.** 15 fixture writes and 19 imports: `rent-postings.service.test.ts` 9, `stock-postings.service.test.ts` 8, `supplier-utility.test.ts` 5, `opening-balances.service.test.ts` 3, `books-catch-up.service.test.ts` 3, `event-postings.service.test.ts` 2, `cash-and-bank-posting.service.test.ts` 2, `opening-balances-rules.test.ts` 1, `rent-posting-plans.test.ts` 1. These tests build module records to drive books. They have to be rewritten with the code they test, and that cost is in the estimate.
- **Generated Prisma types and enums of module models, imported from `@prisma/client`: 8 statements**, not seen by the architecture test. `books-catch-up.service.ts:1` (OwnerLedgerType), `books-subledgers.service.ts:1` (StockItemKind), `event-postings.service.ts:1` (OwnerLedgerType, SalaryAdvanceStatus), `opening-catch-up.service.ts:1` (StockBatch), `owner-postings.service.ts:1` (OwnerLedgerType), `stock-postings.service.ts:1` (StockBatch), `supplier-utility.service.ts:1` (Invoice), `supplier-utility-repost.service.ts:1` (OwnerLedgerType, Invoice). They go away with the code they serve; no extra work is counted.
- **Books-like code the register does not map to books** (so the architecture test does not check it):
  - `src/services/report/accounting-reports.service.ts` is unmapped (`services/report/**`). It reads `ExpenseCategory` (pm) at line 147 and imports books code. One more (a)-type read if it is ever mapped to books.
  - `scripts/migrate-books-chart-of-accounts.ts` is outside `src/`. It reads `ExpenseCategory` (49) and `Expense` (50) and writes `Expense` (66). A one-off migration; it does not need inverting, but it should not be run again after the inversion without review.
- **Callers in the other direction** (module code calling books, which is allowed): for example `services/financial/payment-split.service.ts:165` and `services/stock/stock.service.ts:557`. They show where the moved adapters will plug back in; they are not counted.

## Estimate

Method: per file group, a low and high day figure for the kind of work (mechanical move, split by owner, design a port), plus the port design once, plus tests and review fixes. The rates were set after reading each file's functions. Dependencies on undecided questions (R3-1, the Expense home under ADR-019, the pm → utility direction under ADR-011) are **not** in the figures; they are waiting time, not work.

| Group | Sites | Files | Kind of work | Low | High |
|---|---|---|---|---|---|
| `rent-postings.service` | 11 | 1 | Mechanical move into pm, incl. the 2 FinancialPayment writes | 1.0 | 1.5 |
| Other single-module adapters (`rent-posting-plans`, `owner-postings`, `opening-catch-up`, `opening-balances-rules`, 2 controllers) | 6 | 6 | Mechanical move, 0.15–0.25 per file | 0.9 | 1.5 |
| `event-postings.service` | 6 | 1 | Split pm / hr; hr takes its 3 writes | 0.75 | 1.25 |
| `stock-postings.service` | 6 | 1 | Split stock / pm / shop | 0.75 | 1.0 |
| Supplier-utility trio (`supplier-utility`, `-repost`, `-rules`) | 13 | 3 | Split pm / utility | 1.0 | 2.0 |
| Port design, once (subledger-balance port and "list my unposted documents" port) | — | — | Design | 0.75 | 1.25 |
| `books-subledgers.service` | 26 | 1 | Implement the balance port in 5 areas | 1.0 | 1.75 |
| `books-catch-up.service` | 24 | 1 | Each module re-posts its own documents (12 document types) | 1.0 | 1.75 |
| `opening-balances.service` | 13 | 1 | Opening lines through the port | 0.5 | 1.0 |
| `accounting.service` | 32 | 1 | Analysis, source links, party names; 3 ExpenseCategory writes | 1.25 | 2.0 |
| `books.service` ExpenseCategory | 6 | 1 | With the ExpenseCategory owner | 0.25 | 0.5 |
| Tests: rewrite the 9 test files, golden master, health check on the snapshot, architecture-test re-proof | — | — | Tests | 0.75 | 1.25 |
| Review fixes (ledger and the independent reviewer) | — | — | Review | 0.5 | 1.0 |
| **Total** | **143** | **17** | | **10.4** | **17.75** |

Arithmetic:
- Low: 1.0 + 0.9 + 0.75 + 0.75 + 1.0 + 0.75 + 1.0 + 1.0 + 0.5 + 1.25 + 0.25 + 0.75 + 0.5 = **10.4**.
- High: 1.5 + 1.5 + 1.25 + 1.0 + 2.0 + 1.25 + 1.75 + 1.75 + 1.0 + 2.0 + 0.5 + 1.25 + 1.0 = **17.75**.
- Rounded: **10.5 to 18 engineer-days**, tests and review fixes included. Without them: 9.15 to 15.5.
- Sanity check per site: 10.4 / 143 = 0.073 days, 17.75 / 143 = 0.124 days, i.e. roughly 35 to 60 minutes a site.
- Elapsed time: about two sprints for one engineer, or one sprint for two working on separate groups (the port-design row first).

## What the count says about the acceptance criteria

- Criteria 3 and 4 (golden master; health check through the new ports) cover **balances**. That is the 23 (a) reads in `books-subledgers.service` and, indirectly, the trial balance.
- The other **68 (a) reads** are catch-up (21), opening balances (12), accounting analysis and source links (29), the bulk supplier-utility re-post (3) and the ExpenseCategory sync (3). No criterion asserts that these give the same output after the inversion. A catch-up that misses a document type would not move a balance on a snapshot that is already caught up.
- The **10 writes** change module state (a payment voided, a salary line paid). Criterion 1 removes them from books, but no criterion checks that the owning module now makes the same state change. The golden master compares balances, not module record state.
- Two criteria are therefore proposed in P2-1 (6 and 7).

## Appendix A: every site, one line each

Line numbers are at commit `dfd3459`. "Site" is the line where the call expression or import statement starts.

### (a) Reconciliation and subledger reads: 91
| # | Site | Target | Area | What |
|---|---|---|---|---|
| 1 | `src/services/books/accounting.service.ts:76` | Invoice | pm | prisma.invoice.findMany in getFirstActivity() |
| 2 | `src/services/books/accounting.service.ts:77` | FinancialPayment | pm | prisma.financialPayment.findMany in getFirstActivity() |
| 3 | `src/services/books/accounting.service.ts:78` | Expense | pm | prisma.expense.findMany in getFirstActivity() |
| 4 | `src/services/books/accounting.service.ts:81` | BulkUtilityBill | utility | prisma.bulkUtilityBill.findMany in getFirstActivity() |
| 5 | `src/services/books/accounting.service.ts:82` | SupplierBill | stock | prisma.supplierBill.findMany in getFirstActivity() |
| 6 | `src/services/books/accounting.service.ts:83` | PosSale | shop | prisma.posSale.findMany in getFirstActivity() |
| 7 | `src/services/books/accounting.service.ts:84` | StockBatch | stock | prisma.stockBatch.findMany in getFirstActivity() |
| 8 | `src/services/books/accounting.service.ts:85` | OwnerLedgerTransaction | pm | prisma.ownerLedgerTransaction.findMany in getFirstActivity() |
| 9 | `src/services/books/accounting.service.ts:143` | Invoice | pm | prisma.invoice.count in previewSystemStart() |
| 10 | `src/services/books/accounting.service.ts:144` | FinancialPayment | pm | prisma.financialPayment.count in previewSystemStart() |
| 11 | `src/services/books/accounting.service.ts:204` | ExpenseCategory | pm | prisma.expenseCategory.findMany in getChartOfAccounts() |
| 12 | `src/services/books/accounting.service.ts:297` | ExpenseCategory | pm | tx.expenseCategory.findFirst in createLedgerAccount() |
| 13 | `src/services/books/accounting.service.ts:394` | Invoice | pm | prisma.invoice.findMany in lineContexts() |
| 14 | `src/services/books/accounting.service.ts:395` | FinancialPayment | pm | prisma.financialPayment.findMany in lineContexts() |
| 15 | `src/services/books/accounting.service.ts:399` | Supplier | stock | prisma.supplier.findMany in lineContexts() |
| 16 | `src/services/books/accounting.service.ts:403` | Tenant | pm | prisma.tenant.findMany in lineContexts() |
| 17 | `src/services/books/accounting.service.ts:444` | PayrollLine | hr | prisma.payrollLine.findMany in sourceLinks() |
| 18 | `src/services/books/accounting.service.ts:460` | StockBatch | stock | prisma.stockBatch.findMany in sourceLinks() |
| 19 | `src/services/books/accounting.service.ts:463` | InventoryUsage | stock | prisma.inventoryUsage.findMany in sourceLinks() |
| 20 | `src/services/books/accounting.service.ts:466` | StockAdjustment | stock | prisma.stockAdjustment.findMany in sourceLinks() |
| 21 | `src/services/books/accounting.service.ts:469` | PosTenantPayment | shop | prisma.posTenantPayment.findMany in sourceLinks() |
| 22 | `src/services/books/accounting.service.ts:479` | OwnerLedgerTransaction | pm | prisma.ownerLedgerTransaction.findMany in sourceLinks() |
| 23 | `src/services/books/accounting.service.ts:482` | OwnerInvoicePayment | pm | prisma.ownerInvoicePayment.findMany in sourceLinks() |
| 24 | `src/services/books/accounting.service.ts:488` | BulkUtilityBillPayment | utility | prisma.bulkUtilityBillPayment.findMany in sourceLinks() |
| 25 | `src/services/books/accounting.service.ts:641` | Invoice | pm | prisma.invoice.findMany in tenantOfLines() |
| 26 | `src/services/books/accounting.service.ts:642` | FinancialPayment | pm | prisma.financialPayment.findMany in tenantOfLines() |
| 27 | `src/services/books/accounting.service.ts:643` | LeaseTenant | pm | prisma.leaseTenant.findMany in tenantOfLines() |
| 28 | `src/services/books/accounting.service.ts:695` | Supplier | stock | prisma.supplier.findMany in accountParties() |
| 29 | `src/services/books/accounting.service.ts:700` | Tenant | pm | prisma.tenant.findMany in accountParties() |
| 30 | `src/services/books/books-catch-up.service.ts:174` | Invoice | pm | db.invoice.findMany in findPending() |
| 31 | `src/services/books/books-catch-up.service.ts:196` | FinancialPayment | pm | db.financialPayment.findMany in findPending() |
| 32 | `src/services/books/books-catch-up.service.ts:198` | FinancialPayment | pm | db.financialPayment.count in findPending() |
| 33 | `src/services/books/books-catch-up.service.ts:210` | OwnerLedgerTransaction | pm | db.ownerLedgerTransaction.findMany in findPending() |
| 34 | `src/services/books/books-catch-up.service.ts:265` | Expense | pm | db.expense.findMany in findPending() |
| 35 | `src/services/books/books-catch-up.service.ts:266` | OwnerLedgerTransaction | pm | db.ownerLedgerTransaction.findMany in findPending() |
| 36 | `src/services/books/books-catch-up.service.ts:326` | OwnerLedgerTransaction | pm | db.ownerLedgerTransaction.findMany in findPending() |
| 37 | `src/services/books/books-catch-up.service.ts:345` | OwnerInvoice | pm | db.ownerInvoice.findMany in findPending() |
| 38 | `src/services/books/books-catch-up.service.ts:348` | OwnerInvoiceLine | pm | db.ownerInvoiceLine.findMany in findPending() |
| 39 | `src/services/books/books-catch-up.service.ts:366` | OwnerInvoicePayment | pm | db.ownerInvoicePayment.findMany in findPending() |
| 40 | `src/services/books/books-catch-up.service.ts:379` | BulkUtilityBill | utility | db.bulkUtilityBill.findMany in findPending() |
| 41 | `src/services/books/books-catch-up.service.ts:390` | BulkUtilityBillPayment | utility | db.bulkUtilityBillPayment.findMany in findPending() |
| 42 | `src/services/books/books-catch-up.service.ts:404` | SupplierBill | stock | db.supplierBill.findMany in findPending() |
| 43 | `src/services/books/books-catch-up.service.ts:417` | SupplierPayment | stock | db.supplierPayment.findMany in findPending() |
| 44 | `src/services/books/books-catch-up.service.ts:432` | PayrollLine | hr | db.payrollLine.findMany in findPending() |
| 45 | `src/services/books/books-catch-up.service.ts:444` | SalaryAdvance | hr | db.salaryAdvance.findMany in findPending() |
| 46 | `src/services/books/books-catch-up.service.ts:465` | StockBatch | stock | db.stockBatch.findMany in findPending() |
| 47 | `src/services/books/books-catch-up.service.ts:468` | InventoryUsage | stock | db.inventoryUsage.findMany in findPending() |
| 48 | `src/services/books/books-catch-up.service.ts:471` | StockAdjustment | stock | db.stockAdjustment.findMany in findPending() |
| 49 | `src/services/books/books-catch-up.service.ts:474` | PosSale | shop | db.posSale.findMany in findPending() |
| 50 | `src/services/books/books-catch-up.service.ts:477` | PosTenantPayment | shop | db.posTenantPayment.findMany in findPending() |
| 51 | `src/services/books/books-subledgers.service.ts:24` | OwnerLedgerTransaction | pm | db.ownerLedgerTransaction.findMany in ownerLedgerBalances() |
| 52 | `src/services/books/books-subledgers.service.ts:38` | PosSale | shop | db.posSale.findMany in shopAccountBalances() |
| 53 | `src/services/books/books-subledgers.service.ts:47` | PosTenantPayment | shop | db.posTenantPayment.findMany in shopAccountBalances() |
| 54 | `src/services/books/books-subledgers.service.ts:65` | StockBatch | stock | db.stockBatch.findMany in stockValuationAsOf() |
| 55 | `src/services/books/books-subledgers.service.ts:81` | StockBatchDraw | stock | db.stockBatchDraw.findMany in stockValuationAsOf() |
| 56 | `src/services/books/books-subledgers.service.ts:87` | StockAdjustment | stock | db.stockAdjustment.findMany in stockValuationAsOf() |
| 57 | `src/services/books/books-subledgers.service.ts:96` | InventoryItem | stock | db.inventoryItem.findMany in stockValuationAsOf() |
| 58 | `src/services/books/books-subledgers.service.ts:99` | SaleProduct | shop | db.saleProduct.findMany in stockValuationAsOf() |
| 59 | `src/services/books/books-subledgers.service.ts:126` | Invoice | pm | db.invoice.findMany in unpaidInvoicesTotal() |
| 60 | `src/services/books/books-subledgers.service.ts:146` | Invoice | pm | db.invoice.findMany in tenantBalances() |
| 61 | `src/services/books/books-subledgers.service.ts:149` | FinancialPayment | pm | db.financialPayment.findMany in tenantBalances() |
| 62 | `src/services/books/books-subledgers.service.ts:203` | UtilityCompany | utility | db.utilityCompany.findMany in supplierUtilityBalances() |
| 63 | `src/services/books/books-subledgers.service.ts:205` | UtilityCharge | pm | db.utilityCharge.findMany in supplierUtilityBalances() |
| 64 | `src/services/books/books-subledgers.service.ts:211` | Invoice | pm | db.invoice.findMany in supplierUtilityBalances() |
| 65 | `src/services/books/books-subledgers.service.ts:218` | FinancialPayment | pm | db.financialPayment.findMany in supplierUtilityBalances() |
| 66 | `src/services/books/books-subledgers.service.ts:235` | SupplierPayment | stock | db.supplierPayment.findMany in supplierUtilityBalances() |
| 67 | `src/services/books/books-subledgers.service.ts:266` | Invoice | pm | db.invoice.findMany in tenantReceivableByTenant() |
| 68 | `src/services/books/books-subledgers.service.ts:268` | FinancialPayment | pm | db.financialPayment.findMany in tenantReceivableByTenant() |
| 69 | `src/services/books/books-subledgers.service.ts:307` | Tenant | pm | db.tenant.findMany in tenantReceivableByTenant() |
| 70 | `src/services/books/books-subledgers.service.ts:343` | OwnerInvoice | pm | db.ownerInvoice.findMany in unpaidOwnerInvoicesTotal() |
| 71 | `src/services/books/books-subledgers.service.ts:353` | BulkUtilityBill | utility | db.bulkUtilityBill.findMany in unpaidBulkBillsTotal() |
| 72 | `src/services/books/books-subledgers.service.ts:354` | SupplierBill | stock | db.supplierBill.findMany in unpaidBulkBillsTotal() |
| 73 | `src/services/books/books-subledgers.service.ts:361` | SalaryAdvance | hr | db.salaryAdvance.findMany in outstandingSalaryAdvances() |
| 74 | `src/services/books/books.service.ts:267` | ExpenseCategory | pm | db.expenseCategory.findMany in ensureExpenseCategoriesLinked() |
| 75 | `src/services/books/books.service.ts:275` | ExpenseCategory | pm | db.expenseCategory.findFirst in ensureExpenseCategoriesLinked() |
| 76 | `src/services/books/books.service.ts:280` | ExpenseCategory | pm | db.expenseCategory.findFirst in ensureExpenseCategoriesLinked() |
| 77 | `src/services/books/opening-balances.service.ts:168` | Invoice | pm | db.invoice.findMany in gatherOpeningLines() |
| 78 | `src/services/books/opening-balances.service.ts:171` | FinancialPayment | pm | db.financialPayment.findMany in gatherOpeningLines() |
| 79 | `src/services/books/opening-balances.service.ts:229` | Invoice | pm | db.invoice.findMany in gatherOpeningLines() |
| 80 | `src/services/books/opening-balances.service.ts:276` | OwnerInvoice | pm | db.ownerInvoice.findMany in gatherOpeningLines() |
| 81 | `src/services/books/opening-balances.service.ts:279` | OwnerInvoicePayment | pm | db.ownerInvoicePayment.findMany in gatherOpeningLines() |
| 82 | `src/services/books/opening-balances.service.ts:361` | Lease | pm | db.lease.findMany in gatherOpeningLines() |
| 83 | `src/services/books/opening-balances.service.ts:422` | BulkUtilityBill | utility | db.bulkUtilityBill.findMany in gatherOpeningLines() |
| 84 | `src/services/books/opening-balances.service.ts:425` | BulkUtilityBillPayment | utility | db.bulkUtilityBillPayment.findMany in gatherOpeningLines() |
| 85 | `src/services/books/opening-balances.service.ts:436` | SupplierBill | stock | db.supplierBill.findMany in gatherOpeningLines() |
| 86 | `src/services/books/opening-balances.service.ts:440` | SupplierPayment | stock | db.supplierPayment.findMany in gatherOpeningLines() |
| 87 | `src/services/books/opening-balances.service.ts:444` | Supplier | stock | db.supplier.findMany in gatherOpeningLines() |
| 88 | `src/services/books/opening-balances.service.ts:462` | Supplier | stock | db.supplier.findMany in gatherOpeningLines() |
| 89 | `src/services/books/supplier-utility-repost.service.ts:45` | UtilityCompany | utility | db.utilityCompany.findMany in repostSupplierUtilities() |
| 90 | `src/services/books/supplier-utility-repost.service.ts:47` | UtilityCharge | pm | db.utilityCharge.findMany in repostSupplierUtilities() |
| 91 | `src/services/books/supplier-utility-repost.service.ts:60` | Invoice | pm | tx.invoice.findFirst in repostSupplierUtilities() |

### (b) Posting-adapter reads: 20
| # | Site | Target | Area | What |
|---|---|---|---|---|
| 1 | `src/services/books/books.service.ts:329` | ExpenseCategory | pm | db.expenseCategory.findFirst in resolveRef() |
| 2 | `src/services/books/event-postings.service.ts:135` | OwnerLedgerTransaction | pm | tx.ownerLedgerTransaction.findFirst in syncExpenseMoney() |
| 3 | `src/services/books/event-postings.service.ts:235` | SalaryAdvance | hr | tx.salaryAdvance.findMany in recoverSalaryAdvances() |
| 4 | `src/services/books/opening-catch-up.service.ts:55` | StockBatchDraw | stock | db.stockBatchDraw.findMany in catchUpBatchCostAfterOpening() |
| 5 | `src/services/books/rent-postings.service.ts:94` | Invoice | pm | db.invoice.findFirst in syncInvoiceBooks() |
| 6 | `src/services/books/rent-postings.service.ts:147` | FinancialPayment | pm | db.financialPayment.count in assertInvoiceCancellable() |
| 7 | `src/services/books/rent-postings.service.ts:260` | Invoice | pm | tx.invoice.findFirst in assertNotOverpaid() |
| 8 | `src/services/books/rent-postings.service.ts:263` | FinancialPayment | pm | tx.financialPayment.findMany in assertNotOverpaid() |
| 9 | `src/services/books/rent-postings.service.ts:423` | OwnerLedgerTransaction | pm | tx.ownerLedgerTransaction.findFirst in postDepositSettlement() |
| 10 | `src/services/books/stock-postings.service.ts:62` | InventoryUsage | stock | db.inventoryUsage.findFirst in usagePosting() |
| 11 | `src/services/books/stock-postings.service.ts:69` | MaintenanceRequest | pm | db.maintenanceRequest.findFirst in usagePosting() |
| 12 | `src/services/books/stock-postings.service.ts:89` | PosSale | shop | db.posSale.findFirst in salePosting() |
| 13 | `src/services/books/stock-postings.service.ts:91` | PosSaleLineItem | shop | db.posSaleLineItem.findMany in salePosting() |
| 14 | `src/services/books/stock-postings.service.ts:112` | StockAdjustment | stock | db.stockAdjustment.findFirst in adjustmentPosting() |
| 15 | `src/services/books/stock-postings.service.ts:248` | PosSaleLineItem | shop | db.posSaleLineItem.findMany in repostAfterBatchCostSet() |
| 16 | `src/services/books/supplier-utility-repost.service.ts:112` | FinancialPayment | pm | tx.financialPayment.findMany in repostInvoicePayments() |
| 17 | `src/services/books/supplier-utility-repost.service.ts:120` | OwnerLedgerTransaction | pm | tx.ownerLedgerTransaction.findMany in repostInvoicePayments() |
| 18 | `src/services/books/supplier-utility.service.ts:27` | UtilityCharge | pm | db.utilityCharge.findMany in invoiceSupplierSharesFor() |
| 19 | `src/services/books/supplier-utility.service.ts:30` | UtilityCompany | utility | db.utilityCompany.findMany in invoiceSupplierSharesFor() |
| 20 | `src/services/books/supplier-utility.service.ts:60` | FinancialPayment | pm | db.financialPayment.findMany in paymentSupplierCollectionsFor() |

### (c) Writes: 10
| # | Site | Target | Area | What |
|---|---|---|---|---|
| 1 | `src/services/books/accounting.service.ts:302` | ExpenseCategory | pm | tx.expenseCategory.update in createLedgerAccount() |
| 2 | `src/services/books/accounting.service.ts:307` | ExpenseCategory | pm | tx.expenseCategory.create in createLedgerAccount() |
| 3 | `src/services/books/accounting.service.ts:347` | ExpenseCategory | pm | tx.expenseCategory.updateMany in updateLedgerAccount() |
| 4 | `src/services/books/books.service.ts:255` | ExpenseCategory | pm | db.expenseCategory.update in linkExpenseCategory() |
| 5 | `src/services/books/books.service.ts:286` | ExpenseCategory | pm | db.expenseCategory.create in ensureExpenseCategoriesLinked() |
| 6 | `src/services/books/event-postings.service.ts:193` | PayrollLine | hr | tx.payrollLine.update in paySalaryLine() |
| 7 | `src/services/books/event-postings.service.ts:247` | SalaryAdvance | hr | tx.salaryAdvance.updateMany in recoverSalaryAdvances() |
| 8 | `src/services/books/event-postings.service.ts:333` | SalaryAdvance | hr | tx.salaryAdvance.update in cancelSalaryAdvance() |
| 9 | `src/services/books/rent-postings.service.ts:309` | FinancialPayment | pm | tx.financialPayment.updateMany in cancelPaymentInBooks() |
| 10 | `src/services/books/rent-postings.service.ts:362` | FinancialPayment | pm | tx.financialPayment.update in refundPaymentInBooks() |

### (d) Imports: 22
| # | Site | Target | Area | What |
|---|---|---|---|---|
| 1 | `src/controller/admin/accounting/AccountingController.ts:13` | `src/services/financial/payment-split.service.ts` | pm | import |
| 2 | `src/controller/public/WaafiPayWebhookController.ts:5` | `src/services/financial/waafi-invoice-payment.service.ts` | pm | import |
| 3 | `src/services/books/books-catch-up.service.ts:4` | `src/services/financial/charges.ts` | pm | import |
| 4 | `src/services/books/books-catch-up.service.ts:10` | `src/services/owner-charge.service.ts` | pm | import |
| 5 | `src/services/books/books-catch-up.service.ts:11` | `src/services/owner-ledger.service.ts` | pm | import |
| 6 | `src/services/books/books-subledgers.service.ts:2` | `src/services/owner-ledger-rules.ts` | pm | import |
| 7 | `src/services/books/books-subledgers.service.ts:3` | `src/services/stock/stock-valuation-rules.ts` | stock | import |
| 8 | `src/services/books/books-subledgers.service.ts:4` | `src/services/financial/charges.ts` | pm | import |
| 9 | `src/services/books/event-postings.service.ts:13` | `src/services/owner-charge.service.ts` | pm | import |
| 10 | `src/services/books/opening-balances-rules.ts:16` | `src/services/financial/charges.ts` | pm | import |
| 11 | `src/services/books/opening-balances.service.ts:2` | `src/services/financial/charges.ts` | pm | import |
| 12 | `src/services/books/owner-postings.service.ts:8` | `src/services/owner-ledger.service.ts` | pm | import |
| 13 | `src/services/books/rent-posting-plans.ts:17` | `src/services/financial/charges.ts` | pm | import type |
| 14 | `src/services/books/rent-postings.service.ts:12` | `src/services/financial/charges.ts` | pm | import |
| 15 | `src/services/books/rent-postings.service.ts:13` | `src/services/financial/invoice.service.ts` | pm | import |
| 16 | `src/services/books/rent-postings.service.ts:14` | `src/services/owner-charge.service.ts` | pm | import |
| 17 | `src/services/books/rent-postings.service.ts:15` | `src/services/owner-ledger.service.ts` | pm | import |
| 18 | `src/services/books/supplier-utility-repost.service.ts:3` | `src/services/financial/charges.ts` | pm | import |
| 19 | `src/services/books/supplier-utility-repost.service.ts:9` | `src/services/owner-charge.service.ts` | pm | import |
| 20 | `src/services/books/supplier-utility-repost.service.ts:10` | `src/services/owner-ledger.service.ts` | pm | import |
| 21 | `src/services/books/supplier-utility-rules.ts:17` | `src/services/financial/charges.ts` | pm | import type |
| 22 | `src/services/books/supplier-utility.service.ts:2` | `src/services/financial/charges.ts` | pm | import |

## Appendix B: the scanner, `count-books.js`

Read-only. Save it anywhere outside the repo and run it as shown in "Commands to re-run". It loads `areas.ts`, `area-register.ts`, `code-area-map.ts` and `prisma-schema.ts` from the worktree, so the areas are exactly the architecture test's.

```js
// Usage: node count-books.js <repoRoot>
// Read-only. Lists every books-area site that touches a model outside
// books/platform/core, or imports a file outside those areas.
const path = require("path");
const fs = require("fs");
const ROOT = path.resolve(process.argv[2]);
const ts = require(path.join(ROOT, "node_modules", "typescript"));

// Load the architecture TS files by transpiling them in memory.
require.extensions[".ts"] = (mod, filename) => {
  const src = fs.readFileSync(filename, "utf8");
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
  mod._compile(out.outputText, filename);
};
const A = path.join(ROOT, "src", "architecture");
const { mayRead } = require(path.join(A, "areas.ts"));
const { AREA_REGISTER } = require(path.join(A, "area-register.ts"));
const { CODE_AREA_MAP, makeAreaResolver } = require(path.join(A, "code-area-map.ts"));
const { parsePrismaSchema, isRelationField } = require(path.join(A, "prisma-schema.ts"));

const areaOfFile = makeAreaResolver(CODE_AREA_MAP);
const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
const schema = parsePrismaSchema(fs.readFileSync(path.join(ROOT, "prisma", "schema.prisma"), "utf8"));
const relations = new Map(); // model -> Map(field -> targetModel)
for (const [name, m] of schema.models) {
  const rel = new Map();
  for (const f of m.fields) if (isRelationField(schema, f)) rel.set(f.name, f.type);
  relations.set(name, rel);
}
const delegates = new Map();
for (const model of areaOfModel.keys()) delegates.set(model.charAt(0).toLowerCase() + model.slice(1), model);

const READS = new Set(["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "count", "aggregate", "groupBy", "findRaw", "aggregateRaw"]);
const WRITES = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert", "delete", "deleteMany"]);
const PASS = new Set(["include", "select", "where", "orderBy", "data", "some", "every", "none", "is", "isNot", "AND", "OR", "NOT", "_count", "connect", "connectOrCreate", "create", "update", "upsert", "set"]);

// All files under src (production and tests).
const all = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const abs = path.join(d, e.name);
    if (e.isDirectory()) walk(abs);
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".d.ts")) all.push(path.relative(ROOT, abs).split(path.sep).join("/"));
  }
})(path.join(ROOT, "src"));
const known = new Set(all);
function resolveImport(spec, fromPath) {
  let base;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    const parts = fromPath.split("/").slice(0, -1);
    for (const seg of spec.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
    base = parts.join("/");
  } else return undefined;
  for (const c of [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, ".ts")]) if (known.has(c)) return c;
  return undefined;
}

const forbidden = (to) => to && !mayRead("books", to);
const sites = [];
const traversals = [];
const testSites = [];
const booksFiles = all.filter((p) => !p.startsWith("src/architecture/") && !p.startsWith("src/test-support/") && areaOfFile(p) === "books");

function fnName(node) {
  for (let n = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) return n.name.getText();
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && n.parent && ts.isVariableDeclaration(n.parent)) return n.parent.name.getText();
  }
  return "(top level)";
}

for (const file of booksFiles) {
  const isTest = file.endsWith(".test.ts");
  const sink = isTest ? testSites : sites;
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const counted = new Set(); // delegate property-access nodes already counted via a call

  const walkArgs = (node, model, rootCounted, rootLine, out) => {
    if (!node) return;
    if (ts.isArrayLiteralExpression(node)) { for (const el of node.elements) walkArgs(el, model, rootCounted, rootLine, out); return; }
    if (!ts.isObjectLiteralExpression(node)) return;
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) continue;
      const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined;
      if (!key) continue;
      const rel = relations.get(model);
      const target = rel && rel.get(key);
      if (target) {
        const to = areaOfModel.get(target);
        if (forbidden(to)) out.push({ file, line: lineOf(p), model: target, area: to, via: `${model}.${key}`, rootCounted, rootLine });
        walkArgs(p.initializer, target, rootCounted || forbidden(to), rootLine, out);
      } else if (PASS.has(key)) walkArgs(p.initializer, model, rootCounted, rootLine, out);
    }
  };

  const visit = (node) => {
    // imports
    let spec;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) spec = node.moduleSpecifier.text;
    else if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === "require") || node.expression.kind === ts.SyntaxKind.ImportKeyword)) spec = node.arguments[0].text;
    if (spec) {
      const r = resolveImport(spec, file);
      const to = r && areaOfFile(r);
      if (forbidden(to)) {
        const typeOnly = ts.isImportDeclaration(node) && node.importClause && node.importClause.isTypeOnly;
        sink.push({ cls: "d", file, line: lineOf(node), model: r, area: to, op: typeOnly ? "import type" : "import", fn: "" });
      }
    }
    // delegate calls
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression)) {
      const method = node.expression.name.text;
      const dacc = node.expression.expression;
      const model = delegates.get(dacc.name.text);
      if (model && (READS.has(method) || WRITES.has(method))) {
        counted.add(dacc);
        const to = areaOfModel.get(model);
        const line = lineOf(node);
        const isF = forbidden(to);
        if (isF) sink.push({ cls: WRITES.has(method) ? "c" : "read", file, line, model, area: to, op: `${dacc.expression.getText()}.${dacc.name.text}.${method}`, fn: fnName(node) });
        const out = [];
        walkArgs(node.arguments[0], model, isF, line, out);
        for (const t of out) {
          if (isTest) continue;
          if (t.rootCounted) traversals.push({ ...t, nested: true });
          else { traversals.push({ ...t, nested: false }); sink.push({ cls: "read", file, line: t.line, model: t.model, area: t.area, op: `nested via ${t.via} (in ${model}.${method} at ${line})`, fn: fnName(node) }); }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // bare delegate references not consumed by a call (delegate passed around)
  const visit2 = (node) => {
    if (ts.isPropertyAccessExpression(node) && !counted.has(node) && delegates.has(node.name.text) && ts.isIdentifier(node.expression)) {
      const model = delegates.get(node.name.text);
      const to = areaOfModel.get(model);
      const parent = node.parent;
      const isCallChain = ts.isPropertyAccessExpression(parent) && parent.expression === node;
      if (forbidden(to) && !isCallChain) sink.push({ cls: "read?", file, line: lineOf(node), model, area: to, op: `bare ${node.getText()}`, fn: fnName(node) });
      else if (forbidden(to) && isCallChain) sink.push({ cls: "other?", file, line: lineOf(node), model, area: to, op: `${node.getText()}.${parent.name.text} (unrecognised method)`, fn: fnName(node) });
    }
    ts.forEachChild(node, visit2);
  };
  visit2(sf);
}

const fmt = (s) => [s.cls, s.file.replace(/^src\//, ""), s.line, s.area, s.model.replace(/^src\//, ""), s.op, s.fn].join("\t");
console.log("# BOOKS FILES (" + booksFiles.length + ")");
for (const f of booksFiles) console.log("FILE\t" + f);
console.log("# SITES " + sites.length);
for (const s of sites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) console.log(fmt(s));
console.log("# TEST SITES " + testSites.length);
for (const s of testSites) console.log(fmt(s));
console.log("# NESTED TRAVERSALS " + traversals.length);
for (const t of traversals) console.log(["TRAV", t.file, t.line, t.area, t.model, t.via, t.nested ? "inside-counted-site@" + t.rootLine : "own-site"].join("\t"));
```

## Ledger review (brief 6)

**Reviewer:** ledger agent. **Date:** 2026-11-06. **Code:** `C:\dev\sukaan-wt\archtest` at `dfd3459` (clean tree). Read-only: no code, database or branch was touched. The scratch scripts sit in the session scratchpad, not in the repo.

### My method (independent of `count-books.js`)

- **Models.** I took each model's area by regex from the `e("Model", "area"` lines of `area-register.ts`: 96 models, the same 96 as `prisma/schema.prisma`. Forbidden to books: 63 delegates (pm 17, stock 11, hr 11, utility 9, billing 8, shop 7).
- **Files.** I expanded the books globs of `code-area-map.ts` by hand and checked that no earlier rule claims any of the files. That gives 34 production files, the same as the finding.
- **Model access.** A Perl text scan, not an AST, over each whole file with comments stripped. One hit is every `<receiver>.<forbiddenDelegate>` property access, with any receiver, any method and any whitespace or newline between the parts. Any method name was accepted, not only the 18 known ones. The scan also looked for bracket access (`db["invoice"]`) and for `$queryRaw`, `$executeRaw`, `$runCommandRaw`, `findRaw` and `aggregateRaw`.
- **Imports.** Every `import … from`, `export … from`, side-effect `import`, `require()` and dynamic `import()`, as whole statements so multi-line imports are caught. Each was resolved to a file and given an area from the map.
- **Nested access.** I listed every relation field on a books, core or platform model that points at a forbidden model (112 fields; 18 on books models), then grepped books files for each field name used as an object key.
- **Writes.** I grepped for `upsert`, `delete*`, `createMany`, `connect*` and `set:`. I also followed every imported module function that books calls with its own `tx` or `db`, to find module writes made inside books' transactions.

### My counts

| Measure | Mine | Finding | Agree? |
|---|---|---|---|
| Production books files | 34 (17 with a site) | 34 (17) | yes |
| Delegate calls on forbidden models | 121 = 111 reads + 10 writes | 111 + 10 | yes |
| Imports of module code | 22 (pm 21, stock 1; 2 `import type`) | 22 | yes |
| **Sites** | **143** | 143 | **yes, to the file, line and model** |
| False positives (property reads on plain objects) | 11 | 10 | see D1 |
| Own-site nested traversals | 0 | 0 | yes |
| `upsert`, nested writes, raw access, bracket access | 0 | not reported | yes (none exist) |
| Distinct file → target pairs | 107 = the 107 allowlist entries, with an empty `diff` | 107 | yes |
| Allowlist entries by area | pm 59 (38 model, 21 import), stock 23 (22 + 1), utility 10, shop 9, hr 6 | same | yes |
| Sites by area | pm 89, stock 26, utility 10, shop 10, hr 8 | same | yes |
| Schema entries | 3 (`WaafiPayTransaction` → Invoice, Tenant, FinancialPayment) | 3 | yes |

Diff: I built my 143 sites (file:line, model or target, R/W/import) and diffed them against Appendix A. The diff is empty. Every write in my list is in (c), every import is in (d), and every read is in (a) or (b). On the first pass my per-area allowlist split came out pm 60 / stock 22. That was a bug in my own one-liner (it missed the `import:` prefix), not a disagreement.

### Disagreements and gaps

**D1 (cosmetic).** I found 11 property-read false positives, not 10. The extra one is `accounting.service.ts:604` (`context.get(l.id)?.tenant`). The scanner's regex misses it because the receiver is a call result. No count changes.

**D2 (wording, no count change).** The finding says "the only books model with relations into a module is `WaafiPayTransaction`". That is true of **stored** links only. `Account` (9), `PaymentMethod` (6) and `LedgerAccount` (1, `expenseCategories`) carry **16 mirror lists** into pm, stock, shop, utility and hr. No books file traverses them today: the `include` blocks in `AccountController.ts:51` and `BankDepositController.ts:29, 99` stay inside books. But ADR-020's mirror snapshot covers core only (ADR-041(i) extends it to the books and platform models), so a future `include: { payments: … }` on `Account` would open a new reach. Criterion 1 should also state that no books code traverses a books-side mirror into a module.

**D3 (material: missed module writes).** The 10 (c) sites are all real writes (6 `update`, 3 `updateMany`, 2 `create`, of which 5 are ExpenseCategory). No `upsert`, `deleteMany`, `createMany`, nested write or raw write is missed. **But books also changes module state through module functions it imports and calls with its own transaction client.** Each of these is hidden behind a (d) import site, and criterion 7 doesn't cover any of them:

| Books call site | Module function | Module write |
|---|---|---|
| `rent-postings.service.ts:189` (`recordPaymentInBooks`), `:338` (`cancelPaymentInBooks`), `:394` (`refundPaymentInBooks`) | `recomputeInvoiceTotals` | `Invoice.update` (paid amount, balance, status), `invoice.service.ts:107` |
| `owner-postings.service.ts:39` (`recordOwnerTopUp`), `:75` (`recordOwnerPayout`); `rent-postings.service.ts:435` (`postDepositSettlement`) | `postOwnerLedgerEntry` | `OwnerLedgerTransaction.create`, `owner-ledger.service.ts:90` |
| `event-postings.service.ts:125` (`syncExpenseMoney`) | `syncExpenseOwnerCharge` | `OwnerLedgerTransaction.updateMany { isDeleted: true }` (`owner-charge.service.ts:86`), then a new entry |
| `AccountingController.ts:136` | `fixPaymentSplit` | `FinancialPayment.update` (`payment-split.service.ts:149`), then a re-post |
| `WaafiPayWebhookController.ts:122, :200` | `finalizeWaafiPayTransaction`, `handleWaafiPayHppWebhook` | `FinancialPayment.create` (`waafi-invoice-payment.service.ts:726`) and more |
| `AccountingController.ts:211, :219` (Opening Balances, **GET** and POST) | `openLegacyStockItems` in the **unmapped** `services/report/stock-valuation.service.ts` | `ensureStockOpened`: creates an OPENING `StockBatch` and updates the item |

The last row is outside every count: the architecture test never sees it, because the file in the middle is unmapped. A `GET` on a books screen writes stock records.

**D4 (material: the unmapped back door).** The finding lists `services/report/accounting-reports.service.ts` under "outside the count". It misses its sibling `services/report/stock-valuation.service.ts`, which the books controller imports. That file makes 7 reads of stock and shop models (lines 49, 54, 72, 89, 96, 114, 125) plus the write path in D3. The health check that criterion 4 relies on (`accounting-reports.service.ts:229-287`) also lives in an unmapped file. As written, **criterion 1 can be met by moving books code into `src/services/report/**`**, where nothing is checked.

**D5 (minor).** The estimate's catch-up row says "12 document types". `findPending` posts **16 module document types**: 11 with their own kind, plus StockBatch, InventoryUsage and StockAdjustment as STOCK, and PosSale and PosTenantPayment as SHOP. It also carries a cross-type ordering rule ("Invoices first", line 486).

**D6 (sequencing, no count change).** `rent-postings.service` isn't a free-standing mechanical move. `books-catch-up.service` and `supplier-utility-repost.service` import `invoicePostedRentSide` and `PAYMENT_OWNER_LEDGER_REFERENCE` from it, and `supplier-utility.service`'s two (b) helpers are also called by the subledgers (`books-subledgers.service.ts:214`) and by catch-up. Move them before catch-up and subledgers are inverted, and those become new books → pm imports. The order is ports first, then the adapters.

### Judgement on the classification

- **(b) is right.** All 20 (b) reads serve the posting of one identified document event or guard it. None of them is a scan, and no (a) read is a hidden per-event adapter. Three (b) helpers in `supplier-utility.service` serve the (a) paths too (D6). That is a dependency, not a misclassification.
- **(a) is a residual class, and its label overstates it.** By the brief's test ("books reading module documents to check or rebuild balances"), the 91 split as follows:
  - **(a1) 69 check or rebuild balances:**
    - subledgers 23;
    - catch-up 21;
    - opening balances 12;
    - bulk re-post 3;
    - the start-date set-up reads that decide what catch-up and opening balances cover: `getFirstActivity` 8 and `previewSystemStart` 2.
  - **(a2) 18 display enrichment:** chart 1, `lineContexts` 4, `sourceLinks` 8, `tenantOfLines` 3, `accountParties` 2. These name and link the module document behind a journal line. They check no balance.
  - **(a3) 4 ExpenseCategory sync reads:** `accounting.service.ts:297`, `books.service.ts:267, 275, 280`. They belong to the write paths of (c), as the finding already suspects.

  The total of 91 stands. The relabelling matters because (a2) needs its own port ("describe this source document"), which the estimate's port-design row doesn't name.
- **(c) is right as far as it goes:** 10 direct writes, none missed. Books-initiated module writes are at least **6 more paths** (D3), outside the count's definition.

### Judgement on the estimate

- **Arithmetic is correct:**
  - The sites sum to 143 and the files to 17.
  - Low 10.4 and high 17.75 add up correctly. Without tests and review they are 9.15 and 15.5.
  - Per site, 0.073 and 0.124 days, about 35 and 60 minutes.
  - The group totals match P2-1 (17, 25, 26, 24, 13, 32, 6).
  - Rounding 10.4 up to 10.5 is conservative and acceptable.
- **The method is sound.** Pricing per file group by the kind of work is better than pricing per site, and most rates are plausible.
- **It misses four pieces of work that criterion 1 or the ADRs require:**
  1. **Schema entries.** Criterion 1 makes the 3 `WaafiPayTransaction` relations opaque, but no row prices it. pm's `waafi-invoice-payment.service.ts` traverses `invoice` and `tenant` through this relation in about 10 places (lines 382, 500, 518, 537, 557, 615, 1000, 1027, 1054, 1081). They are in the payment path that Tier 2's M1 just reworked. **+0.5 to 1.0.**
  2. **The WaafiPay webhook isn't a mechanical move.** ADR-009 keeps the payment rail in books, and `assoc` Levies will be paid through the same rail. Moving `WaafiPayWebhookController` into pm breaks ADR-009. Leaving it means building a rail → module dispatch port keyed on the opaque source. **+0.5 to 0.75** over the 0.15 to 0.25 already in the row.
  3. **A third port.** The (a2) source-description port (links and party names across pm, stock, shop, utility and hr) is design work. The port-design row prices two ports. **+0.25 to 0.5.**
  4. **Mapping the books-like report files** (D4), and moving the stock-opening side effect out of the books controller (D3). **+0.25 to 0.5.**
- **Tests:** the extra module-state tests for the D3 paths add **+0.25 to 0.5.**
- **Corrected estimate:**
  - low 10.4 + 1.75 = **12.15**;
  - high 17.75 + 3.25 = **21.0**;
  - **12 to 21 engineer-days**, tests and review fixes included.
  - Port design should also come first and be reviewed before any adapter moves (D6).
- **The catch-up row (1.0 to 1.75 for 16 types, not 12)** is tight but within judgement. I leave it as it is and note the risk.

### Judgement on criteria 6 and 7

**Both are needed.** Criteria 3 and 4 compare balances only. A catch-up that drops a document type, or a module that stops voiding the Payment it reverses in books, would pass them. **As written, both have testability defects:**

- **Criteria 4 and 6 name "the rehearsal snapshot". By Phase 2 it won't exist.** ADR-039 keeps the encrypted archive only until the cutover plus 30 days, and with the key destroyed it can't be remade. Both criteria need either "an anonymised snapshot taken for P2-1 under a new key (ADR-039's clean break)" or "the demo seed plus fixtures".
- **Criterion 6 is vacuous on a caught-up database.** Its own rationale says so ("a catch-up that misses a document type moves no balance on a caught-up snapshot"), and the pending list on such a database is empty before and after. It becomes testable if it reads:
  - "`previewBooksCatchUp` is run with `startOverride` at the Company's first activity, so the existing documents are pending."
  - "The list is non-empty for each of the 16 document types present."
  - "It is identical before and after."
  - "`gatherOpeningLines` is compared at no fewer than three start dates."
  - "The source links and party names are compared for every journal line."
  - "The supplier-utility re-post is compared only on a disposable database (it writes)."
- **Criterion 7 is testable but incomplete.**
  - It names the 10 direct writes. It must also cover the six paths in D3: Invoice totals, owner-ledger entries, the expense owner-charge sync, the payment-split fix, WaafiPay payment creation and stock opening.
  - **It must require atomicity.** Today each module write happens in the same transaction as its journal posting, because books holds `tx`. After the inversion the module must hold one transaction for both, with a test that a failed posting leaves the module record unchanged. Otherwise a Payment can be voided with no reversal posted, and the ledger and its Source Documents disagree.
- **A note so that criterion 7 isn't read as endorsement.** "The same state as before" is right for an inversion, which must change no behaviour. But some of those states are edits in place:
  - `FinancialPayment` voided by `updateMany` (`rent-postings.service.ts:309`);
  - owner-ledger rows soft-deleted by `syncExpenseOwnerCharge`.

  Both conflict with "nothing is deleted or edited; corrections are reversals" and belong to the Phase 1 reversal and period-lock work (M5, ADR-034). Criterion 7 pins them for the inversion only. It doesn't make them the target behaviour.

### Verdict

**ACCEPTED WITH CORRECTIONS.**

- **The count is accepted unchanged:**
  - 143 sites in 17 files;
  - (a) 91, (b) 20, (c) 10, (d) 22;
  - 107 allowlist entries (pm 59, stock 23, utility 10, shop 9, hr 6);
  - 3 schema entries.

  I reproduced it by an independent method, and it agrees to the line.
- **Corrections:**
  1. **(a) is relabelled** "reconciliation, display and sync reads" and sub-split **69 / 18 / 4**. Only 69 check or rebuild balances.
  2. **Books-initiated module writes:** 10 direct (c) sites **plus 6 indirect write paths** (D3), one of them through an unmapped file and triggered by a GET.
  3. **The estimate is 12 to 21 engineer-days** (12.15 to 21.0), not 10.5 to 18. The added work is the WaafiPayTransaction opaque links, the rail dispatch port, a source-description port, mapping the report files, and tests for the indirect writes.
  4. **Criterion 1** adds: "and no books code reaches a module through an unmapped file or a books-side mirror list". `services/report/accounting-reports.service.ts` and `services/report/stock-valuation.service.ts` are mapped first.
  5. **Criteria 4 and 6** name a snapshot that will exist in Phase 2, and criterion 6 runs catch-up from the first activity with a non-empty list per document type.
  6. **Criterion 7** covers the 6 indirect paths and requires the module write and its posting to be in one transaction.
