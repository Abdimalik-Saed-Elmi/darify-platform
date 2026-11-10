# Brief 11 section 6, P2-1 slice 1: ledger review

**Reviewer:** ledger (Opus). **Commit reviewed:** `e3b710c` (`spike/b11-s6-p21-1`), one commit on `9043585`. **Date:** 2026-11-10.
**Read-only on the code.** I edited, committed and stashed nothing, and touched no branch. My scripts are in `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\`. My mongod ran on 27190 with dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger-s6` and is now shut down. Golden-master slot 1 was taken at 00:30:14 and released at 00:33:08.

## Verdict: ACCEPTED WITH CORRECTIONS

- **No money path changes.** For all nine paths, the amount, account, date, sign, order and transaction boundary are the same as on `9043585`. I checked this by reading every moved line and by four comparisons between the two trees, one of them the golden master.
- **The corrections are not about money.** One entry point was left out of the composition root. The fail-loud guarantees have no tests. One port invariant is documented but not enforced. The section's evidence was taken on an uncommitted tree.
- **None of the corrections blocks the merge of slice 1.** C1 should land before the slice merges at integration; C2 to C4 before slice 2 is reviewed.

## Findings

| # | Severity | Where (at `e3b710c`) | Finding |
|---|---|---|---|
| F1 | **Medium** (behaviour change: an operator path now throws) | `scripts/upgrade-xamar-demo.ts:80, 101, 110, 166` | This script is an entry point of its own. It calls `getBooksHealthCheck`, `setBooksStartDate` (which runs the catch-up), `getOpeningBalances` and `setMissingBatchCost`, but never calls `registerBooksModulePorts()`. On `9043585` it ran; on `e3b710c` each of those calls throws "no stock subledger registered" or "no re-post registered for SUPPLY_USAGE draws". The failure is loud, so no figure goes wrong silently, but it is a regression. **Correction C1:** add the same one-line registration as `scenario.ts:83`. *(The section's later working tree shows `M scripts/upgrade-xamar-demo.ts`, which may be this fix; it is not in `e3b710c`.)* No other entry point is missing it: `vercel.json` builds only `src/index.ts`, the scheduler starts from `index.ts` after line 38, and `seed-demo-company.ts` goes through `seedDemoCompany` (`demo-company.ts:214`). The two stock-opening migration scripts call only `ensureStockOpened`, which needs no port. |
| F2 | **Medium** (evidence) | `.b11-s6-scripts\gm\slice1.log` and `slice1.run.txt` | The section's golden master ran on the working tree before the commit: `code 9043585 (26 uncommitted changes)`, slot taken at 23:52, commit made at 00:03. The criterion-6 dumps came from the same working tree. Nothing ties that evidence to `e3b710c` byte for byte. **I closed this myself:** I extracted `e3b710c` with `git archive` into a clean tree and re-ran every gate and comparison there (below), with the same results. **Correction C2:** for later slices, run the gates on the committed tree (or record `git diff --stat` equal to the commit's) and print the commit id in the log. |
| F3 | **Low** (untested guarantee) | `ports/catch-up-port.ts:135`; `ports/subledger-port.ts:86`; `stock/stock-postings.service.ts:195`; `books-catch-up.service.ts:428` | The design rests on "a missing module is loud, never a zero balance or a shorter list". No test pins any of the four refusals: kind not covered, subledger not registered, draw re-post not registered, provider lists an undeclared kind. No test pins the `CATCH_UP_SEQUENCE` tie order either. I proved that order with fixtures, but the proof lives in my scripts, not in the suite. **Correction C3:** add negative tests for the four throws, and one ordering test with equal timestamps across the utility, supplier, payroll, stock and shop blocks. |
| F4 | **Low** (invariant documented, not enforced) | `ports/catch-up-port.ts:103` vs `:135`; `books-catch-up.service.ts:424-425, 439` | The port's doc says each kind "needs exactly one provider". `assertCatchUpKindsCovered` checks only "at least one". A kind that is both inline and from a provider, or from two providers, would be listed twice: the preview count doubles, and posting then relies on per-source idempotency. Also, `idx` resets to 0 for each provider, so two providers with the same `sequence` would interleave on equal dates in an order no old code had. Neither can happen with today's three providers. **Correction C4:** assert that inline kinds and provider kinds are disjoint and that each kind has one owner, and refuse a duplicate `sequence`. This matters before slice 2 adds pm, utility and hr providers. |
| F5 | **Observation** (architecture, not money) | `stock/stock.service.ts:133` (`stockItemNames`, a `SaleProduct` read); `stock/supply-usage.service.ts:115` (`usagePosting`, a `MaintenanceRequest` read); allowlist `known-code-violations.ts:167, 169` | Two forbidden reads were **moved, not removed**: books → shop became stock → shop, and books → pm became stock → pm (ADR-041(d)). Each rides an existing file-level entry, so no entry is added and the non-weakening rule holds. But stock's forbidden call sites grow by 2. The S6 report discloses the `SaleProduct` one. It should also state "+2 sites on existing stock entries", so the count document's site arithmetic stays honest. Passed to the architecture reviewer. |
| F6 | **Observation** | `src/routes/books-module-ports.ts` | The composition root sits under the existing unchecked glob `src/routes/**`. The glob is unchanged (`code-area-map.ts:173`). This is acceptable now. When P1-T1 maps `src/routes/**`, this file needs a named composition-root exemption, not a silent pass. |

