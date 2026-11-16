# Ledger review: Brief 17, P2-1 slice 7 (`spike/b17-p21s7`)

**Reviewed:** `git diff 65a58c3..b4e118a` in `C:\dev\sukaan-wt\b16-aa`, five commits (`14b9740`, `02908f4`, `5bf3d03`, `3b98c24`, `b4e118a`). Read only. Nothing compiled or run (no `node_modules`). `copyData.js` not opened.
**Method:** I read the diff, the full controller, the WaafiPay service at the tip and at the base, the registration points, the delete paths, the architecture lists and the new tests, and formed the view below. Only then did I read the builder's report (`p21s7-report.md`). It agrees with what I found. Where it understates something, I say so.

**Verdict: LAND AFTER FIXES.** The fixes are C1 (the gates, which nobody has run) and the two record corrections F4 and F6. No money-path code change is needed before landing. F2 and F3 are older defects that this slice did not cause. They go on the defect list with an owner, and neither one blocks the slice.

---

## Condition before landing

**C1 (blocking). Nothing has been compiled, generated or run.** The schema changed (two relations and two back-relations dropped), so the Prisma client types change. The orchestrator must run, in this order: `prisma generate`, `tsc --noEmit`, the architecture test, the WaafiPay suites and the three new test files, the full suite, and then the golden master. The golden master must stay at 28 of 31, with **the same three files differing as on `65a58c3`, line for line**. "28 of 31" on its own is not enough: a different three would pass a count check and still be a regression. Everything I conclude below assumes `tsc` agrees with my reading.

---

## Findings

### F1. None at High. The money path is unchanged on every route I traced.
Here is what I traced, so that "no finding" can be checked:
- **Same Payment, same amount, same invoice, same tenant.** `finalizeWaafiPayTransaction` (`waafi-invoice-payment.service.ts:951-963`) reads the row and then the whole Invoice by `row.invoiceId`, at the same point where `include: { invoice: true }` read it. The Payment takes `invoiceId` and `tenantId` from the row (`:1164-1165`) and Unit, Lease, billed amount and period from that Invoice, exactly as before. Prisma's MongoDB connector runs an `include` as a separate query anyway, so the old read was never atomic with the row read. Being stale-or-not is therefore unchanged.
- **Invoice balance.** It is not written from the read outside the transaction. `recordPaymentInBooks` recomputes the Invoice totals inside the Payment's transaction (`rent-postings.service.ts:314`). The order of postings is untouched: cash-and-bank, then books, then the row marked COMPLETED, all inside `withCashAndBankTransaction`.
- **Idempotency.** These are unchanged: the COMPLETED short-circuit, the `existingPayment` check outside and inside the transaction, the AMOUNT_REFUSED re-read inside the transaction, the partial unique index, and the duplicate-event check at the controller (`WaafiPayWebhookController.ts:184`). A webhook delivered twice, and a callback racing a webhook, take the same code as on the base.
- **Refusals.** Company resolution, signing secret, signature and legacy token stay in the controller, unchanged. The amount check and the ended-transaction rule stay in pm (`:1812-1868`, `:974-1021`), unchanged. The new `isExpectedRefusal` is the old predicate word for word (`waafi-payment-rail.ts:22`).
- **Registration (question 2).** `registerBooksModulePorts()` runs at module load in `src/index.ts:39`, before any request can arrive. The golden master also calls it (`scripts/golden-master/scenario.ts:86`), and so does the demo seed (`demo-company.ts:219`). With no handler:
  - **Signed path:** the lookup throws at `:205`, inside the try, before `recordWaafiWebhookEvent` (`:211`). Nothing is written before the dispatch, so the provider's re-delivery is not treated as a duplicate.
  - **Legacy path:** `assertPaymentRailKindsHandled()` (`:235`) throws before `handleLegacyCallback`. Inside that function the handler is resolved (`:108`) before the `rawResponse` update (`:112`).

  So no marker and no status change happens before the dispatch on either path. A webhook that arrives before registration costs a retry, not a payment. Note that `rawResponse` is not a deduplication marker either way: `storedWaafiApproval` treats it as an approval still waiting to be recorded, not as a sign that one was.
