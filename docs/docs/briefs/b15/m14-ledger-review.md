# Brief 15 G (M14): independent ledger review

**Reviewed:** sukaan-api `spike/b15-m14` @ `66446c7` (fix) and `438e749` (tests only), against `ee28fae`.
**Reviewer:** independent ledger reviewer (Opus), read-only. I read the code from git objects only. I ran no test, server or database. The mongod tests need a mongod, which this review may not start, and no worktree open to me has vitest installed. Everything below on "fail/pass" is reasoned from the code, not run.
**Line numbers** are at `66446c7` unless marked.

## Verdict: ACCEPTED WITH FINDINGS

The bulk path is fixed as claimed:
- The number, the Invoice and its Utility Charges are now one transaction (`bulk-invoice-generate.service.ts:671-705`). A stop between them leaves nothing behind.
- The new index refuses a concurrent second charge, and that refusal is answered as the existing 409 overlap message.
- No ledger non-negotiable is broken. No Fund, Book, deposit or transfer logic changed. Nothing is deleted or edited.

One finding (F1) should be closed before `indexes-up` adds this index to any database with real users. The index turns the single-create race from a duplicate charge into an Invoice without its charge that is never posted.

## Findings

### F1 (MEDIUM, new failure mode on an untouched path; this is the builder's finding 1): the single-create Invoice can now be left without its charge, unposted, behind a 500
`src/controller/admin/financial/InvoiceController.ts:480-520`
- The order of writes is unchanged:
  1. the number is taken through the global client (`:480`);
  2. `prisma.invoice.create` (`:483`);
  3. the charges are created one at a time (`:515`);
  4. the waiting charges are attached (`:518`);
  5. the Invoice is posted (`:520`).
- Before this change, two concurrent creates for the same Unit, type and period both passed the overlap check and left two charges. The Invoice was then posted.
- With the index, the second create's charge insert at `:515` throws P2002. Nothing maps that error, so it goes to the outer catch, which answers `500 "Failed to create invoice"`.
- The second Invoice has already been committed by then, with its `waterAmount` / `electricityAmount` / `totalAmount` but **no UtilityCharge behind it**. `syncInvoiceBooksNow` (`:520`) is never reached, so:
  - there is no Journal Entry for it;
  - there is no PostingFailure alarm either (M4), because the posting was never attempted, so it did not fail.
- The user sees a failure, yet a receivable Invoice now exists outside the books. That is a half-write, and it is quieter than the double charge it replaces.
- A process stop between `:483` and `:515` still leaves the original G4 state on this path.
- **Fix:** give `createInvoice` the same `withCashAndBankTransaction` wrapper as the bulk run (number, Invoice and charges in one transaction), and map `isUtilityChargePeriodTaken` to the 409 overlap refusal.
- The seed has the same shape (`src/prisma/demo-company.ts:648-675`). That is seed-only, so it is INFO.

### F2 (LOW, new): moving an Invoice's period can meet the index after the Invoice is already updated
`InvoiceController.ts:883` (the invoice update), then `:910-914` (`utilityCharge.update` of `periodStart` / `periodEnd`).
- The overlap check at `:853-869` refuses a sequential collision with a 409.
- A concurrent collision gets P2002 at `:911`, which is unmapped and answers 500. It arrives after the Invoice row has been updated, and before the books re-sync at `:918`.
- The result is an Invoice whose period and amounts were changed, with charges and a Journal Entry that no longer match it. This needs a race, so it is rare.
- **Fix:** the same transaction as F1, or put `:883` and `:910-914` in one transaction.

### F3 (LOW to MEDIUM): the index is narrower than the overlap rule (this is the builder's finding 2, plus one more case)
`src/lib/partial-unique-indexes.ts:49-60`
- The key is the exact `periodStart` instant. The overlap check (`utility-charge.service.ts:347-357`) is a range test.
- Two cases still race through the index:
  - **(a) Overlapping periods with different starts.** The overlap check catches them in sequence, but not when two writes run at once.
  - **(b) The same month stored at different instants.** The code already says this happens: `utility-charge.service.ts:276`, "charges entered elsewhere may be stored at UTC rather than local midnight". The bulk run uses `parseYmd` → local `startOfDay`, while `recordUtilityCharge` stores what it is given. A concurrent bulk run and single entry for the same month can therefore still leave two charges.
