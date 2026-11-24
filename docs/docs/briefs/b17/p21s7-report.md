# Brief 17, builder P21S7: P2-1 slice 7 (R9-24 to R9-27)

**Worktree:** `C:\dev\sukaan-wt\b16-aa`. **Branch:** `spike/b17-p21s7`, cut from `phase-0/boundaries` @ `65a58c3`, pushed. **Tip:** `b4e118a`.

**Nothing here was compiled or run.** The worktree has no `node_modules`. Every line below was written by reading. The orchestrator must run `prisma generate`, `tsc`, the architecture test, the suites and the golden master. What I could not verify is listed per decision and again at the end.

---

## R9-24: the estimate, written before anything was built

**9 engineer-hours, range 7 to 13. That is over one engineer-day, so R9-24 was NOT built.** Per the owner's ruling I stop here on R9-24 and report.

### What I read

The five write sites and six read sites, on `65a58c3`:

| # | Site | What it does |
|---|---|---|
| W1 | `src/services/books/accounting.service.ts:317` (`createLedgerAccount`) | links an existing unlinked category to a new expense Ledger Account, and reactivates it |
| W2 | `accounting.service.ts:322` (`createLedgerAccount`) | creates a category for a new expense Ledger Account |
| W3 | `accounting.service.ts:365` (`updateLedgerAccount`) | sets `isActive` on the categories of an expense Ledger Account |
| W4 | `src/services/books/books.service.ts:309` (`linkExpenseCategory`) | stores the link; before it, may create the Ledger Account the category posts to |
| W5 | `books.service.ts:340` (`ensureExpenseCategoriesLinked`) | creates the offered categories (Repairs & Maintenance, Office, Other Expenses) |
| R1 | `accounting.service.ts:219` (`getChartOfAccounts`) | category names beside each account on the chart |
| R2 | `accounting.service.ts:312` (`createLedgerAccount`) | is there a category with this name |
| R3 | `books.service.ts:321` | the unlinked categories |
| R4 | `books.service.ts:329` | is a category linked to this built-in account |
| R5 | `books.service.ts:334` | is the name taken |
| R6 | `books.service.ts:385` (`resolveRef`, the `category:` kind) | **the posting step: which account an Expense or a Supplier Bill debits** |