- **The four removed includes (question 4).** `resolveWaafiRefundTarget` has one caller (`handleWaafiPayHppWebhook`, `:1720`). That caller reads `financialPaymentId` and `referenceId` and nothing else. The result is never spread onward. The refund amount comes from the payload or `payment.amount`, and the reversal reads the Invoice through the Payment (`reverseFinancialPaymentForRefund`, `:591`). So the target, the amount and the posting are unchanged.

### F2. Medium (older, the builder found it). An unexpected error on the legacy callback is an unhandled rejection that can stop the API process.
- **Where:** `src/controller/public/WaafiPayWebhookController.ts:236`, `return handleLegacyCallback(req, res, settings);` with no `await`.
- **Scenario:** a legacy `?token=` approval arrives and the database errors during finalize (a write conflict that runs out of retries, a timeout, or a plain `Error` from the posting path). `handleLegacyCallback` rethrows it (`:131`). Because nothing awaits the call, the `catch` at `:237` never sees it. Express 4 ignores the rejected promise, so no response is sent. Under Node 15 or later, an unhandled rejection exits the process by default, and I found no `unhandledRejection` handler in `src`.
- **What that means for money:** the money is not lost. The approval is already stored in `rawResponse` (`:112`), `finalizeWaafiApprovalOrAlarm` writes the WAAFI_APPROVED_NOT_RECORDED row before it rethrows (`waafi-invoice-payment.service.ts:188-197`), and poll and reconcile retry. But a single database error on the payment path takes the API down for every Company.
- **Fix:** change it to `return await handleLegacyCallback(...)`, so the error becomes a logged 500 and the provider re-delivers. This changes behaviour, so it ships separately with its own reviewed golden-master delta, and `waafi-unrecorded-approval.rc5.test.ts:208` (which pins the rejection today) changes with it. It does not block this slice. This slice did not make it worse: its own missing-handler case was moved inside the try (`5bf3d03`), which is correct.

### F3. Medium (older, now in the books' own file). The re-post stamp is a lost update, so a stale mark can be skipped.
- **Where:** `src/services/financial/supplier-utility-repost.service.ts:43` reads `settings`, and `:108` calls `stampSupplierUtilityVersion(db, settings.id)`. That function (`src/services/books/supplier-utility-version.ts:33`) writes the version without any condition.
- **Scenario:** the catch-up's re-post starts and reads version 0. While it walks the Invoices, a user changes a Utility Provider's Supplier or buying rate. `UtilityCompanyController.ts:519` then calls `markSupplierUtilitiesStale`, which writes 0 again. The re-post finishes with nothing failed and stamps 1. The second change is never re-posted. Invoices issued under the old Supplier or rate keep the old Supplier share, and the Supplier payable on the trial balance stays wrong with no alarm.
- **Question 7:** b4e118a itself is correct. Both writes of the field are now in one books file, the stamp is the same write on the same row at the same point, and the gate is the same expression (I checked `!settings?.booksStartDate || v >= V` against `!settings || !supplierUtilityRepostDue(settings)`). It does not write a version twice and does not skip one any more than the base did. The skip above is older.
- **Fix:** now that the books own the writer, the fix is a compare-and-set that stamps only the value that was read: `db.booksSettings.updateMany({ where: { id: settingsId, utilitySupplierVersion: <value read> }, data: { utilitySupplierVersion: UTILITY_SUPPLIER_VERSION } })`, with the value passed in by the re-post. When the count is 0, the version stays stale and the next catch-up runs again. A test should pin the race. It can land in this slice or the next one. It is not a blocker.

### F4. Low. The missing-Invoice case changes the webhook's answer, not only finalize, and the report should say so.
- **Where:** `waafi-invoice-payment.service.ts:963` and `:1080-1082`, together with `:1890-1899` (signed) and `WaafiPayWebhookController.ts:125` (legacy).
- **Before:** the relation was required, so a row whose Invoice had been hard-deleted failed the `include` with a plain Prisma error, at the row read itself. On the signed path that error was rethrown, the provider got a 500, the event was not recorded, and the provider re-delivered indefinitely (one alarm row per delivery). On the legacy path it was an unhandled rejection (see F2).
- **Now:** it is `WaafiPayInvoiceError("INVOICE_NOT_FOUND")`, which both paths treat as an expected refusal. The signed webhook answers 200 and **records the event as processed**. The legacy callback answers 200. A COMPLETED row with a missing Invoice now short-circuits as already completed instead of throwing.
- **Can money be taken and left unrecorded with no alarm (question 3)? No.** On the signed, legacy and synchronous paths, `finalizeWaafiApprovalOrAlarm` writes the WAAFI_APPROVED_NOT_RECORDED row before the error is classified. The row stays in flight, so reconcile keeps retrying it, with its own WAAFI_RECONCILE_FINALIZE row. The poll path calls finalize without the alarm wrapper and answers 500, as before. This case is only reachable after a hard delete (F5).
- **Fix:** record it. Add the change in the HTTP answer to the report's "one behaviour difference", or to the known-bugs list. No code change.