- Section A (timezone) changes how the business day is computed. Charges written after A lands may carry a different instant from older ones for the same month. In sequence this is still caught by the overlap check. Under a race it is not.
- **Fix (later):** normalise `periodStart` to the business-timezone month start before every write, or lock a claim document per Unit, type and month inside the transaction.
- The index never refuses a charge that the overlap check would allow: an equal start always overlaps. So this finding is about what the index misses, not about wrong refusals.

### F4 (MEDIUM, release step): one shared cutoff T for an index added after the others
`partial-unique-indexes.ts:66-69`, `:116-130`, `:181-184`; `src/config/uniqueness-cutoff.ts`
- M14 joins `PARTIAL_UNIQUE_INDEXES` and uses the single `UNIQUENESS_CUTOFF`. That value must equal the release-window start of the release that created M1/M2.
- On a database where M1/M2 already exist with an earlier T, the M14 index covers every charge created since that T. One duplicate since then (which is exactly what this defect produces) makes the step refuse with `DUPLICATES`.
- That message says "the cutoff is set too early". But moving T would make M1/M2 report `CONFLICT`, and the rules forbid removing historical duplicates. **That database then has no supported way to take the index.**
- No production exists (ADR-049), so today the exposure is the cut and the demo database. The demo seed path (`demo-company.ts`) does not apply indexes. So in the demo the race protection exists only if `indexes-up` is run against it.
- **Fix:** give each index its own cutoff (or `introducedAt`), so a later index never re-covers older history. Or put a dry-run duplicate check for UtilityCharge into the release runbook before the step.

### F5 (LOW, unchanged from before): the books posting stays outside the transaction
`bulk-invoice-generate.service.ts:713-714`; `src/services/financial/rent-postings.service.ts:206-223`
- If the posting fails, `syncInvoiceBooksNow` catches it, logs it and raises the M4 PostingFailure alarm. It never fails the caller. That is the same as before the fix (before: create at `ee28fae:648`, post at `:683`).
- A process stop **between the commit (`:705`) and `:714`** leaves a committed, unposted Invoice with no alarm row. It is picked up only "on its next change or Payment". This is also unchanged.
- The function the fix copies, `invoicePendingUtilityCharges`, posts **inside** its transaction (`utility-charge.service.ts:241`), so the copy is partial. Posting with `syncInvoiceBooks(tx, …)` inside the transaction would close this. `attachPendingUtilityCharges` already re-posts in its own transaction (`addChargesToExistingInvoice`, `:177`).
- Recommended, not blocking.
- `attachPendingUtilityCharges` after the commit is safe. If it does not run, the waiting charges stay waiting and their totals stay untouched, because the attach is a single transaction.

### F6 (INFO, an improvement with a contention cost): the invoice-number counter
`bulk-invoice-generate.service.ts:672`; `src/services/books/document-numbering.ts:60-84`
- The `$inc` now goes through `tx`. A rollback, whether from a P2002 refusal, a thrown charge or an exhausted retry, **takes no number**. Before the fix, a failure after `ee28fae:645` burned a number on the global client.
- So the fix creates no new gap. The remaining gap sources are unchanged: the `isTaken` skip, and the first-use P2034 retry.
- The counter is created outside the transaction at its floor. The tests correctly allow that (`lastNumber === 0`).
- **Cost:** every invoice transaction now writes the one counter document, so concurrent bulk runs and invoice creations write-conflict.
  - `withCashAndBankTransaction` retries 5 times (`cash-and-bank-posting.service.ts:228-235`).
  - An exhausted P2034 is rethrown at `:708` and escapes `bulkGenerateInvoices`. The remaining leases are then not processed and the request fails, while the earlier leases have committed.
  - Each Invoice is still whole, and a re-run is safe: rent coverage plus the overlap check plus the index.