## The questions asked

**1. Does every moved read reproduce the old query line for line?** Yes. I diffed each one against `9043585`. Every `where`, `select`, status, `isDeleted`/`isCancelled` filter and `lt`/`lte`/`gt`/`gte` is unchanged:
- **Shop Account balances** (`shopSubledger.accountBalances`): `isDeleted: false, amountOwed > 0, soldAt < before`; payments `isDeleted: false, paidAt < before`; VOIDED skipped; summed in cents. Identical.
- **Stock valuation** (`valuationAsOf`): batches `receivedAt <= asOf`, draws `drawnAt <= asOf`, write-downs `COST_WRITE_DOWN, adjustedAt > asOf`, same select. The names come through `stockItemNames`, which has the same `where`/`select` and the same empty-list guard, with no `isDeleted` filter, exactly as before. Identical.
- **Unpaid Supplier Bills** (`unpaidSupplierBillBalances`): `status != CANCELLED`, `balance ?? 0`. The `?? 0` now runs in the adapter instead of the caller, which gives the same result, and the sum is still in cents.
- **Supplier payouts** (`supplierPayouts`): `isCancelled: false, supplierBillId: null, paidAt < before`. Identical. It returns `{supplierId, amount}` only.
- **Opening Balances Supplier Bills** (`supplierBillsBefore`): bills `status != CANCELLED, billDate < start`; payments only if there are bills, `isCancelled: false, paidAt < start`. Identical. The rows come back projected (bill: id, billNumber, description, supplierId, billDate, totalAmount; payment: supplierBillId, amount, paidAt). The query is unchanged and tsc proves no other field is read downstream.
- **Supplier names** (`supplierNames`): `companyId, id in [...]`. For the utility names, ids now pass through a `new Set`, which is a no-op because they are already a Map's keys.
- **Catch-up scans** (Supplier Bills and payments, batches, usages, adjustments, sales, Shop Account payments) are textually identical. The null-lines skip `lines === null` is equivalent to the old `!p?.lines`: an empty array is posted in both.

**Deviations: none in results.** Three differences, none of which changes a figure:
- the Supplier Bill queries now run after payroll in the scan, which affects read order only;
- a provider that lists an undeclared kind now throws (new and defensive; unreachable today);
- `stockValuationAsOf`'s return type is narrowed (type only; the runtime object is the same).