### F5. Low. Nothing now blocks hard-deleting an Invoice or Tenant that has WaafiPay rows, and no test guarantees soft delete only.
- **Where:** `src/prisma/purge-company-data.ts:70` (`invoice.deleteMany()`) and `:82` (`tenant.deleteMany()`). That script never deletes `WaafiPayTransaction` at all.
- **Who can hard-delete (question 5):** a search of `src` and `scripts` finds no other `invoice`/`tenant` `delete` or `deleteMany` outside tests. The app soft-deletes (`isDeleted`). Before this slice, Prisma's emulated Restrict on the required relation would have stopped the purge at Invoice whenever WaafiPay rows existed. Now the purge succeeds and leaves orphan rail rows. Their `invoiceId` points at nothing, and `getWaafiPayTransactionStatus` returns `invoice: null` for them.
- **Fix:** make the purge delete `WaafiPayTransaction` before `Invoice`. Then add a permanent architecture or grep test: no production file outside the purge script calls `delete`/`deleteMany` on Invoice or Tenant. That turns "nothing hard-deletes" from an observation into a guarantee.

### F6. Low. The stock-to-shop reads were moved under an existing allowlist key, which is honest in substance but now hidden by the key.
- **Where:** `src/services/stock/stock.service.ts:145-213` (`unopenedStockItemIds`, `stockItemLabels`), covered by `src/architecture/known-code-violations.ts:100` (`stock.service.ts -> model:SaleProduct`).
- **Judgement (question 6):** this does not add a crossing to the system. Before, the two reads sat in an unmapped (unchecked) file. Now they sit in a checked file whose entry already names this exact edge: the stock area holding a Shop Product's stock. The set of area edges is the same, and nothing was added to any list. The cost is that the key is per file and model, so the entry now covers 7 sites where it covered 5, and whoever removes it later has more to unwind. That is the "hidden widening" risk. The builder disclosed it (report line 103), and slice 1 took the same route.
- **Fix:** amend the entry's `reason` to name `unopenedStockItemIds` and `stockItemLabels`, or the site count, so the extra sites are visible on the list itself. Do not add a separate entry.

### F7. Low. Company scoping on the new reads by id is unchanged, but the poll finalizes before it checks who is asking (older).
- **Where:** `waafi-invoice-payment.service.ts:963` and `:1590` read `invoice` by `id` only. So did the relation. The id is the row's own, set when pm started the transaction against a Company-scoped Invoice. On valid data, nothing can resolve to another Company's Invoice, and no write uses a Company other than `tx.companyId`.
- **Older detail:** the status controllers (`WaafiPayInvoiceController.ts:89-90`, `TenantInvoiceController.ts:291-292`) check `companyId`, `tenantId` and `invoiceId` **after** `getWaafiPayTransactionStatus`, which may already have finalized a stored approval. Anyone polling another Company's reference therefore triggers that Company's own, correct finalize. Nothing is recorded against the wrong Company, but the order is wrong.
- **Fix (defence in depth, optional):** add `companyId: row.companyId` to the two Invoice reads. On valid data this changes nothing. Separately, check `companyId` before the finalize in the poll, as its own change with its own golden-master delta.

### F8. Low. The tests prove the pass-through and the refusals, but leave postings and some edge cases to the golden master.
What is proven well:
- with no handler, both paths answer 500, write nothing and record no processed event, and the re-delivery after registration records exactly one Payment;
- a signed approval for the wrong amount is still AMOUNT_REFUSED and stays refused;
- the refusal predicate is identical;
- the six Invoice fields are still under `invoice`, read again after a poll finalize;
- the refund target is found by reference, by the provider's transaction id and by amount, and an approved refund reverses the Payment;
- `openLegacyItems` is idempotent and respects kinds and Company;
- the architecture negatives fail the build.