### F7 (INFO, correct): the 409 mapping
`utility-charge.service.ts:27-42`, `:419-421`; `bulk-invoice-generate.service.ts:560-569`, `:706-710`
- `isUtilityChargePeriodTaken` requires code `P2002` and that the target (or, failing that, the message) contains the M14 index name.
- The only other unique index these writes can meet is `Invoice_companyId_invoiceNumber_key` (`schema.prisma`, Invoice `@@unique([companyId, invoiceNumber])`). Its P2002 does not match, so it is rethrown, not mis-mapped. No other index name contains the M14 name as a substring.
- A losing concurrent transaction first gets P2034 (retried). Its retry then gets P2002 against the committed winner. That retry ordering is sound.
- The refusal rolls back the whole lease Invoice, rent included. That is the same outcome as a sequential refusal from `prepareUtilityCharge` (`:624-626`), which also returns before anything is written.
- `periodTakenRefusal`'s fallback type `"WATER"` (`:568`) is unreachable in practice, because a P2002 needs a prepared charge. It would only ever mislabel the message.

### F8 (LOW, existing behaviour, now also enforced by the database): a cancelled Invoice's utility can never be re-billed for that period
`InvoiceController.ts:952-957`; `utility-charge.service.ts:461-469`
- Cancelling an Invoice does not touch its charges. They stay `isDeleted: false` with the cancelled `invoiceId`.
- `deletePendingUtilityCharge` refuses an invoiced charge (`:466-468`).
- So the correction "reverse, then issue a new document" cannot re-bill that utility for the same period. The overlap check already refused it. The index now refuses it too.
- When the reversal path is built, it must release the charge by soft-deleting it (which frees the index slot: tested). Relaxing the overlap query alone will not be enough.
- The index itself refuses nothing legitimate:
  - a soft-deleted charge frees its slot;
  - two utility types are two keys;
  - charges before T are outside it;
  - zero-amount reading-only charges are counted, as they already are by the overlap check.

## The tests

**Expected to fail on `438e749`:**
- `bulk-invoice-m14.test.ts`:
  - case 1 fails, because the Invoice survives the injected throw and a number is taken;
  - case 3 fails, because the old code opens no `$transaction`, so the wrapper never fires and the charge is created;
  - case 2 is a characterisation case and passes on both commits.
- `bulk-invoice-m14.mongo.test.ts`:
  - case 1 fails (the index is not in the list);
  - case 2 fails (two charges, two Invoices);
  - case 3 fails (the Invoice survives);
  - case 4 fails (a second identical create succeeds).

**Expected to pass on `66446c7`:**
- The race case needs both parts of the fix:
  - with the transaction but no index, the retried loser writes a second charge;
  - with the index but no transaction, the loser's Invoice survives the P2002 and the run throws.
- I have **not** seen a run of the mongod suite (no builder report exists yet in `docs/briefs/b15/`). The real shape of Prisma's P2002 inside an interactive Mongo transaction is proven only by that suite. The unit case 3 fakes it.

**Edits the tests would miss:**
- Removing or misordering `syncInvoiceBooksNow` / `attachPendingUtilityCharges` (`:713-714`). The posting is mocked in the unit test and never asserted in the mongod test.
- The `recordUtilityCharge` mapping (`utility-charge.service.ts:419-421`). It is untested, so a revert would answer 500, not 409.
- A foreign P2002 (e.g. on the invoice number) being wrongly swallowed as the overlap refusal. There is no negative case.
- Both `InvoiceController` paths (F1, F2).
- The same month at a different instant, and different-start overlaps (F3).
- The real cutoff (F4). The test applies the indexes with T = 2020-01-01, before all its data.
- `companyId` being dropped from the key. This is harmless for safety, but nothing checks it.

## Summary
- Claims 1 and 2 hold. No bulk money path can now leave an Invoice without its charges, or charges without their Invoice. The counter burns no number on a rollback.
- The posting after the transaction behaves as before: alarmed on failure, unalarmed on a process stop (F5).
- Close F1 (and preferably F2) before the index reaches a database with users.
- Schedule F3, F4 and F8 with the Phase 1 money rework.

## Re-review (F1, F2): `66446c7..b36cd8e`

**Reviewed:** `7d69a0f` (tests only) and `b36cd8e` (fix), read from git objects only (`git -C`; the `b15-rev-m14` worktree does not exist, so no worktree was moved). Nothing was run. Line numbers are at `b36cd8e`.

### Verdict: ACCEPTED (F1 and F2 closed). One condition: the slot run.
The builder's report (`m14-report.md`) says the fail-first and mongod runs are still pending. The acceptance below is reasoned from the code. It becomes final when the slot shows both of these:
- the four new cases fail on the `66446c7` code;
- everything passes on `b36cd8e`.