A seventh read, `accounting-reports.service.ts:148` (the Expenses report's category names), was moved in step 1 because R9-27's mapping surfaced it (see R9-27 below).

### Three things the question did not say, which decide the size

1. **`resolveRef` cannot lose the `category:` kind by moving pm alone.** There are four producers of an `expenseCategoryId` line, and two of them are stock, not pm: `supplier-bill.service.ts:100` and `stock-books-adapter.ts:147` (a Supplier Bill debits its category's account). Stock may not read pm, and `stock-books-adapter.ts` has no allowlisted read of ExpenseCategory, so stock cannot resolve the account itself without a new crossing. The honest shape is: the books keep the `category:` kind and resolve it through a pm port (`ledgerAccountOf(db, companyId, categoryId)`, which links the category first when it is not linked). That removes the books' read and write, but it is a port on the posting path, called inside the posting transaction, for every Expense and every Supplier Bill.
2. **The "renamed" event does not exist in the code.** `updateLedgerAccount` never renames a category. It activates or deactivates the categories of an account (W3). The three events are: created, linked, activated or deactivated. The tests the ruling asks for would be those, plus the posting test.
3. **`ensureChartOfAccounts` ends with `ensureExpenseCategoriesLinked`.** Moved to pm behind a port that throws when unregistered (the pattern of every other port), it makes every test that reaches `ensureChartOfAccounts` need the module ports registered. 106 test files use the fake database; 20 register the ports today. A direct search finds 15 more that name the chart or a category and do not register (assoc 4, books 4, pm 5, hr 1, utility 1); the true number is higher, because `ensureChartOfAccounts` is also reached through `setBooksStartDate`, the catch-up and the Opening Balances. Slice 7a met exactly this with one test; this would be dozens.

### The count

| | |
|---|---|
| Production files | 10: a new port file, a new pm file, `books.service.ts`, `accounting.service.ts`, `accounting-reports.service.ts`, `ExpenseController.ts`, `demo-company.ts`, `pm-books-adapter.ts` (registration), `scripts/migrate-books-chart-of-accounts.ts` (registration), `known-code-violations.ts` |
| Functions | 13: 2 moved to pm (`linkExpenseCategory`, `ensureExpenseCategoriesLinked`), 5 new port methods (ensure linked, account created, account activated or deactivated, ledger account of a category, names by account), 6 changed in the books (`ensureChartOfAccounts`, `resolveRef`, `getChartOfAccounts`, `createLedgerAccount`, `updateLedgerAccount`, the Expenses report) |
| New tests | 6: created, linked, activated or deactivated, an Expense posted and its debit account asserted, a Supplier Bill posted and its debit account asserted, an unregistered port refused |
| Existing tests to touch | 15 at least, probably 25 to 40, each gaining the port registration |
| Allowlist | 2 entries removed (`accounting.service.ts -> model:ExpenseCategory`, `books.service.ts -> model:ExpenseCategory`) |

### The hours

| Work | Hours |
|---|---|
| The port, its registration, the loud refusal | 0.5 |
| Moving the two functions to pm | 0.5 |
| Rewiring the six books functions | 1.0 |
| `ExpenseController`, the demo seed, two scripts | 0.5 |
| The Supplier Bill path (decide, wire, check the transaction client is passed through) | 0.5 |
| Six new tests | 2.0 |
| The sweep of existing tests (registration; some will collide with their own mocks) | 1.5 (1 to 3) |
| Gates: tsc, architecture, full suite, golden master, mongo suites, a before and after dump of every Expense and Supplier Bill posting | 1.5 |
| Report and the ledger reviewer's findings | 1.0 |
| **Total** | **9.0 (7 to 13)** |

### The money risk

R6 is the line that picks the debit account of every Expense and every Supplier Bill. Three ways a mistake changes money:

- **A different account.** If pm's link logic differs by one rule from today's (the built-in name match, the next free account code, the unique key `category-<id>`), an unlinked category gets another Ledger Account, and every Expense on it posts there. The golden master only catches it for categories its seed exercises.
- **A link written outside the posting transaction.** Today the link is written with the same client as the posting, so a failed posting rolls the link back. The port must be handed the transaction client. If it is handed the global client, a failed posting leaves a Ledger Account and a link behind.
- **A missing registration.** If the port is unregistered in a job, a script or a webhook path, the posting throws. That is loud and it is the right failure, but it turns today's working path into a failure wherever registration was forgotten.

It is reversible (two functions and one port), as the question says. It is not small.

### What I did instead, and what stays

- R9-24 is untouched: the 2 allowlist entries, the 5 writes and reads R1 to R6 are exactly as they were.
- One read was moved, because R9-27 forced it (below): the Expenses report's category names. It is a read only, it is not on the posting path, and it goes in option (a)'s direction. If the owner later rules (b) or (c), the method is harmless and can be deleted in one edit.

---

## R9-27 (a): the two report files mapped by name

**Commit `14b9740`.**

### What changed

- `src/architecture/code-area-map.ts:85-91`: `services/report/accounting-reports.service.ts` is books, `services/report/stock-valuation.service.ts` is stock. No file moved. The rest of the folder stays unmapped.
- `src/architecture/known-unmapped.ts`: the two files leave the unmapped list. **54 to 52.** `unmapped-files.test.ts:40-42` pins 52.
- `src/services/books/ports/subledger-port.ts:70-79`: `StockSubledger.openLegacyItems(companyId, kinds?)`.
- `src/services/stock/stock-books-adapter.ts:131-132`: the stock adapter implements it by calling `openLegacyStockItems`, which stays in the (now stock) valuation file.
- `src/controller/admin/accounting/AccountingController.ts:212, 220, 322`: the three calls are now `stockSubledger().openLegacyItems(companyId)`, at the same three places, in the same order. The import of the stock file is gone.

### What the mapping surfaced: counted, nothing allowlisted

I wrote the expectation before reading the files: the one ExpenseCategory read the question names, and the books' import of the stock file. The mapping surfaced **3 keys, 4 sites**. One more than expected.

| Crossing | Sites | What became of it |
|---|---|---|
| books -> stock, `AccountingController.ts -> import:stock-valuation.service.ts` | 1 import | **Gone.** The port method above. |
| books -> pm, `accounting-reports.service.ts -> model:ExpenseCategory` | 1 read (`:148`) | **Gone.** `PmSubledger.expenseCategoryNames(db, companyId)` (`subledger-port.ts:224-231`, `pm-books-adapter.ts:212-217`): the same `where`, the same two fields. The report calls it at `accounting-reports.service.ts:149-150`. |
| stock -> shop, `stock-valuation.service.ts -> model:SaleProduct` | 2 reads | **Not gone. Not expected.** Moved, not removed: see below. |

**The stock -> shop crossing, stated plainly.** The valuation file read Shop Products twice (the never-opened items, and the names for the report). Mapped to stock, that is a stock -> shop crossing, and the rule forbids adding an entry. The two reads now live in `src/services/stock/stock.service.ts:145-213` (`unopenedStockItemIds`, `stockItemLabels`), a file that already carries the allowlisted entry `stock.service.ts -> model:SaleProduct` for the same reason (a Shop Product's stock is held by the stock area). The allowlist key is per file and model, so the count does not move, but the entry now covers 7 sites where it covered 5. This is the same route slice 1 took for `stockItemNames`. It is a judgement call and the orchestrator may prefer a recorded entry instead; I did not add one because the instruction was never to add one.

### The GET-triggered write

It stays, as ruled. Viewing the Opening Balances, confirming them, or running the health check still opens legacy stock items (creates OPENING batches). It is now the stock area's write, reached by port. Named Phase 1 item (ADR-034 class), recorded in the port's comment and in `stock-valuation.service.ts:31-40`.

### Tests

- New: `src/services/stock/legacy-stock-opening.test.ts` (6 tests): the port opens the Company's never-opened items that hold stock, once, and only the kinds asked for; another Company's, deleted, empty and already opened items are left alone; an unregistered stock area throws; the two moved reads; the report end to end.
- Added to `src/services/financial/pm-books-adapter.test.ts` (2 tests): `expenseCategoryNames` returns the Company's live categories and writes nothing; the Expenses report names an account by its categories, sorted, as before.
- New, permanent: `src/architecture/brief17-p21-slice7.test.ts`, "R9-27" (4 tests): the two files resolve to books and stock; a sibling still resolves to nothing; no allowlist entry was added; the books importing the stock file again fails; the reports reading ExpenseCategory again fails; the valuation file reading a Shop Product again fails.

### Could not verify

- That the new stock test's fixture is complete for the fake database (it follows `stock-postings.service.test.ts`, but it runs on the global client, as the WaafiPay suites do).
- That nothing else imports the stock adapter in a way that loads `@/lib/prisma` earlier than a test's mock expects. The adapter now imports the valuation file, which imports the client.

---

## R9-25 (a): the payment-rail port

**Commits `02908f4` and `5bf3d03`.**

### What changed

- New: `src/services/books/ports/payment-rail-port.ts`. A registry keyed by `PaymentRailKind`. One kind exists: `RENT_INVOICE`. A handler is `{ area, kind, finalizeApproval(tx, response, origin), handleSignedEvent(input), isExpectedRefusal(error) }`. `paymentRailHandler(kind)` throws when none is registered. One handler per kind; an unknown kind is refused at registration.
- New: `src/services/financial/waafi-payment-rail.ts` (pm). The handler is three one-line calls into pm's existing functions with the same arguments.
- `src/services/financial/pm-books-adapter.ts:561-563`: `registerPmBooksPorts()` calls `registerPmPaymentRail()`. That is the same composition point as every other port (`src/routes/books-module-ports.ts`, called by `src/index.ts`, the golden-master harness, the demo seed).
- `src/controller/public/WaafiPayWebhookController.ts`: the import of pm's service is gone. `:106-108` resolves the handler by the transaction's kind before anything is written; `:123-125` calls `rail.finalizeApproval` and `rail.isExpectedRefusal`; `:201-209` hands a signed event to `handleSignedEvent`; `:231-236` refuses the legacy callback inside the controller's own try when no handler is registered.
- `src/architecture/known-code-violations.ts`: the entry `WaafiPayWebhookController.ts -> import:waafi-invoice-payment.service.ts` is deleted. **Code allowlist 113 to 112.**

### Two things in the task that the code contradicts

1. **"The controller keeps its own refusals (M1: AMOUNT_REFUSED, terminal states)."** On `65a58c3` those refusals are not in the controller. They are in pm's `waafi-invoice-payment.service.ts`: the amount check in `handleWaafiPayHppWebhook`, the ended-transaction rule in `finalizeWaafiPayTransaction`. The controller's own refusals are the Company lookup, the signing secret, the signature, the duplicate-event check and the legacy token. I moved none of them, in either direction: behaviour identical was the instruction, and moving the amount check into the controller would be a change on the path that records a gateway Payment. If the owner wants the M1 refusals in the rail (the books), that is a separate piece of work for the ledger reviewer.
2. **"Keyed by the transaction's kind."** The `WaafiPayTransaction` row stores no kind, and adding a field was not in the ruling. Every row is a rent Invoice's (`invoiceId` is required), so `paymentRailKindOf` returns `RENT_INVOICE` for every event. It throws if a second kind is ever added to the list without the kind being stored on the row. So a second rail client needs one schema field first; the controller will not need to change.

### Failing loudly before registration

- **Signed webhook:** the handler lookup throws inside the controller's try, before the event is recorded as processed. The answer is 500 with the error logged. The provider delivers again, and the re-delivery is not treated as a duplicate.
- **Legacy callback:** `handleLegacyCallback` is returned without `await` (it always was), so what it throws leaves the controller as a rejected promise, not a 500. An existing test pins that for a finalize fault (`waafi-unrecorded-approval.rc5.test.ts:208`), so I left it. I therefore call `assertPaymentRailKindsHandled()` before that call, inside the try (`5bf3d03`): a logged error and a 500, with nothing read or written.

**Reported, not fixed:** that missing `await` means any unexpected error on the legacy path (a database error during finalize, for example) is an unhandled promise rejection under Express 4. It predates this work. It should go to the defect list.

### Tests

- New: `src/services/financial/waafi-payment-rail.r925.test.ts` (10 tests), through the real controller: the port's refusals; with the app's registration the legacy callback and the signed webhook each record exactly one Payment; a signed approval for another amount is still AMOUNT_REFUSED with its refusal row and stays refused; with no handler registered both paths answer 500, write nothing, and the same event delivered again after registration is recorded.
- Six existing suites drive the controller and now register pm's handler (4 lines each): `waafi-amount-refused.m1r2`, `waafi-late-approval.rc2`, `waafi-never-paid.rc4`, `waafi-overpayment.q45`, `waafi-status-race.rc4`, `waafi-unrecorded-approval.rc5`.
- Permanent, in `brief17-p21-slice7.test.ts`, "R9-25" (3 tests): no allowlist entry for the controller; the controller importing pm again fails; the port importing pm fails; the controller reading pm's Invoice fails.

### Could not verify

- `registerPmBooksPorts()` now imports pm's WaafiPay service, so every test that registers the module ports loads it (and with it `axios` and the WaafiPay client). I found no import cycle and no import-time side effect, but a test with a partial mock of one of those modules could behave differently. This is the most likely source of a surprise in the full suite.
- The signed-webhook tests mock the signature check. The path through the real signature was not driven.

---

## R9-26 (a): the three links on the WaafiPay row made opaque

**Commit `3b98c24`.**

### What changed

- `prisma/schema.prisma`, model `WaafiPayTransaction` (`:2979-2985`): the relations `invoice` and `tenant` are dropped. `invoiceId`, `tenantId`, `financialPaymentId` and the three indexes stay. `Tenant.waafiPayTransactions` and `Invoice.waafiPayTransactions` are dropped. **No stored document changes. No migration.**
- `src/architecture/known-violations.ts`: the three `WaafiPayTransaction.*` entries are deleted. **Schema allowlist 19 to 16. The books hold no schema link to a module.**
- `src/architecture/opaque-references.ts:40-59`: the three ids are declared opaque, each with its rationale (ADR-009, ADR-041(g)). **Opaque list 2 to 5.** This is the addition the ruling directs.
- **The mirror snapshot needed no edit.** The task said to update it. It covers kernel, core, platform and books models only (`schema-check.ts`, `MIRROR_SNAPSHOT_AREAS`); the two back-relations were on pm models and were never in it. `Company.waafiPayTransactions` is still there and still exists. A test pins both facts.

### The pm reads: nine, not four

The question named four includes. `waafi-invoice-payment.service.ts` had nine.

| Where (old line) | Function | Now |
|---|---|---|
| 959 | `finalizeWaafiPayTransaction` | `:951-963`: the row is read, then the whole Invoice by `row.invoiceId`, straight after, where the include read it. `tx` is `{ ...row, invoice }`, so every line after it is unchanged. |
| 1584, 1613, 1640, 1667 | `readWaafiPayTransactionStatus` | `:1578-1602` (`readWaafiTransactionWithInvoice`): one helper reads the row and then the same six Invoice fields by id, and returns them under `invoice`. The three re-reads call it. |
| 816, 834, 853, 873 | `resolveWaafiRefundTarget` | `:807-880`: the four includes loaded `invoice { id, balance }`. **Nothing read it.** The one caller uses `financialPaymentId` and `referenceId`. The four reads are removed, not rewritten, because an explicit read would be dead code on a money path. |

### The one behaviour difference

Only for a row whose Invoice no longer exists (nothing hard-deletes an Invoice except the purge script). Prisma used to fail such a read, because the relation was required. Now `finalizeWaafiPayTransaction` refuses it as `INVOICE_NOT_FOUND` (the check `if (!invoice || invoice.isDeleted)` was already there), the status answer carries `invoice: null`, and the refund lookup finds the row.

Two more things follow from dropping the relation, neither a posting change:
- Prisma no longer blocks a hard delete of an Invoice or Tenant that has WaafiPay rows. Only `src/prisma/purge-company-data.ts` hard-deletes them.
- The status response's `invoice` key is now the last key of the object. The golden master sorts keys, and JSON clients do not depend on order.

### The whole-repo search

I searched `src`, `scripts`, `prisma` and the tests for `waafiPayTransactions` and for every query on `waafiPayTransaction`. Results:
- `waafiPayTransactions`: the three schema lines (two now gone) and the snapshot's `Company` line. No code, seed, script or test names the back-relations.
- `include` or `select` of `invoice` or `tenant` on the row: the nine above and nowhere else. `PaymentController.ts:202, 210`, `scenario.ts:573-574` and `unit-handover.mongo.test.ts:819` use scalar fields only.
- No relation filter (`where: { invoice: ... }`), no `connect`, no `WaafiPayTransactionGetPayload`.

### Tests

- New: `src/services/financial/waafi-opaque-invoice.r926.test.ts` (13 tests): finalize records the Payment with the Invoice's Unit, Lease, billed amount and period; a missing or deleted Invoice is INVOICE_NOT_FOUND with nothing recorded; the status answer carries the six fields, read again after a finalize; the refund webhook finds its transaction by reference, by the provider's transaction id and by amount; an approved refund reverses the Payment.
- Permanent, in `brief17-p21-slice7.test.ts`, "R9-26" (5 tests): the row declares one relation, to Company; the three ids are still there; without the opaque declarations each id fails as a books -> pm link; declaring the relation again fails twice; the snapshot facts.

### Could not verify

- **`prisma generate` and `tsc`.** Dropping relations changes the client's types. I found no other user, but only the compiler proves it.
- The approved-refund test (`waafi-opaque-invoice.r926.test.ts`, the last one) runs the full refund through the fake database. No existing unit test did that through the webhook, so its fixture is the least certain of the new tests.

---

## The two owed items from the slice 7a ledger review

### S6-F2: done. Commit `b4e118a`.

`BooksSettings.utilitySupplierVersion` had two writers in two areas. Now `src/services/books/supplier-utility-version.ts` holds both writes: `markSupplierUtilitiesStale` (0) and the new `stampSupplierUtilityVersion` (`:27-34`). pm's `supplier-utility-repost.service.ts:44-48` asks the books whether the re-post is due (`supplierUtilityRepostDue`, the same expression it had inline, negated) and `:107-109` asks them to stamp it. The write is the same call, on the same row, at the same point. Two permanent tests pin that no other production file writes the field.

### 7A-F2 (a company id on three port calls): not done.

It is not small in a way I could prove. The reviewer's own caveat is that it changes what a screen shows whenever a journal line carries another Company's id, and that it must be paired with a before and after dump of the accounting screens. That dump needs a database. The describers also read two models with no `companyId` (LeaseTenant, PayrollLine), which must be filtered through their parent, and the describer tests seed rows without a Company. Half of it exists already: since Brief 15 C a `SourceRef` carries `companyId` and pm's reservation read is scoped by it. It remains owed.

---

## Counts, before and after

| List | Before (`65a58c3`) | After (`b4e118a`) |
|---|---|---|
| Code allowlist (`known-code-violations.ts`) | 113 | **112** |
| of which books -> module | 12 | **11** (`accounting.service` 9, `books.service` 1, `AccountingController -> payment-split` 1) |
| Schema allowlist (`known-violations.ts`) | 19 | **16** |
| of which books -> module | 3 | **0** |
| Unmapped files (`known-unmapped.ts`) | 54 | **52** |
| Opaque references | 2 | 5 (the three ids, as ruled) |
| Mirror snapshot | unchanged | unchanged |

Nothing was added to any shrink-only list.

**What still stands between P2-1 and closed:** the 11 code entries. 2 are R9-24. 8 are `accounting.service.ts` reads for the suggested Books Start Date (`getFirstActivity`, `previewSystemStart`). 1 is the AccountingController's import of the payment-split service. None of the last 9 was in this task.

---

## Every money-path change, for the ledger reviewer

1. **`finalizeWaafiPayTransaction`** (`waafi-invoice-payment.service.ts:951-963`): the Invoice is read by id in a second query instead of with the row. Same moment, same fields (the whole Invoice). Everything that uses it (the outstanding balance, the overpayment test, the allocation, the Payment's Unit, Lease, billed amount, month and period) is unchanged below that line. Please check: the null case, and that no path now reaches the posting with a stale or missing Invoice.
2. **`resolveWaafiRefundTarget`** (`:807-880`): four unused Invoice reads removed. Please confirm that nothing read `.invoice` on its result.
3. **The status read** (`:1578-1660`): not a posting, but it finalizes an in-flight approval when polled. The finalize call is unchanged; only the read around it changed.
4. **The webhook controller** (`WaafiPayWebhookController.ts:106-125, 201-209, 231-236`): the two calls into pm go through the registry. Same functions, same arguments, same error test. New: a 500 when no handler is registered.
5. **`supplier-utility-repost.service.ts:44-48, 107-109`**: the gate and the stamp of the one-time re-post are now two books functions. Same expression, same write.
6. **`AccountingController.ts:212, 220, 322`**: the opening of legacy stock items (which posts an opening Journal Entry for a costed Shop Product) is called through the stock port. Same function, same arguments, same order.
7. **`stock-valuation.service.ts:45-58`**: the list of items to open is read by a helper in `stock.service.ts`. Same `where`, Supplies first and then Shop Products, as before.

Not money: `expenseCategoryNames` (labels on the Expenses report), `stockItemLabels` (names on the Stock valuation report).

**No posting plan, account key, amount or ordering was edited.** No file under `src/services/books/` that plans or posts a Journal Entry was touched, other than the version stamp in item 5.

---

## What the orchestrator must do when compiling

1. **`npx prisma generate`** first. The schema changed (R9-26). Without it `tsc` reports the wrong errors.
2. `tsc --noEmit`. Most likely places for an error: `waafi-invoice-payment.service.ts:963` (the `{ ...row, invoice }` shape and the narrowing of `invoice` inside the transaction callback), `stock.service.ts:145-213` (the two `findMany` branches), `payment-rail-port.ts` (the handler type), `stock-books-adapter.ts:132`.
3. The architecture test (`src/architecture`). Expect the new file `brief17-p21-slice7.test.ts` (14 tests), 0 new crossings, 0 stale entries.
4. The WaafiPay suites and the three new test files, then the full suite.
5. The golden master: must stay 28/31. The WaafiPay steps (the pay calls, the webhook, the refund, the status calls) and the Opening Balances, health check and Stock valuation steps all run through changed code.
6. No index script and no data script is needed.

## What I did not do

- R9-24 (over the limit; estimate above).
- 7A-F2 (above).
- I read `CONTEXT.md` and the decision records that bear on this work (ADR-001, 009, 010, 011, 018, 019, 020, 021, 041, 045, 048), not all 51 files in `docs/decisions/`.
- No server, database or port was touched. Nothing was committed to `phase-0/boundaries` or `main`. No force-push. This report is not committed.

## Commits

| Hash | What |
|---|---|
| `14b9740` | R9-27: the two report files mapped; the stock port method; the category names through the pm port |
| `02908f4` | R9-25: the payment-rail port, pm's handler, the controller, the allowlist entry removed |
| `5bf3d03` | R9-25: the legacy callback's missing-handler refusal made a clean 500 |
| `3b98c24` | R9-26: the schema, the opaque list, the nine pm reads |
| `b4e118a` | S6-F2: one writer for the version field |

31 files changed, 1,200 insertions, 159 deletions.