What is weak or missing:
- `waafi-payment-rail.r925.test.ts` checks the Payment count, the amount and the money Account balance. It **does not check the journal lines or their order**. Identity of postings rests on the golden master.
- `waafi-opaque-invoice.r926.test.ts` tests INVOICE_NOT_FOUND on `finalizeWaafiPayTransaction` directly. **No test drives a missing Invoice through the controller** and checks that the WAAFI_APPROVED_NOT_RECORDED row exists and what HTTP answer comes back (F4).
- The refund event is not driven through the controller and port; it goes straight to `handleWaafiPayHppWebhook`. The port is a one-line pass-through, so the risk is small.
- The signature check is mocked in every new suite.
- `legacy-stock-opening.test.ts` seeds only cost-missing items. **A costed Shop Product, which posts an opening Journal Entry, is not exercised**, so the one posting this port triggers is not asserted.
- The S6-F2 single-writer test looks for files that name the field. A write through a spread `data` object would get past it. I found none.
- No new concurrency test. The race suites (`waafi-status-race.rc4`) still run, now with the handler registered.

**Fix:** add a controller-level missing-Invoice test that checks the alarm row and the status code, and an opening test with a costed Shop Product that checks its Journal Entry. Neither blocks landing if the golden master is unchanged.

---

## The remaining questions, answered

**Question 6, R9-27 behaviour.** `stockSubledger().openLegacyItems(companyId)` calls `openLegacyStockItems(companyId, undefined)`. The default `kinds` applies, so the call is the same as before. It runs at the same three places in `AccountingController.ts` (`:212`, `:220`, `:322`), in the same order. The `where` clause, the read order (Supplies, then Shop Products, run one after the other) and the per-item `withStockTransaction` are unchanged, so it makes the same writes, in the same transactions, with the same idempotency (`stockOpenedAt`). `stockItemLabels` maps fields the same way, including the `baseUnit ?? unitOfMeasure` fallback. `expenseCategoryNames` uses the same `where` and fields; `?? null` is harmless because the caller skips falsy ids. The stock valuation, the trial balance and the P&L read the same rows.

**Question 8, the lists.** Nothing was added to a shrink-only list.
- **Removed, and each is gone from the code:**
  - the controller's import of `waafi-invoice-payment.service.ts` (the file now imports only `@/lib/prisma`, the logger, the books' port and the books' WaafiPay services);
  - `WaafiPayTransaction.invoice` and `.tenant` (the relations are gone from the schema);
  - `.financialPaymentId` (now opaque);
  - the two unmapped files (now mapped).
- **Added: three opaque references.** R9-26 (a) rules them, and they match ADR-009's opaque `sourceId` and ADR-041(g)'s rule for module-pointing dimensions. Each has a rationale, and the slice's test proves that removing a declaration fails the build.
- The mirror snapshot really is unaffected: the back-relations were on pm models.

**Question 9, the golden master: what could move.**
- `02-payment-allocation/waafipay.json` and `waafipay-m1-probes.json`: the status responses, if `invoice` were read at a different moment or came back null. The key order does not matter, because canonicalisation sorts keys (`canonical.ts:15`).
- Any WaafiPay step, if the harness ever ran without registration. It doesn't: the harness registers at `scenario.ts:86`, after the controller imports at `:75-79`, so load order is unchanged.
- The Opening Balances, health check and Stock valuation outputs, if the opening ran differently. It runs the same function.
- The Expenses report, if the category order changed. The names are sorted.

I see no change that should move any of these. If one moves, treat it as a regression.

---

## Older and unchanged, noted only
- The payment's allocation (how it splits across deposit, rent and utilities) is computed from the Invoice read **outside** the transaction (`:1103`), and the same stale allocation is reused when a write conflict re-runs the transaction. The Invoice totals themselves are recomputed inside. This slice preserved the behaviour exactly. It belongs to the Phase 1 financial-document rework.
- 7A-F2 (a Company id on three port calls) is still owed, as the builder reports.