### F1: closed
`InvoiceController.ts:487-529`
- These now run inside one `withCashAndBankTransaction`:
  - `generateInvoiceNumber(companyId, tx)`;
  - `tx.invoice.create`;
  - every `tx.utilityCharge.create`.
- A P2002 on the M14 index rolls back all three. It is mapped by `isUtilityChargePeriodTaken`, so only the M14 index name matches (review F7). The request is then answered `409` with the existing overlap message. No Invoice, charge or number is left behind.
- Any other error is rethrown to the outer catch, which answers 500, as before. That includes a P2002 on the invoice number.
- A process stop before the commit now leaves nothing. Before the fix it left the original G4 state.

### F2: closed
`InvoiceController.ts:899-939`
- The Invoice update and every charge period update run in one transaction. A P2002 on the index leaves both the Invoice and its charges as they were, and the answer is `409`.
- The existing Journal Entry therefore still matches the Invoice.
- `periodTakenRefusal` is passed each charge's `id`. It excludes that charge (`id: { not }`), so a charge being moved is never reported as holding its own slot.

### Shared `periodTakenRefusal`
`utility-charge.service.ts:44-68`
- It is the same query as the bulk-local copy, except that `unitId` now comes from each charge rather than from one argument.
- The bulk caller's prepared charges all carry the lease's `unitId`, so the bulk path is unchanged.

### Non-race path: no behaviour change found
- **createInvoice:**
  - The same validations and early returns come before the transaction.
  - The Invoice data is the same, field for field, including amounts, status, period and number.
  - The same charges are written.
  - After the commit, the order is the same: `attachPendingUtilityCharges` (`:531`), then `syncInvoiceBooksNow` (`:533`), then the re-fetched `201` body.
- **updateInvoice:**
  - The same data is written.
  - After the commit it runs `syncInvoiceBooksNow` (`:942`), then the rent-schedule syncs and the `200` body, as before.
- **Two side effects of moving into the transaction, both acceptable:**
  - A rollback no longer burns an invoice number. This matches review F6.
  - A write conflict (P2034) is now retried up to 5 times, where before it could not occur.
- **INFO, not new:** on a retry, `updateInvoice` re-applies `paidAmount`, `balance` and `status`, which were computed from the `existing` row read before the transaction.
  - A Payment committed concurrently would be overwritten. The non-transactional write before the fix had the same lost update.
  - The fix narrows this race rather than widening it. It belongs with the Phase 1 money rework.

### Posting: exactly once
- On both paths the posting runs once, after the commit:
  - `syncInvoiceBooksNow` is outside the transaction body, so a P2034 retry cannot repeat it;
  - the `409` returns before it, so a refused write posts nothing.
- `attachPendingUtilityCharges` re-posts inside its own transaction only when it attaches waiting charges, and the sync that follows then re-syncs. This order is unchanged from `66446c7`.
- Review F5 (posting outside the transaction, with no alarm on a process stop between the commit and the post) now applies to `createInvoice` and `updateInvoice` as well. It is unchanged, recommended and not blocking.

### Would the tests fail on `66446c7`? Yes, all four
- **Unit F1 and F2** (`bulk-invoice-m14.test.ts`): `meetIndex` wraps only the transaction client. The old controller opens no `$transaction`, so the wrapper never fires:
  - F1 answers 201, not 409;
  - F2 answers 200, not 409.
- **Mongod F1:**
  - Both creates pass the held overlap check.
  - On the old code, the loser's Invoice is committed and then its charge meets the index. The results are `[201, 500]`, with 2 Invoices.
  - The test expects `[201, 409]` and 1 Invoice, so it fails.
- **Mongod F2:**
  - The competitor is committed after the overlap check (`onArrive`).
  - On the old code, the Invoice update (`notes: "moved"`) is committed before the charge update meets the index. The answer is 500, and the Invoice has changed.
  - The test expects 409 and an unchanged Invoice, so it fails.
  - The test's dates are consistent: `day()` is UTC midnight, the same instant as the coerced `"2025-04-01"`, so the index really is met.
- **Still untested:**
  - that the posting runs exactly once, or is absent after a 409;
  - a foreign P2002 being rethrown on these two paths.

### Open
F3, F4, F5 and F8 stand as written above. F6 and F7 are unchanged.
