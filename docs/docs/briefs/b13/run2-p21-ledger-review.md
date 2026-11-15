# Brief 13 run 2, P2-1 slices 5 and 6: ledger review

**Reviewer:** ledger (Opus). **Slice 5:** `230f857` on `spike/b13-p21-5` (base `fcf7f55`, `phase-0/boundaries`). **Slice 6:** `26431f7` on `spike/b13-p21-6` (parent `230f857`).

**Verdict, slice 5: ACCEPTED WITH FINDINGS.** No money path changed behaviour. There are 5 findings: 1 Low and 4 Info. None blocks landing.

**Verdict, slice 6: ACCEPTED WITH FINDINGS.** No money path changed behaviour. There are 5 findings: 2 Low and 3 Info. None blocks landing.

There are no High or Medium findings.

## How I tested

- I worked in my own detached worktree, `C:\dev\sukaan-wt\b13-p21-review`, at `origin/spike/b13-p21-6`. I diffed `fcf7f55..230f857` and `230f857..26431f7 -M` and read every hunk. I ran no tests and took no run slot.
- **Gate evidence** (`C:\dev\sukaan-wt\.b13-p21-scripts\`):
  - I re-checked every criterion-6 pair with `cmp`. All 9 pairs are byte-identical: s5 caught-up, posted, unposted and catch-up; s6 caught-up, unposted, catch-up, re-post and re-post-unposted.
  - s5 and s6 produce the same catch-up dump (`b75c45f3...`).
  - The golden master is 31/31 identical in both slices, with manifest `1807cdad...`.
  - Mongo: 16/16 files and 139/139 tests in both slices. Architecture: 135/135. tsc logs are empty. Full vitest: 1,640 and 1,643 passed, 0 failed.
- **The committed tree is the tested tree.** The author's worktree is at `26431f7` with no diff to tracked files. The vitest run ended at 02:26, before the commit at 02:26:45. The one untracked file (I-6c) postdates the commit and nothing imports it.

## Slice 5: what I verified

1. **The catch-up blocks moved line for line.** I read the Invoice, Payment, Expense, Owner money, Owner Invoice and Owner Invoice Payment blocks of `pm-books-adapter.ts:262-455` against `books-catch-up.service.ts` at `fcf7f55`. The only edits are `add(` → `out.push(` and the `sequence:` field on each candidate. Everything else is identical:
   - the queries and filters: `isDeleted: false`, the `!== "CANCELLED"` and `!== "REFUNDED"` filters, the refunded count `paidAt gte start`, the Owner Ledger row types and `referenceType`, `isActive` on Expenses, and `isCancelled: false`;
   - the lazy line plans, run in the posting `tx`: `invoiceOwnerForPosting`, `invoiceSupplierSharesFor`, `invoicePostedRentSide`, `paymentSupplierCollectionsFor`;
   - `rentShare`, the `paidNow` fallback chain, memos and `createdById`;
   - both warnings, with the same text, in the same order (refunded first, then no-account). pm is the only provider that warns.
2. **The equal-date sequence is preserved exactly.**
   - **Before:** all nine inline blocks had `seq` 10 and one running `idx`, so on equal dates the order was block order, then listing order.
   - **Now:** each block has its own value. Invoices 10, Payments 11, Expenses 12 and Transfers 13 come first. Then Cash & Bank openings 14, Owner money 15, Owner Invoices 16 and Owner Invoice Payments 17. The other modules start at 20.
   - The sort `(Invoice first, date, seq, idx)` (`books-catch-up.service.ts:150`) therefore gives the old order. `idx` resets per provider, but that cannot matter because no two blocks share a `seq`.
   - Every pm candidate sets `sequence`. None falls back to the provider's 10.
   - `ports.test.ts` pins the nine-kind same-instant order end to end through `registerBooksModulePorts`.
3. **Judgement call 1 (pm splits each Payment once per list, and the books sum the splits) is the same arithmetic.** The lists are identical, not merely causal prefixes:
   - **Health check and Tenant Receivable** (`tenantBalances`, `tenantReceivableByTenant`):
     - The old code allocated, per Invoice, over all active Payments on it, because the `FAR_FUTURE` start keeps all of them.
     - pm's `openInvoices` uses the same query (`isDeleted:false, status≠REFUNDED, invoiceId in open Invoices`), groups it the same way and sorts it with the same stable `paidAt` sort from the same database order.
   - **Opening Balances, Invoices before the start:**
     - The old `invoiceOpenAtStart` allocated over that Invoice's Payments with `paidAt < start`.
     - pm's `rentDocumentsAtStart` allocates over the same set (the `paidAt lt start` query, grouped by Invoice), in the same order.
   - **Opening Balances, advances on later Invoices:** the old code had `allocate(invoiceChargeAmounts(laterInvoice), ordered)`. pm uses the same list and the same charges, from `invoiceById` over `[...before, ...onOrAfter]`, two disjoint sets.
   - **Summation:** `invoiceOpenAtStart` still sums the splits in the same sorted order, through the same `sumCharges`/`round2`. `charge-heads.ts`'s `round2` is byte-identical to the one in `charges.ts`. So the Float results are bit-identical, not just within a cent.
   - **The fallback** `splits.get ?? stored ?? {RENT: amount}` is reached only for Payments whose Invoice is not in the list. The books never read the split of such a Payment: their loops iterate only over the listed Invoices. The deposit "applied" sum reads `amount`, `fromSecurityDeposit` and `leaseId`, all passed through unchanged.
4. **The other subledger reads are the same queries.**
   - These bodies moved verbatim: `ownerLedgerBalances`; `unpaidInvoiceBalances` and `unpaidOwnerInvoiceBalances`, with `?? 0` and a `sumCents` that stays in the books; `ownerInvoicesBefore`; `leaseDepositSettlements`, with the same `leaseIds.length` guard; and `supplierUtilityCollections`.
   - `tenantContacts` produces the same name and phone, including for blank names (`"" || null` → "Unnamed tenant").
   - The `namesOf` inversion is exact for this schema. `Tenant` has only `displayName` of the five fallback fields, so the old result was `displayName ?? "—"`. `Employee` has `fullName` and no `displayName` or `name`, so the old result was `fullName`.
5. **Transaction boundaries are unchanged.** Every port method takes the caller's `db`. The lazy line plans still run in the per-entry posting `tx`. No writes moved.

## Slice 6: what I verified

1. **The moved bodies are byte-identical.**
   - `git diff -M` shows only import hunks for `rent-postings.service.ts` (98% similarity) and `supplier-utility.service.ts` (95%).
   - `supplier-utility-repost.service.ts` shows only imports, a doc comment, and the removal of `UTILITY_SUPPLIER_VERSION` and `markSupplierUtilitiesStale` to `books/supplier-utility-version.ts`. Both moved with identical bodies.
   - Every former `./` import now names the same books module by `@/services/books/...`. The only `./` imports left are the files that moved together (`./supplier-utility.service`, `./rent-postings.service`). No same-named file in `financial/` could capture one.
   - `git grep` finds no stale `services/books/rent-postings` or `services/books/supplier-utility*` path, including `vi.mock` strings and dynamic imports.
2. **The FinancialPayment writes and indirect paths 1 and 2 are the same lines, in the same transaction.** Void writes `isDeleted`, `cancelledAt`, `cancelReason` and `cancelledById`. Refund writes `status REFUNDED` and `notes`. `recomputeInvoiceTotals`, `postOwnerRentCollection`, `reverseOwnerRentCollection` and `postOwnerLedgerEntry` are unchanged. The callers changed import lines only, and every one of them is pm or a script.
3. **The re-post is the same.**
   - The old `startBackgroundCatchUp` ran `repostSupplierUtilities(companyId, { db })` inside the `try`, logged when any count was non-zero, then ran the rounds. A throw went to the same `catch` and raised `CATCH_UP_BACKGROUND`.
   - The new code loops over `catchUpProviders()`. pm (sequence 10, the lowest) is the only provider with the hook, so it runs first and alone, with the same arguments, the same `try` scope and an identical log string.
   - `repostDue` is the same expression (`supplierUtilityRepostDue`).
   - Registration happens at `src/index.ts:38`, so the hook is reached in production. Without registration, both trees fail into the alarm: the old code threw on `utilitySubledger()`, the new code throws on `assertCatchUpKindsCovered`.
4. **Criterion 7 tests.** The three new cases assert the record's end state for void and refund. The rollback case compares the whole state snapshot (Payment, Invoice, Owner Ledger rows, cash, entry count) before and after a forced `journalEntry` failure. They run against the moved body, so the asserted states are the old code's.
5. **Non-negotiables.** Nothing here touches apportionment, instalments, Funds or association Books. No posting order, amount or sign changed. The void path's soft-delete of a FinancialPayment is pre-existing behaviour, accompanied by a Reversal. It is not introduced here.

## Findings

### Slice 5

**S5-F1 (Low): a per-candidate `sequence` is not covered by the registry's one-provider-per-sequence guard.**
- **Where:** `src/services/books/ports/catch-up-port.ts:118`, `:170`.
- **The gap:** `registerCatchUpProvider` refuses two providers with the same `provider.sequence`. It cannot see the candidate-level values 11 to 17 that pm now claims.
- **Failure scenario:** a future `assoc` or `sales` provider registers `sequence: 15`. Registration passes. On an equal instant, its records sort against pm's Owner Top-ups and Payouts by their two independent `idx` counters. The catch-up posting order then interleaves arbitrarily, and with it the entry numbering. Nothing fails. The guard's own comment names exactly this harm ("two providers on one sequence would interleave on equal dates").
- **No effect today:** no other provider uses 11 to 17.
- **Fix:** reserve 10 to 19 for pm in the guard, or have providers declare the block values they may emit and check those for overlap.

**S5-I1 (Info): judgement call 1 is sound without the author's causality argument.** For each list, the split is computed over exactly the list the books allocated before, not a superset (item 3 above). Causality would matter only if the lists differed.

**S5-I2 (Info): `supplierUtilityBalances` re-rounds pm's value, `toCents(cents / 100)`.**
- **Where:** `books-subledgers.service.ts:116`.
- This is the identity for any integer cents below about 9×10^13, because `Math.round` absorbs the one-ulp error.
- It adds a second rounding where ADR-010 asks for one at posting. It is harmless but redundant: handing over integer cents through the port would remove it.

**S5-I3 (Info): judgement call 2 begins in this slice, not slice 6.** `pm-books-adapter.ts:213` (`supplierUtilityCollections`) already reads the Utility Providers through `utilitySubledger()`. Whoever records the Phase 1 utility placement should list both slices.

**S5-I4 (Info): `tenantBalances` gains an empty-list guard.** pm's `openInvoices` skips the Payment query when there are no Invoices. Before, `tenantBalances` queried `invoiceId in []`. The result is the same: no Payments.

### Slice 6

**S6-F1 (Low): no test or criterion-6 run drives the re-post through its new route.**
- **Where:** `books-catch-up.service.ts:225`, `pm-books-adapter.ts:467`.
- **The gap:** `c6-run-repost.ts` and `unit-handover.mongo.test.ts` call `repostSupplierUtilities` directly. No test calls `startBackgroundCatchUp` or `beforeCatchUp`. Base had no such test either, but this slice turned a direct call into a port indirection, which is the one changed line on this money path.
- **Failure scenario:** a later edit drops `beforeCatchUp` from pm's registration, or changes the loop (for example, to skip providers with nothing waiting). The re-post then never runs and `repostDue` stays true. The settings view restarts the background job on every poll. Invoices keep entries without the Supplier's share, so Owed to Suppliers is understated in the trial balance. Every gate stays green.
- **Fix:** one unit test that registers the app's ports, sets `utilitySupplierVersion` to 0, calls `startBackgroundCatchUp` and awaits it, then asserts the version is stamped and the Invoice is re-posted.

**S6-F2 (Low): ownership of `BooksSettings.utilitySupplierVersion` is split across areas.**
- **Where:** `src/services/financial/supplier-utility-repost.service.ts:43` (read), `:106` (writes 1); `src/services/books/supplier-utility-version.ts:19` (writes 0).
- **The split:** the report keeps `markSupplierUtilitiesStale` in books because the field is books'. But pm's re-post still reads and stamps that books field directly through Prisma. The direction (pm → books) is legal and behaviour is unchanged. Still, the field now has two writers in two areas, and no books function owns the "done" stamp.
- **Failure scenario:** a books-side change to the version semantics (for example, bumping to 2 for a new share rule) updates `supplier-utility-version.ts`. pm's `>=` check and its stamp import the constant, so they follow. But any change to how the stamp is written, such as adding an audit field or making it conditional per Provider, has to be made in pm as well, and nothing ties the two together.
- **Fix:** expose `supplierUtilityRepostDue` and a `stampSupplierUtilityVersion(db, settingsId)` from the books file, and have pm call both.

**S6-I1 (Info): judgement call 2 is behaviour-neutral, but the check cannot see the crossing.**
- `supplier-utility.service.ts:31` (`providersById`) and `supplier-utility-repost.service.ts:49` (`providers`) make the same calls, with the same arguments and no company filter on `providersById`, exactly as before.
- In substance this is a pm → utility read that the architecture test sees as pm → books. It does not loosen any money rule. It does mean the shrink-only check undercounts pm → utility.
- Record it beside the allowlisted `UtilityChargeController` → `UtilityCompany` entry for the Phase 1 placement, as the author proposes.

**S6-I2 (Info): the rollback evidence covers a full refund only.** The criterion-7 tests cover a full refund. The partial-refund path ("kept part as Other Income", `planRefundKeptJournal`) moved unchanged and is covered by the existing refund tests, not by the new state-and-rollback pins.

**S6-I3 (Info): housekeeping.**
- (a) Criterion 5 (fresh negative edits by someone other than the author) is still open for both slices. It is not in this review's scope.
- (b) My review worktree `C:\dev\sukaan-wt\b13-p21-review` is left in place, detached and clean.
- (c) The author's worktree holds an untracked `src/services/books/ports/source-port.ts`, created at 02:34, after `26431f7`. It is not in either commit and nothing imports it. The report says slice 7 is not started, so it is unreported work in progress.

## What needs doing before P2-1 closes

Nothing in slices 5 and 6 needs correcting before they land. S5-F1, S6-F1 and S6-F2 are small hardening items that can ride with slice 7.