**2. Does any transaction boundary change?** No.
- **Live postings.** Every posting adapter is still called with the caller's `tx`: `stock.service.ts:229, 260, 372, 570, 650`; `supply-usage.service.ts:231`; `shop-sale.service.ts:209`; `shop-account.service.ts:202, 303`.
- **Re-post after a batch cost is set.** `repostAfterBatchCostSet` passes the same `db` to the draw hooks. The `drawnBeforeStart` closure reads on that same `db`, at the same point in `catchUpBatchCostAfterOpening` (after the start-date and cost checks).
- **Catch-up.** Providers list on `findPending`'s `db`. Each pending item still posts in its own transaction, and lines built in the transaction still get the `tx`.

**3. Slice rule.**
- **D6, ports before adapters.** The ports and the moves are in one commit, so there is no intermediate state with a new crossing. No shared pm helper (`invoicePostedRentSide`, the supplier-utility helpers) was moved, which is what D6 guards against.
- **The allowlist shrinks on its own:** 107 → 81. I confirmed it with the scanner (`count-books.js`) on the clean tree: production books → stock/shop sites remain only in `accounting.service.ts` (7 stock, 2 shop).
- **Nothing added.** The diff of `known-code-violations.ts` is 26 deletions and 0 additions. `code-area-map.ts` and `CODE_UNCHECKED_GLOBS` are untouched. The new `ports/` files are books-mapped, and the new stock and shop files fall under their areas' existing globs.
- **One caveat:** F5 (sites moved within existing stock entries).

**4. Composition root and the throws.** Acceptable.
- Every read through a port fails loudly when no provider is registered, so no screen can show a zero balance or a shorter catch-up list. `findPending` asserts coverage before it scans, the subledger getters throw, and the draw re-post throws when the batch has draws of that type.
- The deployed app registers at `index.ts:38`, after imports and before the server or scheduler starts.
- The only real gap is F1 (an operator script). The background catch-up turns a throw into a log line ("stopped"), as it already did for any other error. That is not a silent zero.
- The residual risk is F4: double coverage would lengthen the list, not shorten it.

**5. The `scenario.ts` line.** Legitimate, and it does not weaken the golden master.
- The harness imports controllers directly and never loads `index.ts`. The line does what `index.ts` does, before any controller call.
- If the line were missing, the harness would throw. It cannot hide a difference.
- With `--from-seed`, `seedDemoCompany` does not run, so this line is the only registration.

**6. Criterion 6: is the evidence sufficient?**
- **The section's evidence alone was not sufficient:** SUPPLIER_BILL and SUPPLIER_PAYMENT were empty, and the FakePrisma suites cover less than claimed:
  - `books-catch-up.service.test.ts` has no Supplier Bill at all;
  - `opening-balances.service.test.ts` has no Supplier Bill;
  - `supplier-bill.service.test.ts` covers only the catch-up counts and the Owed-to-Suppliers balance, not order, opening lines or the `before` filters.
- **I closed the gap for this slice with fixtures on my own database** (below). With them, every kind the slice moved has non-empty data. That covers both Supplier kinds, including their order against the utility, payroll, stock and pm blocks at equal timestamps, plus the Opening Balances `lt start` boundaries, cancelled bills and payments, payouts before and after the start, and supplier names.
- **For this slice that is enough.**
- **Correction C5 (Low):** the section should take `db-prepare.js`'s Supplier fixtures into its criterion-6 harness, because every later slice reorders or relocates catch-up blocks.

**7. Criterion 7.**
- No direct module write moves, and none of the 6 indirect paths is touched. Path 6, `openLegacyStockItems`, is GET-triggered and lives in an unmapped file; it is unchanged.
- `setMissingBatchCost`'s own writes (batch, draws, usage and sale-line `totalCost`, loss `valueLost`) are unchanged and still precede the re-post in one transaction.
- My cost-set comparison also dumps the re-costed usages, sale lines and adjustments afterwards, and they are identical between the trees. No module record's state path changes.

