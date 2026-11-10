# Brief 11 S6, P2-1 slice 3: ledger review (with a short review of slice 4)

**Reviewer:** ledger (Opus). **Commit:** `5f865a0` on `spike/b11-s6-p21-3` (parent `f9c07e6`; stack base `9043585`). Addendum: `1f8f34e` on `spike/b11-s6-p21-4` (parent `5f865a0`).

**Verdict, slice 3: ACCEPTED.** I found no behaviour change on any of the five money paths. There are six findings, all Low or Info, and none needs a correction before merge.

**Verdict, slice 4: ACCEPTED.** The new checks change nothing the registered app can reach. Its tests close C1, C4 and the throw half of C3. The ordering half of C3 is only partly pinned (S4-F1, Low).

## How I tested

The S6 worktree was on the slice 4 branch with edits in progress, so I tested none of it. Every result below comes from clean extracts:

- `git archive 5f865a0` into `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\tree-5f865a0`;
- `git archive 1f8f34e` into `tree-1f8f34e`.

`package-lock.json` and `prisma/schema.prisma` are byte-identical to `f9c07e6`. So both trees use `tree-f9c07e6`'s `node_modules` (the `npm ci` and `prisma generate` from the slice 2 review) through a directory junction.

"Base" means the clean `tree-f9c07e6` (slice 2, accepted). My mongod ran on port 27190 with dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger-s6` only, and I shut it down at the end. I took no golden-master slot.

## What I verified for slice 3, and how

1. **The moved code is byte-identical.** I extracted each block mechanically and diffed it (`diff -B`, against non-empty extracts of 23 to 73 lines):
   - The payroll and advances block of `books-catch-up.service.ts` at `f9c07e6`, against `hr-books-adapter.ts:31-56`. The only change is `add(` → `out.push(`, and the `seq =` line was dropped. **Identical.**
   - The Bulk Utility Bill block, against `utility-books-adapter.ts:61-88`. **Identical**, with the same two edits.
   - `recordOwnerTopUp`, `recordOwnerPayout` and `OwnerMoneyInput` from `owner-postings.service.ts` at `f9c07e6`, against `owner-money.service.ts:18-100`. **Identical** apart from `export` on the type and the imports. Every import resolves to the same module:
     - `postCashAndBank`, the `cash-and-bank-rules` planners, `postOwnerLedgerEntry` and `postJournalEntry`;
     - `JOURNAL_SOURCE`;
     - `planOwnerTopUpJournal` and `planOwnerPayoutJournal` (`rent-posting-plans`).

     None of those modules is in the diff.
2. **Every moved read is the same query.**
   - **`outstandingSalaryAdvances`**: the same `where` (`companyId`, `isDeleted: false`, `status in [APPROVED, PAID]`, `remainingBalance > 0`) and the same `select` (`hr-books-adapter.ts:22-27`).
   - **`unpaidBulkBillBalances`**: the same `where` (`status: { not: "CANCELLED" }`) and `select { balance }`. The `?? 0` moved into the adapter, which gives the same result, and the sum is still in cents (`books-subledgers.service.ts:279-285`).
   - **`bulkBillsBefore`**:
     - bills: `status != CANCELLED, billDate < start`;
     - payments: `isCancelled: false, paidAt < start`, queried unconditionally as before.

     Both are identical. The projection carries every field the Opening Balances use (id, utilityType, periodKey, reference, billDate, totalAmount; payment bulkUtilityBillId, amount, paidAt), and tsc proves nothing else is read. `reference ?? null` is what the old `detail: b.reference ?? null` produced.
   - **`providersById`**: `id in [...]` with no company filter, exactly as before. The caller's empty-list guard is still in place (`supplier-utility.service.ts:30`). `supplierId` and `buyingRate` are the only fields read downstream (:35-41).
   - **`providers`**: `parentCompanyId` with no other filter. This is identical for the re-post (`supplier-utility-repost.service.ts:47`), whose old query had no other filter.
   - **`supplierUtilityBalances`**: `supplierId: { not: null }` became a JS filter `p.supplierId !== null` (`books-subledgers.service.ts:133`). **This is equivalent on MongoDB, shown empirically.** I added two Utility Providers to my fixture db, one with `supplierId` **absent** and one with `supplierId: null`. On both trees, Prisma's `{ not: null }` returned only the three supplier-backed providers, and Prisma returns `null` for the absent field. So the JS filter drops exactly the same rows (`s3-probe-*.json`). Two further points:
     - An empty-string `supplierId` passes both filters alike.
     - The result could not differ in any case. The provider list only chooses candidate Invoices, and `invoiceSupplierShares` drops any charge with a falsy `supplierId` (`supplier-utility-rules.ts:37`).
3. **Catch-up order and laziness are unchanged.**
   - The inline pm blocks all carry `seq` 10. The providers now carry 20 (utility), 30 (supplier), 40 (hr), 50 (stock) and 60 (shop), and each provider's `idx` restarts at 0.
   - The sort is `(Invoice first, date, seq, idx)` (`books-catch-up.service.ts:381`).
   - At `9043585` there was one push order (pm → bulk bills → Supplier Bills → payroll → stock → shop) with a stable sort on `(Invoice first, date)`. On equal timestamps, ordering by `(seq, idx)` gives exactly that old push order, because the blocks' `seq` values rise in the old scan order and `idx` is the listing order within each block.
   - The sequences are unique. Five providers register, at `hr-books-adapter.ts:62`, `utility-books-adapter.ts:94`, `stock-books-adapter.ts:188` and `:194`, and `shop-books-adapter.ts:74`.
   - Within hr, the order is lines then advances. Within utility, it is bills then payments. Both are as before.
   - **Laziness:** the four kinds were planned lazily (`async () => plan(...)`) and still are. The provider loop drops only an eager `null` (:372), which none of these kinds produces. So a lazily-planned null is still counted by the preview and skipped by the run, as before.
   - **Empirical check:** at `2025-01-03T12:00Z` my fixtures put an Expense, 9 bulk bills, a bulk payment, a Supplier Bill, a payroll line and two advances on the same instant. The real catch-up posted them as EXPENSE → BULK_UTILITY_BILL×9 → BULK_UTILITY_BILL_PAYMENT → SUPPLIER_BILL → PAYROLL_LINE → SALARY_ADVANCE×2. That is identical on both trees (item 6).
4. **Transaction boundaries are unchanged.**
   - **Owner money:** `OwnerFinanceController` still wraps the whole call in `withCashAndBankTransaction` (:340, :424). Only its import line changed.
   - **Order inside each function:** Owner Ledger row, then cash (`requireActive`, plus `requireFunds` on the payout), then the journal. All of it goes through `tx`.
   - **Port reads:** every port read takes the caller's `db`. `providersById` therefore still reads inside the Invoice or Payment posting transaction, and the catch-up providers list on `findPending`'s `db`.
   - **One difference, with no observable effect:** `outstandingSalaryAdvances` became a non-`async` function returning the port's promise (`books-subledgers.service.ts:288`). An unregistered port now throws synchronously instead of rejecting. Both callers `await` it inside an async function (`opening-balances.service.ts:316`, `accounting-reports.service.ts:308`), so the outcome is the same.
5. **The slice rule holds.**
   - The allowlist shrank by 12 and gained nothing: `known-code-violations.ts` has 12 deletions and 0 additions.
   - The architecture suite passes in the full run, with 0 new crossings and 0 stale entries. So every removed entry's crossing is really gone, and nothing was hidden.
   - **Direction is right.** hr imports books (`books-catch-up.service`, `ports/*`, `posting-plans`) and `financial/cash-and-bank-rules`, which is books-mapped (slice 2 review). utility imports books only (`ports/*`, `posting-plans`, `utility-posting-plans`). `git grep` finds no books production file importing `hrm/` or `utility/`; only the composition root `src/routes/books-module-ports.ts` does.
   - `cashTransactionsByReference` reads `AccountTransaction`, a books record. Exporting it gives hr → books, never the reverse.
   - **D6:** the ports and their adapters land in the same commit. The supplier-utility helpers that D6 names are not moved; only their `UtilityCompany` reads are.
6. **Criterion 6, re-run on my own data.** The section's own `c6-s3-*` dumps are the same size as slice 2's. So they don't carry the Supplier Bill fixtures yet (C5 is in slice 4), and they ran on the uncommitted tree (F5). I therefore re-ran both checks base against slice:
   - **The data.** The t2-seed, plus `db-prepare.js`'s Supplier fixtures, plus a new `db-prepare3.js`, which adds:
     - payroll lines: one at the shared instant, one exactly at the start, one PAID with no account, one PENDING;
     - six advances: APPROVED and PAID outstanding; deleted; fully recovered; PENDING; one whose first Cash & Bank movement is a CREDIT; one dated before the start;
     - bulk bills: cancelled, part-paid before the start with `reference: null`, and dated exactly at the start;
     - bulk payments: at the shared instant, on a cancelled bill, cancelled, and exactly at the start;
     - the two Utility Providers with no Supplier (absent and null) and a Utility Charge from each;
     - an Expense at the shared instant.
   - **The read check** (`review-dump.ts read`). It runs `previewBooksCatchUp` from first activity and from the start, `gatherOpeningLines` at 7 dates (including the start, start + 1 ms and the shared instant), every subledger including `unpaidBulkBillsTotal` and `supplierUtilityBalances` now and before the start, and `getBooksHealthCheck`. **Identical** (sha256 `6fdd0edb…`). 33 pending from first activity, across 9 kinds, include the fixtures. The Salary Advances opening line lists exactly the three qualifying advances (125). Owed to Suppliers shows the part-paid bill at 200.2, with `detail: null` and its href. The bill dated exactly at the start is excluded.
   - **The catch-up check** (`catchup`). I dropped the Journal Entries and ran the real `runBooksCatchUp` on separate copies. **Identical, 320 entries** (sha256 `318405f2…`), with creation order, lines, dimensions and reversal links all compared.
7. **Criterion 7: the Owner Ledger row.** I ran `owner-money.service.test.ts` unchanged except for its import line, pointed at a copy of `f9c07e6`'s `owner-postings.service.ts`. All 3 tests pass, so the asserted end states are what the old code produced. The copy was removed afterwards.
   - **The test pins the row's end state:** type, amount, running balance, `referenceType`, `isDeleted: false` and note. It also pins the cash balance and the entry's `sourceId` equal to the row id (`owner-money.service.test.ts:40-56`).
   - **It pins the rollback within one transaction.** It injects a failure at `journalEntry`, which is written *after* the row and the cash. The row, the cash and the Cash & Bank movements are all gone afterwards (:58-67). `@/lib/prisma` is mocked as `{}`, so a write that bypassed `tx` would crash.
   - The journal lines (Owner Funds Payable side and amount) are pinned by `rent-postings.service.test.ts:91, :284, :420-421`.
8. **Gates on the clean `5f865a0`:**
   - tsc: exit 0.
   - Full vitest: 92 files passed and 2 skipped; **995 passed, 24 skipped**. This matches the report. The architecture suite is included.
   - `git merge-tree 4c4008d 5f865a0`: tree `8c297175…`, which equals `gates\slice3-merge-tree.txt`. 0 conflicts.

## Answers to the questions put

- **Line-for-line equivalence of every moved read:** yes (items 1 and 2), including the `{ not: null }` filter on MongoDB's absent field.
- **Is any transaction boundary changed?** No (item 4).
- **The slice rule:** shrink-only, nothing added, D6 respected (item 5).
- **Direction of `cashTransactionsByReference` and the planners:** hr → books and utility → books only (item 5). See F3 for where the helper lives.
- **Criterion 7 for Top-up and Payout:** met. The row's end state and its rollback within one transaction are pinned, and proven against the old code (item 7). `requireActive` is not pinned (F2).
- **Is leaving the supplier-utility share arithmetic in the books the right cut?** Yes.
  - The arithmetic reads pm's Utility Charges, Invoices and Payments together with utility's providers.
  - Moving it to utility would need utility → pm. Moving it to pm would need pm → utility, which is the direction ADR-011's note leaves undecided.
  - Leaving it in the books keeps two existing books → pm reads on the shrink-only list, and moves only the utility read behind the port. That decides nothing early.
  - The cost: the trio still has 10 allowlist entries for slice 5, and they wait on that decision.
- **Behaviour changes:** none found. The one new dependency (F1) is a failure mode, not a different figure.

## Findings, slice 3

| # | Severity | Where | Finding |
|---|---|---|---|
| F1 | Low (new failure mode on a live path) | `supplier-utility.service.ts:31`; `rent-postings` callers; `InvoiceController.ts:520, :918` (`syncInvoiceBooksNow`) | Before this slice, the live Invoice and Payment postings needed no port. Now any Invoice with an in-house Utility Charge needs the utility port registered, or `invoiceSupplierSharesFor` throws. `syncInvoiceBooksNow` swallows a posting failure into the posting-failure alarm, so on an entry point that never registers the ports, the Invoice would be saved unposted. Every entry point I found registers before it posts: `index.ts:38`, `demo-company.ts:216`, `scenario.ts:83`, and `upgrade-xamar-demo.ts` (slice 4's C1 fix). Nothing is wrong today. Any new script or worker that posts Invoices must call `registerBooksModulePorts()`. Worth one line in the composition root's doc comment. |
| F2 | Low (test coverage) | `owner-money.service.test.ts:69-76`; `owner-money.service.ts:50, :86` | The `requireActive` refusal (a Top-up or Payout on a deactivated account) is not pinned, here or elsewhere; F4 of the slice 2 review is the same gap for payroll. Also, the test titled "refused before any row is kept" actually exercises a rollback: the row is written first, then `requireFunds` throws. The assertion is right; the title is misleading. |
| F3 | Info (structure) | `books-catch-up.service.ts:134-135`; `hr-books-adapter.ts:3` | hr imports a whole books *service* (`books-catch-up.service`, with its RUNNING state and the re-post) for one pure read helper. The direction is permitted and there is no import cycle. But when pm needs the same helper in slice 5, it would be cleaner as a small books module (for example `ports/cash-movements.ts`), so module adapters depend on the ports and not on the catch-up engine. |
| F4 | Info | `books-subledgers.service.ts:288` | `outstandingSalaryAdvances` lost `async`: with no port, it throws synchronously instead of rejecting. Both callers `await` it in async code, so nothing changes today. A future caller that passes it straight into `Promise.all([...])` would see the same result, since the throw happens while the array is built. Keep `async` for uniformity with the other wrappers. |
| F5 | Low (evidence, repeat of C2) | `.b11-s6-scripts\gm\slice3.compare.txt`; `gm\slice3.run.txt` ("code f9c07e6 (18 uncommitted changes)"); `gates\c6-s3-*` | The section's golden master and criterion-6 dumps again ran on the uncommitted tree, and the c6 dumps don't include the Supplier fixtures (their sizes equal slice 2's). I closed both for this slice with my clean-tree runs (item 6). C2 and C5 are scheduled in slice 4. |
| F6 | Info | `CATCH_UP_SEQUENCE` and the five registrations | The tie order now rests entirely on the sequence constants. Until slice 4, nothing prevented two providers sharing a sequence (C4). Slice 4 now refuses that (below). |

## Slice 4 (`1f8f34e`): short review

**What it changes:**
- `upgrade-xamar-demo.ts:43-44` registers the ports (this is C1).
- `registerCatchUpProvider` refuses a second provider for any kind, and a second provider on a sequence. It skips its own key, so re-registration stays idempotent.
- `assertCatchUpKindsCovered` refuses a kind that is both inline and listed by a provider.
- `resetDrawRepostsForTests` is new.
- `ports.test.ts` adds 8 tests.

**Reachable behaviour in the registered app: unchanged.**
- The five production registrations have disjoint kinds and distinct sequences (20, 30, 40, 50, 60), and none of them lists an inline pm kind.
- Calling `registerBooksModulePorts()` twice, as the app does when the demo seed runs in-process, hits only same-key replacements. The first test proves that.
- I re-ran my read and catch-up comparisons on a clean `1f8f34e` extract. Both are byte-identical to base (`s4-read.json`, `s4-cu.json`).
- Gates on the clean `1f8f34e`: tsc exit 0, and full vitest **1003 passed, 24 skipped** (`ports.test.ts` 8/8).

**Do the tests pin what slice 1 asked?**
- **C4: yes.** The tests cover a doubled kind, a doubled sequence, an inline-and-provider overlap, and idempotent replacement.
- **C3, the throws: yes.** The tests cover:
  - a kind with no owner, named in the error;
  - a subledger read with nothing registered (stock and shop only; hr and utility are not tested, but share the same `required()` path);
  - a draw re-post with nothing registered;
  - a provider listing an undeclared kind.
- **C3, ordering: partly.**

| # | Severity | Where | Finding |
|---|---|---|---|
| S4-F1 | Low (test coverage) | `ports.test.ts:122-160` | The ordering test asked for (C3) was "equal timestamps across the utility, supplier, payroll, stock and shop blocks". The test uses two synthetic providers (stock 50, shop 60) and an inline-free "rest" provider at sequence 1. It doesn't put an inline pm document, a utility, a supplier or a payroll record on the same instant, so the pm-block-first rule and the 20/30/40 order are pinned only by my fixture comparison, not by the suite. It does pin something new and useful: registration order doesn't matter, the listing order within a block is kept, and an eager `null` is never pending. Add one case with the real five registrations and an inline Expense on one date. |
| S4-F2 | Info | `ports.test.ts:41-51` | The test keeps its own copy of `INLINE_KINDS`. That is safe, because if slice 5 moves a pm kind to a provider and the copy goes stale, the first test fails loudly on the overlap. But it must be updated with every slice. Exporting `INLINE_KINDS` from `books-catch-up.service.ts` would remove the copy. |
| S4-F3 | Info | `.b11-s6-scripts\gates\c6-s4-*` | The section's slice 4 criterion-6 dumps now include the Supplier fixtures: 387 pending in all 17 kinds, and 373 entries. I checked only that each base/slice pair has the same size. |

## What I did not verify

- **I did not re-run the golden master** on either commit. My clean-tree criterion-6 comparisons cover catch-up, opening lines and the health check, which is where this slice's risk is. The section's `slice3.compare.txt` (31/31) ran on the uncommitted tree (F5).
- **I did not re-run the mongo-gated suites live** (the 24 skipped tests). Neither slice touches index or gateway code. I relied on `slice3-mongo.txt` and `slice4-mongo.txt`.
- **I did not run a fresh demo seed or `upgrade-xamar-demo.ts`.** Their imports were checked by reading, because `scripts/` is outside tsc.
- **I did not test the accounting analysis views** (`accounting.service`), which this slice doesn't touch. I did not re-produce the section's `c6-s4-*` dumps.
- **Production-like data:** none exists (ADR-049). The evidence is the seed plus my fixtures.

## Artefacts

All paths are under `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\`:

- **Clean trees:** `tree-5f865a0`, `tree-1f8f34e`.
- **Gate logs:** `s3-tsc.txt`, `s3-vitest.txt`, `s4-tsc.txt`, `s4-vitest.txt`.
- **Moved-code extracts:** `s3diff\`.
- **Fixture script:** `db-prepare3.js`.
- **Runners:** `run3.sh` and `run4.sh`.
- **Prisma probe:** `probe3.ts`.
- **Outputs:** `s3-read-{base,slice}.json`, `s3-cu-{base,slice}.json`, `s3-probe-{base,slice}.json`, `s4-read.json`, `s4-cu.json`.