## What I verified, and how

All "slice" runs below used a **clean extract of `e3b710c`** (`git archive` → `.b11-ledger-s6-scripts\tree-e3b710c`, `npm ci`, `prisma generate`). The section's worktree had moved to `spike/b11-s6-p21-2`, with 15 uncommitted slice-2 edits (it is now at `f9c07e6`). An earlier run of mine against that worktree is discarded. "Base" means `three-base` at `9043585`, clean.

| Check | Result |
|---|---|
| `tsc --noEmit` (clean tree) | exit 0 |
| Architecture test `src/architecture` (clean tree) | 55/55 |
| Full vitest (clean tree) | 89 files passed, 2 skipped; **984 passed, 24 skipped**, matching the report |
| Scanner `count-books.js` (clean tree) | books files 56 (ports mapped); production books → stock/shop only in `accounting.service.ts` |
| **Golden master** on the clean tree, port 27190, copy of `t2-seed`, steps hook, against `base-steps` | **31/31 identical** (`gm-compare.txt`). Covers paths 1–5 and the health-check and trial-balance outputs |
| **Read comparison** (`review-dump.ts read`) on seed + Supplier fixtures (6 bills: part paid, cancelled, dated exactly at the start, at the same instant as a bulk bill, a Stock In and payroll; 9 payments: before and after the start, exactly at the start, on a cancelled bill, cancelled, 4 payouts). It covers: preview from `getFirstActivity` and from the start; `gatherOpeningLines` at 7 dates (first, start, start+1 ms, ±30 d, two fixture instants) with every source; Shop balances now and before start; stock valuation now and at start; unpaid bills total; supplier-utility balances now and before start; **`getBooksHealthCheck`** | **identical** (sha256 `37d64cee…`) |
| **Catch-up comparison** (`catchup`) on that db with the Journal Entries dropped, re-made between trees: the real `runBooksCatchUp`, with every entry in creation order, lines, dims and reversal links | **identical, 312 entries** (`04dca095…`). The Supplier entries sit exactly in the old block order: after BULK_UTILITY_BILL and PAYMENT, before PAYROLL_LINE, STOCK_IN and SUPPLY_USAGE at equal instants |
| **Re-cost comparison** (`costset`): two opening batches (one Supply with 2 usages, one charged to an Owner, and a loss; one Shop Product with 5 sale lines and a void) marked cost-missing, then `setMissingBatchCost` in a stock transaction each | **identical** (`bd05a13c…`). 16 new entries: 2 Opening catch-ups against Opening Balances (60, 130), each usage, loss and sale reversed and re-posted at its own date. The voided sale is left alone, and the stock records afterwards are identical |
| Section's own dumps `c6-*-base` vs `c6-*-slice1` | byte-identical (cmp; sha256 listed in the dump folder) |
| merge-tree vs `4c4008d` | log shows a clean tree id (0 conflicts); not re-run |

## What I did not verify

- **The mongo-gated suites.** I did not re-run them live (`partial-unique-indexes`, `counter-floor-survey`, `gateway-overpayment-survey`; the 24 skipped tests in my vitest run). The slice touches no index or payment-gateway code. I rely on the section's log (4/4, 22/22, 3/3).
- **The criterion 6 analysis views and supplier-utility re-post.** I did not test `accounting.service`'s views or the supplier-utility re-post. The slice does not touch them.
- **`upgrade-xamar-demo.ts` (F1).** I did not run it. F1 comes from reading the code.
- **Production-like data.** No real data exists (ADR-049). The evidence is the demo seed plus my fixtures.

Scripts: `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\db-prepare.js`, `review-dump.ts`, `run.sh`, `gm.sh`; outputs `read-*.json`, `catchup-*.json`, `costset-*.json`, `gm-compare.txt`, `gm-run.log`, `gate-*.txt`.
