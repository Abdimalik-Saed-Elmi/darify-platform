> **Note 2026-11-07 (ADR-049):** every fix and its reviewed delta stands (ADR-049 U7). The **at-release conditions** that assume historical data (the cutoff and release window, the counter-floor, duplicate and gateway-overpayment surveys) are **dormant** (D1–D5), reactivated by the first import of real data. Where the Tier 2 stack lands on `phase-0/boundaries` is ADR-049's open point.

# Tier 2: golden-master deltas, one section per fix

**Date:** 2026-11-06 · **Code:** `sukaan-api`, stacked spike branches from `spike/golden-master-harness` (`676528b`), ADR-048. Nothing is merged.
**Rules:** ADR-034 (scope), ADR-037 (cutover), ADR-048 (a Tier 2 fix must change the golden master by exactly its reviewed delta).

## Summary

| Fix | Branch (tip) | Commits | Golden master against its parent | Delta |
|---|---|---|---|---|
| M4 | `spike/tier2-m4-posting-alarm` (`1b2fec9`) | `118784c` harness, `1b2fec9` fix | demo 29/29 identical (it never fails a posting); under the fault hook, only the alarm row (plus a raw-id fragment explained below) | §M4 |
| M1 | `spike/tier2-m1-waafipay` (`033fe80`) | `197a87b` harness (probes), `033fe80` fix | 24/30: the W09 and W10 probes flip, and their money effects | §M1 |
| M3 | `spike/tier2-m3-invoice-numbers` (`b2ac1ee`) | `b2ac1ee` | 18/30: invoice numbers only (plus the raw-id fragment and signatures) | §M3 |
| M2 | `spike/tier2-m2-receipt-numbers` (`3d2e887`) | `3d2e887` | 17/30: receipt numbers only, from P09 on, each one lower | §M2 |
| M9 | `spike/tier2-m9-no-hard-delete` (`87d2898`), and sukaan-web of the same name (`d177dc6`) | `1b87dbc` harness (probe), `87d2898` fix; web `cfdf441`, `d177dc6` | demo 30/31 (refusal text only); under the fault hook 28/31: the deleted invoice survives and is cancelled | §M9 |

**Architecture test, checked without merging (ADR-048).** I checked the M9 tip, which contains every Tier 2 change, in a throwaway worktree:
1. `git merge --no-commit --no-ff spike/architecture-test`, then `npx vitest run src/architecture`;
2. `git merge --abort`, and the worktree was removed. Nothing was committed.

**Result: 20 failed, 35 passed out of 55.** The root failure is "Model DocumentNumberCounter / PostingFailure is in schema.prisma but not in the area register". The other 19 failures cascade from it, because the negative tests assert on today's schema. I then added `e("PostingFailure", "books", …)` and `e("DocumentNumberCounter", "pm", …)` in that throwaway tree, never committed, and got **55/55 passed**. So the two register lines are all the architecture test needs when the branches meet. No Tier 2 code crosses an area boundary.

**Commit messages.** The fix commits for M1, M3, M2 and M9 and the M1 and M9 harness commits point to this file for the golden-master result instead of stating it. M4's do state it. I prepared message-only rewrites with every tree identical: they state the results above. They are on the **local, unpushed** branch `spike/tier2-msg-rewrite-proposal` (`10f76c9`), in the `C:\dev\sukaan-wt\tier2` worktree. The force-push needed to publish them was refused by the permission system, so the pushed commits keep their original messages. That is for the human to decide.

**Rows of `docs/known-bugs-phase0.md` that these fixes flip.** They weren't edited, because this run may write only this file.
- Row 1 (M3) is fixed by M3. Its pinning tests were inverted.
- Row 2 (M2) is fixed by M2. Its pinning tests were inverted, in both files.
- Row 11's harness labels are unchanged, but its receipt number RCP-2025-00112 is now RCP-2025-00111 (M2).
- The invoice numbers cited in rows 9, 10 and 13 for scenario-created March invoices (INV-25-6818, INV-25-4595, INV-25-3654, INV-25-4433) are now counter numbers. The M3 section has the map. Seeded February numbers (INV-25-8370, INV-25-0073) are unchanged.
- A row for M1 (ADR-040 H9) was never added. The probes now pin the fixed behaviour.

## Runs and where the evidence is

- Every run uses its own `mongod`: `GM_MONGO_PORT=27118`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-tier2`. Two runs at once use two databases on it (`GM_DB_NAME=gm_t2_a` / `gm_t2_b`).
- Output directories and compare files are in `C:\dev\sukaan-wt\tier2\golden-master-out\` (not committed). Every compare was run with `GM_DIFF_LINES=100000`, so the compare files hold every changed line.
- **Seed.** `t2-seed` was saved once, at `676528b` (3423 documents). Every candidate and parent run below is `--from-seed golden-master-out/t2-seed`, unless a section says otherwise.

### Baseline and determinism (unchanged tip `676528b`)

| Run | Command | Result |
|---|---|---|
| `t2-base` | `--save-seed golden-master-out/t2-seed --out golden-master-out/t2-base` | exit 0, 27 outputs + manifest, leak check clean, 4 simulated provider calls |
| `t2-base2` | a second fresh run, `--out golden-master-out/t2-base2` | exit 0 |
| compare | `t2-base` vs `t2-base2` (`t2-determinism.compare.txt`) | **28/28 identical, exit 0.** Manifest sha256 `37de1812…5be918`, the same value as the revision 3 runs in `PHASE-0-harness-proof.md` |

---

## M4: a swallowed posting failure raises an alarm

**Branch:** `spike/tier2-m4-posting-alarm`. **Commits:** `118784c` (harness only), `1b2fec9` (the fix).

### What changed in the code (`1b2fec9`)

Every place where a books posting failure is caught and the caller carries on now also:
1. logs an error line that starts with the fixed tag **`[BOOKS_POSTING_FAILED]`**, followed by `company=… operation=… source=TYPE:id error=Name: message`; and
2. writes a **`PostingFailure`** row: a new collection, area **books**, append-only. Its fields are `companyId`, `operation`, `sourceType`, `sourceId`, `errorName`, `errorMessage` and `createdAt`, with indexes on `{companyId, createdAt}` and `{companyId, sourceType, sourceId}`.

Raising the alarm never throws. If the row itself can't be written, a second tagged line says `NOT RECORDED`. The user's request behaves exactly as before.

| Swallow point | `operation` |
|---|---|
| `syncInvoiceBooksNow`: invoice create, edit, bulk, auto and recompute | `INVOICE_SYNC` |
| `runBooksCatchUp`: one record fails (manual and background) | `CATCH_UP` |
| `startBackgroundCatchUp`: the whole job stops | `CATCH_UP_BACKGROUND` |
| `repostSupplierUtilities`: one Invoice fails | `SUPPLIER_UTILITY_REPOST` |
| `reconcileInFlightWaafiTransactions`: an approved transaction fails to finalize (payment and books) | `WAAFI_RECONCILE_FINALIZE` |

Two catches were looked at and left out on purpose. `ensureExpenseCategoriesLinked` in `ExpenseController` links accounts and posts nothing. The Rent Schedule refresh after a payment doesn't touch the books.

**Operator query:** `db.PostingFailure.find({ companyId }).sort({ createdAt: -1 })`, or a log search for `[BOOKS_POSTING_FAILED]`. No HTTP endpoint was added. If one is wanted, it needs a route permission and a service-layer permission check.

**Red, then green.** `src/services/books/posting-failure.test.ts` injects a fault: the posting transaction throws. It **failed 4/4 on `118784c`** (no tag in the log, no row, and the catch-up and re-post recorded nothing), and passes 4/4 on `1b2fec9`. Full suite: 66 files and 709 tests pass (705 before plus 4). `npm run typecheck` is clean.

### The demo scenario never exercises M4

Nothing fails to post in the demo scenario, so the fix alone can't change any existing output. To make the change visible, a **harness-only commit came first** (`118784c`, with no product code):
- **A new output, `05-alarms/posting-failures.json`.** It reads the Company's `PostingFailure` rows raw, so it also runs on code that has no such model, and it resolves each source to its invoice number.
- **A fault hook, `scripts/golden-master/faults/invoice-posting-fault.ts`,** used as `GM_BEFORE_EXERCISE`. The first Invoice journal plan after the seed throws once. That is the manual Invoice for Waberi Heights 305 (`INV-25-2433`), created through `POST /financial/invoices`. Invoice creation swallows the failure, the request still succeeds, and the Invoice is posted later, when W03's payment re-syncs it.

**Re-capturing the baseline at `118784c`** (`m4h`) and comparing it with `t2-base` (`m4-harness.compare.txt`) gives **27/29 identical, exit 1**. Exactly two things differ:
- `05-alarms/posting-failures.json` exists only in the candidate. Its content is `[]`.
- `manifest.json` gains one `files[]` entry for that output (12 added lines: file, endpoint, screen and an empty register report). Its `documentCounts` are unchanged.

### Delta 1: the fix on the demo scenario (`m4.compare.txt`)

`m4h` (parent, `118784c`) against `m4` (`1b2fec9`): **29/29 identical, exit 0.** This is expected and correct. The demo scenario never fails to post, and the fix changes nothing else. The manifest sha256 is `f59e9fd4fb75e45e…` on both sides.

### Delta 2: the fix under the fault (`m4-fault.compare.txt`)

`m4h-fault` (parent with the hook) against `m4-fault` (fix with the hook): **25/29 identical, exit 1.** Four files differ.

1. **`05-alarms/posting-failures.json`: this is the fix.** `[]` becomes one row:
   ```
   + { "errorMessage": "GM fault injection: the books posting of this Invoice failed", "errorName": "Error",
   +   "operation": "INVOICE_SYNC", "source": "INV-25-2433", "sourceType": "INVOICE" }
   ```
   Both runs logged the old line (`Invoice … could not be posted to the books (will retry on its next change)`). Only the candidate also logged `[BOOKS_POSTING_FAILED] company=… operation=INVOICE_SYNC source=INVOICE:… error=Error: GM fault injection…` (`golden-master-out/m4-fault.log`).
2. **`02-payment-allocation/waafipay.json` (9 lines), `payments.json` (6 lines) and `invoices-after.json` (2 lines).** Each `-` line has a matching `+` line, and every one of these 17 pairs is the same substitution, `INV-00000e5d-m8e9j1c0` → `INV-00000e5e-m8e9j1c0`. That string is W06's WaafiPay `referenceId`. It appears as `referenceId`, as `gatewayReference`, inside `notes` (`WaafiPay · INV-…`), and inside the receipt e-mail HTML that `payments.json` carries.
   - **Why it moves:** `generateWaafiReferenceId` embeds the **last 8 hex digits of the Invoice's raw ObjectId** (`waafi-invoice-payment.service.ts:60-62`). The harness (control C4) hands out ids from one increasing counter. The alarm row is one more document, written right after the manual Invoice, so every id created after it is one higher. Waberi Heights 104's March Invoice is created later, by auto-generate. The R1 mask turns whole ObjectIds into per-collection ordinals, which absorbs the shift everywhere else: `Invoice#122` and `FinancialPayment#112` are the same on both sides. It can't absorb an 8-digit fragment inside a string.
   - **So this is a consequence of writing the alarm row, not a behaviour change.** No amount, status, allocation, receipt number or posting differs. Every other line of the four files is identical.

**Nothing else differs.** Both trial balances, the journal lines, all six Owner statements, Cash & Bank, the health check and the invoice outputs are identical between the two fault runs. The fix changes nothing but the alarm.

**Unproven or not done for M4.**
- Only `INVOICE_SYNC` has a golden-master fault run. `CATCH_UP` and `SUPPLIER_UTILITY_REPOST` are covered by unit tests only (`posting-failure.test.ts`). `WAAFI_RECONCILE_FINALIZE` and `CATCH_UP_BACKGROUND` have no test of their own; they call the same `raisePostingFailure` the tested paths call.
- The architecture test needs `PostingFailure` added to `area-register.ts` as `books` (see the Summary for the check).

---

## M1: WaafiPay, at most one payment per transaction

**Branch:** `spike/tier2-m1-waafipay`, stacked on M4. **Commits:** `197a87b` (harness only), `033fe80` (the fix).

### What changed in the code (`033fe80`)

- **Finalize is race-safe.** `finalizeWaafiPayTransaction` now does three things in **one** `withCashAndBankTransaction`:
  - checks for an existing gateway payment;
  - creates the payment, with its cash and its books;
  - **marks the `WaafiPayTransaction` COMPLETED.**

  Concurrent finalizes (webhook, poll, reconcile, synchronous success) all write the same transaction row. MongoDB aborts one of them with a write conflict, the wrapper re-runs it, and the re-run finds the payment. A P2002 from the new index is resolved the same way. The fast path outside the transaction (an existing payment found before the transaction opens) is kept as it was.
- **`getOrCreateWaafiPayPaymentMethod`** was a find-then-create race. The race test found it. It now re-reads on P2002.
- **Approval after a cancel or the stale auto-fail.** If a FAILED or CANCELLED transaction gets a fresh provider answer that says approved, the payment is recorded and `[WAAFI_LATE_APPROVAL]` is logged. With no such answer, it stays terminal, as before.
- **The webhook amount is checked.** For an HPP authorization, the amount (within 0.005) and the currency (when it is sent) must match the transaction. If they don't, nothing is recorded, the transaction keeps its status, its `responseMsg` says why, and `[WAAFI_AMOUNT_MISMATCH]` is logged.
- **The overpay check now applies.** `assertNotOverpaid` lets rent go over only for the gateway payment being recorded (`allowRentOver: !!payment.gatewayReference`). Before, one gateway payment on an Invoice exempted every later payment on it, including a duplicate WaafiPay payment. A gateway payment above the balance is still recorded, because the money is taken, with the excess on rent as before. It now logs `[WAAFI_OVERPAYMENT]`.
- **`gatewayReference` is unique for new records.** A partial unique index, `FinancialPayment_companyId_gatewayReference_key`:
  - key `{companyId: 1, gatewayReference: 1}`;
  - `partialFilterExpression: {gatewayReference: {$type: "string"}, createdAt: {$gte: T}}`.

  It is created by the new reviewed script **`scripts/indexes-up.ts`**, not by `db push`, and nothing is added to `schema.prisma`. The script:
  - is idempotent;
  - is all-or-nothing: it checks every index first, and if a later create still fails, it drops the ones it created in that run;
  - supports `--dry-run` and `--down`;
  - doesn't read `.env`;
  - refuses with exit 2 unless `DATABASE_URL` is set in the environment, `--confirm-database <name>` matches it, and `UNIQUENESS_CUTOFF` is valid;
  - exits 1, with the duplicate count and the latest duplicate's `createdAt`, when an index can't be built.

  **T is configuration** (`src/config/uniqueness-cutoff.ts`). The environment variable `UNIQUENESS_CUTOFF` must hold an ISO 8601 instant with `Z` or an offset. It has **no default**.

  The golden-master hook `scripts/golden-master/hooks/indexes-up.ts` runs the same `applyPartialUniqueIndexes`, through Prisma's `$runCommandRaw`.

**Tests.**
- `src/services/financial/waafi-invoice-payment.m1.test.ts` **failed 8/11 on `197a87b`**:
  - two concurrent finalizes made 2 payments;
  - nothing was recorded after CANCELLED or FAILED;
  - a mismatched amount and a mismatched currency were recorded;
  - a manual overpay was accepted;
  - `webhookAmountMatches` didn't exist;
  - "a finalize after the payment exists" failed through the race test's leftover second finalize, which wrote into the next fixture.

  All 11 pass on `033fe80`.
- `src/lib/partial-unique-indexes.mongo.test.ts` passes **11/11 against my own mongod** (`TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27118/?replicaSet=rs0&directConnection=true`, database `tier2_index_test`, synthetic documents):
  - duplicates created before T are tolerated: the index builds, both documents are still read, and a re-run reports EXISTS;
  - a collision after T fails with E11000;
  - **with T earlier than an existing duplicate the index refuses to build**: state `DUPLICATES`, "1 duplicate group(s) (2 documents) … the latest duplicate was created 2026-12-11T00:00:00.000Z. The cutoff is set too early", and no index is left. As a process, the script **exits 1** with that message, prints "FAILED. No index was left half-built", and creates nothing;
  - a non-partial unique on the same key (as `db push` would create) is a CONFLICT and isn't replaced;
  - `--down` drops only its own indexes;
  - the script's refusals exit 2;
  - a re-run of the script reports EXISTS.

  Without the variable, the 9 mongod cases are skipped.
- Full suite: 68 files, 722 passed, 9 skipped. `npm run typecheck` is clean.

### The demo scenario didn't exercise M1, so probes come first (`197a87b`, harness only)

ADR-040 H9 asked for the M1 probe. The main WaafiPay steps W02 to W08 run one at a time and send the right amount, so today's code passes them. Two probes were added in their own output, `02-payment-allocation/waafipay-m1-probes.json`. They run after every other write in the scenario, so no earlier record moves.
- **W09.** Initiate 100 on Waberi Heights 201 (`INV-25-1993`). The provider says PENDING. Then a **correctly signed** approval webhook says the amount is **1.00**.
- **W10.** Initiate 80 on Waberi Heights 202 (`INV-25-9411`). The provider says PENDING. Staff cancel it (`POST …/waafi-cancel/:ref`), and then the **approval webhook arrives** (80).

`waafipay.json`'s `providerCalls` became a snapshot taken when that output is pushed. Its content is unchanged, and `waafipay.json` is identical.

**Baseline re-captured at `197a87b` (`m1h`), compared with `m4` (`m1-harness.compare.txt`): 23/30 identical, exit 1.** This pins today's behaviour. W09 records a **100** payment (RCP-2025-00113, PARTIAL) against an approval for 1.00. W10 records **nothing**: the transaction stays CANCELLED (its `responseMsg` reads "Payment approved"), and INV-25-9411 still owes 400. The other changes are W09's payment flowing through the money outputs:

| File | Changed lines | What |
|---|---|---|
| `waafipay-m1-probes.json` | new file | the probes |
| `owner-fadumo-ledger.json` | 72 | RENT_INCOME 100 and SERVICE_FEE 8 on Waberi Heights 201 |
| `cash-and-bank.json` | 394 | EVC Plus +100, and the latest-50 movement window shifts by one |
| `journal-lines.json` | 5 | the PAYMENT RCP-2025-00113 entry, e380 |
| `trial-balance-2025-03-31.json` | 20 | |
| `books-health-check.json` | 12 | |
| `manifest.json` | 28 | the new file entry, plus counts: FinancialPayment 112→113, JournalEntry 379→380, AccountTransaction 197→198, OwnerLedgerTransaction 224→226, waafipay_transactions 2→4 |

### Delta: the fix (`m1.compare.txt`)

The fix was run with the release's index step, `GM_BEFORE_EXERCISE=scripts/golden-master/hooks/indexes-up.ts`, from `t2-seed`. The hook placed T at `2025-03-18T09:00:03.600Z`, 1 ms after the newest seeded FinancialPayment, and created the index (CREATED).

**Control:** the same fix without the hook (`m1-nohook`) against `m1`: **30/30 identical, exit 0** (`m1-index-control.compare.txt`). The index itself changes no output.

**`m1h` against `m1`: 24/30 identical, exit 1.** Six files differ, and the manifest doesn't (FinancialPayment stays at 113: one payment is gone and another appears).

1. **`waafipay-m1-probes.json` (367 lines). This is the fix (#21, #22).**
   - **W09 after:** the transaction is `PROCESSING`, with `responseMsg` "Webhook amount 1 does not match 100; not recorded". Its payments are `[]`. INV-25-1993 is `OVERDUE`, paid 0, balance 400. **Before:** COMPLETED, a 100 payment, PARTIALLY_PAID, balance 300.
   - **W10 after:** `COMPLETED`, with one payment of **80**, RCP-2025-00113, PARTIAL. INV-25-9411 is `PARTIALLY_PAID`, paid 80, balance 320. **Before:** CANCELLED, no payment, balance 400.

   The step responses (W09a, W09b, W10a, W10b, W10c) are byte-identical. All 367 lines are the payment detail block moving from W09 to W10, plus the status and invoice fields above.
2. **`owner-fadumo-ledger.json` (24 lines).** Waberi Heights 201 belongs to Fadumo, and so does 202. RENT_INCOME 100 on Unit 201 becomes 80 on Unit 202. SERVICE_FEE 8.00 becomes 6.40 (her 8 %). The closing `balance` goes from 7972 to 7953.6, and the two `runningBalance` values move by the same amount.
3. **`journal-lines.json` (10 lines).** Entry e380, PAYMENT RCP-2025-00113, keeps its ordinal. EVC Plus Dr 100.00 becomes Dr 80.00, Tenant Receivable Cr 100.00 becomes Cr 80.00, 2110 Dr 100.00 becomes Dr 80.00, 2100 Cr 92.00 becomes Cr 73.60, and 4100 Cr 8.00 becomes Cr 6.40. The unit changes from 201 to 202.
4. **`trial-balance-2025-03-31.json` (20 lines).**
   - EVC Plus debit: 25144.59 → 25124.59 (−20).
   - Tenant Receivable debit: 14974.70 → 14994.70 (+20).
   - Owner Funds Payable credit: 35038.32 → 35019.92 (−18.40).
   - Uncollected Owner Rent credit: 11443.20 → 11463.20 (+20).
   - Service Fee Income credit: 3840.98 → 3839.38 (−1.60).
   - The per-account totals move by the same amounts on both sides. *(Corrected by the ledger review, condition 6, brief 6: the grand totals do **not** move. They stay at 111,002.60 debit and credit, `balanced: true`. The original sentence said they moved.)*
5. **`cash-and-bank.json` (8 lines).** The EVC Plus balance (list and detail) goes from 25144.59 to 25124.59, and its top movement from 100 to 80 (`balanceAfter` follows).
6. **`books-health-check.json` (12 lines).** The same three balances (cash, Owner Funds Payable, Tenant Receivable) move on both the `expected` and the `actual` side. The existing 0.01 gap on Tenant Receivable (14974.70 against 14974.71, now 14994.70 against 14994.71) is unchanged.

**What did not change:**
- `waafipay.json` (W01 to W08) is byte-identical. That includes W04 and W05, the re-delivered approval, which still records nothing more.
- No other file changed.
- The `[WAAFI_OVERPAYMENT]` path and the new refusal of a manual overpayment never happen in the scenario. They are covered by unit tests only.

**Decided, or not done, in M1:**
- **The legacy callback** (`?token=`, no signature) carries no amount, so the amount check covers only the signed HPP webhook. Whether the legacy callback should still be able to finalize at all is an open question for the human.
- **Webhook event dedupe is still check-then-record.** It is harmless now, because a double delivery can't make a second payment.
- **A gateway overpayment is recorded, not refused**, because the money has already been taken. Refusing it would bring back #21. It logs `[WAAFI_OVERPAYMENT]` so staff refund the excess. It doesn't write a `PostingFailure` row, because it isn't a posting failure. If the human wants a durable record here too, it is a small addition.
- **One side effect:** once a gateway overpayment has put rent over on an Invoice, a later manual payment on that Invoice is refused, even for another charge, because the overpay check is cumulative. This was judged rare and acceptable.
- **The `m1h` run label** reads "uncommitted changes in src/". Three new, untracked files existed in `src/` at that moment (`src/config/uniqueness-cutoff.ts`, `src/lib/partial-unique-indexes.ts`, and a test). No code imported them, and the tracked tree was exactly `197a87b`.

---

## M3: invoice numbers from a counter

**Branch:** `spike/tier2-m3-invoice-numbers`, stacked on M1. **Commit:** `b2ac1ee`. No harness commit: the scenario already creates invoices on every run.

### What changed in the code

- **A new collection, `DocumentNumberCounter`** (area **pm**): `{companyId, kind, period, lastNumber}`, with `@@unique([companyId, kind, period])`. M2 uses it too. *(Brief 8 base, 2026-11-07: registered **books**, not pm, so any Module may number its documents; RUN-DECISIONS O-2.)*
- **`generateInvoiceNumber(companyId, db?)`:**
  - takes the next number with **one atomic `$inc`**;
  - formats it **`INV-<YY>-<6 digits>`**. This is the R3-5 / D3 default (a): a wider format for new numbers only;
  - skips any number already held, so a collision can never fail the request (no 500);
  - uses the caller's transaction when given one.
- **On first use,** the counter is created with `lastNumber` = the highest `INV-YY-NNNNNN` the Company already holds for that year. That is the floor. The old random numbers are `INV-YY-NNNN`, a different format, so they can never collide, and they are **never renumbered**. Creating the counter is safe under P2002.
- **The utility-only invoice** (`invoicePendingUtilityCharges`) now takes its number **inside its transaction**. That transaction now runs on the retrying `withCashAndBankTransaction` instead of a plain `prisma.$transaction`, so a counter write conflict re-runs it.
- **Manual, bulk and auto invoice creation** aren't transactional today (backend-money §2; M4's scope is the alarm, not this). Their `$inc` is atomic on its own, so a create that then fails leaves a gap, never a duplicate.
- **The year is still the server's (UTC).** Unchanged, and out of scope.
- `Invoice @@unique([companyId, invoiceNumber])` is unchanged.

**Pinning tests updated.** The three `KNOWN BUG M3` tests in `src/services/financial/account-ledger.service.known-bugs.test.ts` pinned exactly this bug. They are replaced by five "M3 FIXED" tests:
- the numbers are sequential and draw no random number;
- a number is reserved when it is handed out;
- the floor sits above an existing `INV-26-000041`, and `INV-26-0007` is left alone;
- a held number is skipped without an error;
- each Company and each year has its own sequence.

**These five failed 5/5 on `033fe80`** and pass on the fix. `docs/known-bugs-phase0.md` row 1 should be marked fixed by Tier 2. That edit isn't made here, because this run may write only this file. Full suite: 68 files, 724 passed, 9 skipped. Typecheck is clean.

### Delta (`m3.compare.txt`: `m1` against `m3`, both with the index hook, from `t2-seed`)

**Control:** `m3` against `m3-nohook`: **30/30 identical** (`m3-index-control.compare.txt`).

**18/30 identical, exit 1. Twelve files differ, the manifest doesn't, and no document count changes.** Every changed line is one of three kinds:

1. **Invoice numbers: this is the fix.** Each of the 34 invoices the scenario creates gets a counter number in creation order, where it used to get a random one:
   - the manual invoice for Waberi Heights 305: INV-25-2433 → **INV-25-000001**;
   - bulk: Bakara Plaza G01 to 203 → 000002–000011, Hodan Towers 101 to 403 → 000012–000025, and the 306 back-rent invoice INV-25-3654 → **000026**;
   - auto: Waberi Heights 101 → 000027, 102 → 000028, 103 → 000029, 104 → 000030, 201 → 000031, 301 → 000032, 302 → 000033, 202 → 000034.

   The full map comes from comparing `invoice-list-2025-03.json` in `m1` and `m3`. **522 old-format occurrences change into 522 new-format ones**, wherever an invoice number is printed:
   - `invoiceNumber` fields;
   - memos (`Invoice INV-…`);
   - `journal-lines.json` source keys. That file is sorted by source key, so its lines also **reorder** (278 lines, the same entries);
   - receipt and e-mail texts in `payments.json`;
   - WaafiPay purchase descriptions.

   **Seeded invoices keep their numbers.** The February invoices INV-25-0073, INV-25-8370 and INV-25-2261 are unchanged in `invoices-after.json`. That is the "never renumbered" rule, shown on real history.
2. **WaafiPay references (100 lines): a consequence of the new counter document.**
   - `INV-00000d61-m8e9j1c0` → `…d62…` (W02, Waberi Heights 305);
   - `INV-00000e61-…` → `e62` (W06);
   - `INV-00000e65-…` → `e66` (W09);
   - `INV-00000e71-…` → `e72` (W10).

   They appear as `referenceId`, `gatewayReference`, `reference_id` and `notes`. `generateWaafiReferenceId` embeds the last 8 hex digits of the invoice's **raw ObjectId**. The `DocumentNumberCounter` document is created by the first invoice of the run, so it takes one id from the harness's id counter (control C4), and every later raw id is one higher. R1 labels absorb that everywhere else; they can't absorb an id fragment inside a string. This is the same effect explained under M4.
3. **`x-webhook-signature` headers (5 pairs).** These are in `waafipay.json` (W03, W04, W05) and `waafipay-m1-probes.json` (W09b, W10c). The harness signs each webhook body with HMAC-SHA256, and the bodies carry the references from item 2 (and, in `waafipay.json`, nothing else changed in them).

**Nothing else changed.** No line outside these three kinds differs: a filter for `INV-25-NNNN(NN)`, the reference pattern and the signature key leaves nothing over. Amounts, statuses, balances, receipt numbers, both trial balances, every Owner statement, Cash & Bank and the health check are all identical.

**A mask removed.** Invoice numbers no longer depend on the seeded `crypto.randomInt` stream, control C3. ADR-016 and ADR-034 said fixing M3 would remove a mask. Invoice numbers were already compared, not masked (ADR-040 H2), so what goes away is the dependence on the random stream, not a register entry.

---

## M2: receipt numbers from a counter, and the partial unique index

**Branch:** `spike/tier2-m2-receipt-numbers`, stacked on M3. **Commit:** `3d2e887`. No harness commit.

### What changed in the code

- **`generateReceiptNumber(companyId, db?)`** now takes numbers from the per-Company, **per-year** `DocumentNumberCounter`, with kind `RECEIPT` and period `YYYY`.
  - **The format is unchanged:** `RCP-YYYY-NNNNN`.
  - **The floor (D2):** on first use, the counter starts at the highest sequence already issued with that year prefix. So a new receipt never reuses a number a customer holds (gap b4).
  - It skips any number already held, whether historical or typed by a user.
  - Historical duplicates are left as they are.
  - **On D2, R2 and R4:** the floor is computed lazily, in code, from the same data the A3 survey reads. That replaces seeding counter documents as a separate data operation (R2). The values are the same, and R4's check ("floors in place") becomes "the counter document, once created, holds the A3 maximum". **This is a change to the plan, for the human to accept.** If the operator wants the floors visible before the release, a seeding script is a small addition.
- **Every caller now takes the number inside the payment's own transaction:** manual and bulk payments (`PaymentController`), WaafiPay finalize, and deposit settlement. A refused payment uses no number.
- **A counter created outside an already-started transaction** isn't in that transaction's snapshot. That is a MongoDB property, and the FakePrisma test reproduced it. So the generator reports it as a write conflict (P2034), and the retrying runner re-runs the transaction. `supplier-bill.service.ts` uses the same device. Every caller runs on `withCashAndBankTransaction`.
- **Deposit settlement covering several invoices.** **Decided:** one receipt number **per payment row**. N invoices give N payments with N numbers. A single shared number would break the `{companyId, receiptNumber}` uniqueness the index enforces from T. Today, every row gets the same number.
- **The partial unique index `FinancialPayment_companyId_receiptNumber_key`:**
  - key `{companyId: 1, receiptNumber: 1}`, with `partialFilterExpression: {createdAt: {$gte: T}}`;
  - added to `scripts/indexes-up.ts`, with Prisma's own name (plan §7.2);
  - **no `@@unique`** in `schema.prisma`.
- **A user-typed receipt number already used since T** is now refused cleanly: 409 for a single payment, a row failure for bulk, where it would otherwise be a P2002 and a 500. **Unproven:** there is no test of this handler branch, and the scenario never types a duplicate.

**Tests.**
- **Pinning tests updated.** These pinned exactly the bug fixed here and are inverted to "M2 FIXED":
  - the three `KNOWN BUG M2` tests in `account-ledger.service.known-bugs.test.ts`, now four tests;
  - the one in `deposit-settlement.service.known-bugs.test.ts`, which now runs on the retrying runner, as `LeaseController` does, and expects `…00002`, `…00003`.

  **4 of the 5 failed on `b2ac1ee`.** The fifth, "the floor sits above the existing numbers", also held under count+1 in that fixture. `docs/known-bugs-phase0.md` row 2 should be marked fixed; that edit wasn't made here.
- `partial-unique-indexes.mongo.test.ts` passes **14/14 on my mongod**, with both indexes:
  - before-T duplicates are tolerated;
  - a collision after T fails with E11000;
  - **a wrong T refuses to build, the process exits 1, and no index is left**;
  - **all-or-nothing:** a receipt duplicate after T stops the gateway index from being created too;
  - a CONFLICT with a non-partial unique;
  - `--down`;
  - the script's refusals exit 2;
  - a re-run reports EXISTS.
- Full suite: 68 files, 725 passed, 12 skipped (the mongod cases). Typecheck is clean.

### Delta (`m2.compare.txt`: `m3` against `m2`, both with the index hook, from `t2-seed`)

The hook now reports **CREATED for both indexes** at T = `2025-03-18T09:00:03.600Z`.

**Control:** `m2` against `m2-nohook`: **30/30 identical** (`m2-index-control.compare.txt`).

**17/30 identical, exit 1. Thirteen files differ, the manifest doesn't, and no document count changes.**

**Every changed line contains a receipt number, and every change is the same shift:** `RCP-2025-00096 … RCP-2025-00113` become `RCP-2025-00095 … RCP-2025-00112`. Each number moves down by exactly one, and the occurrence counts match number for number. For example, 00103 appears 34 times on the `-` side and its successor 00102 appears 34 times on the `+` side. A filter for `RCP-2025-NNNNN` leaves no other changed line.

| File | Changed lines |
|---|---|
| `payments.json` | 226 |
| `journal-lines.json` | 228 (memos and source keys; the file is sorted by source key) |
| `cash-and-bank.json` | 38 |
| `invoices-after.json` | 32 |
| `transcript.json` | 28 |
| `owner-khadija-ledger.json`, `owner-fadumo-ledger.json` | 8 each |
| `owner-abdirahman-ledger.json` | 6 |
| `owner-mohamed-ledger.json`, `owner-abdikarim-ledger.json` | 4 each |
| `cancellation.json`, `waafipay.json`, `waafipay-m1-probes.json` | 4 each |

**Where the shift starts, and why it is the fix.** From `transcript.json`:
- P01 to P07 keep `RCP-2025-00090` to `…00094`, and P08 keeps the typed `MANUAL-0001`.
- **From P09**, the sequence is one lower: P09 `…00096` → `…00095`, P10 `…00097–99` → `…00096–98`, and so on, to P24 `…00110` → `…00109`. The WaafiPay receipts (`…00111`, `…00112`) and probe W10's `…00113` move the same way.

Under count+1, P08's user-typed receipt took a place in the count, so **`RCP-2025-00095` was never issued**: the sequence had a hole, and depended on how many rows existed rather than which numbers were issued. That is M2's "the count includes user-typed numbers" (known-bugs row 2). The counter is gapless. It starts at the floor, here 89, the highest `RCP-2025-` already issued in the seed, so P01 is still `…00090`.

**No amount, allocation, status or balance changed.** Both trial balances and the health check are identical.

**Not exercised by the scenario:** a deposit settlement (the scenario has none; covered by the unit test), concurrent payments (covered by the counter's atomic `$inc` and the unit tests), and a typed duplicate after T (unproven, above).

---

## M9: invoices are never hard-deleted

**Branches:**
- `sukaan-api` `spike/tier2-m9-no-hard-delete`, stacked on M2. Commits `1b87dbc` (harness only) and `87d2898` (the fix).
- `sukaan-web` `spike/tier2-m9-no-hard-delete`, from `main` `09a6374`. Commits `cfdf441` and `d177dc6`.

### What changed

**API (`87d2898`).**
- `DELETE /api/v1/admin/financial/invoices/:invoiceId` keeps its 404 and manager-scope checks, then **refuses**:
  ```
  409 { success: false, code: "INVOICE_DELETE_NOT_ALLOWED",
        error: "Invoices can't be deleted. Cancel <number> instead (cancel its payments first): it stays listed as Cancelled." }
  ```
  This follows the API's existing refusal shape (status, `success: false`, `error` and `code`), as in `cancelPayment`'s `GATEWAY_PAYMENT_USE_REFUND`. The route stays so an old client gets a clear answer instead of a bare 404.
- **`hardDeleteInvoice` is removed from `invoice.service.ts`.** That is the service layer, so no job, import or script can reach it.
- Cancellation (`POST …/:invoiceId/cancel`) is unchanged.
- The one other invoice row delete in the code is `src/prisma/purge-company-data.ts` (`db:purge`, a dev purge of a whole Company). It is untouched and outside the API.

**Web (`cfdf441`, `d177dc6`).**
- **Invoice detail:** the header "Delete" button, the side panel's "Delete permanently" button, the delete mutation and the `HardDeleteConfirmDialog` are removed.
- **Invoices list:** the row "Delete invoice" action, its mutation, its dialog and the now-unused imports are removed. `getInvoiceColumns` no longer takes `onDelete`.
- The `HardDeleteConfirmDialog` component itself is kept. Nothing uses it now; deleting the component is a separate decision.
- **Typecheck** (`npx tsc --noEmit -p .`) passes.
- **Lint couldn't run, and this was already so before the change.** The repo's `lint` script is `next lint`, which Next 16 no longer has. `npx eslint` with `eslint.config.mjs` crashes with "Converting circular structure to JSON", even on an untouched file (`app/layout.tsx`).

**Tests (API).** `src/controller/admin/financial/invoice-delete.m9.test.ts` **failed 2/3 on `1b87dbc`**. The old path answered 400 in that in-memory fixture rather than 409; the golden master below shows what it really does, a 200 deletion. `hardDeleteInvoice` was still exported. 3/3 pass on the fix. Full suite: 69 files, 728 passed, 12 skipped. Typecheck is clean.

**Commit message corrected.** `87d2898` is the fix commit with its message amended: the first version named a wrong parent hash. Its tree is identical to the unamended `c31d346` (`61243e82…`), at which the `m9` and `m9-fault` runs were taken. Their logs print `c31d346`.

### Why a probe, and a fault hook

The demo scenario never calls DELETE. Even when it does, every demo invoice is in the books, and today's code already refuses to delete an invoice that is in the books ("in the books … Cancel it instead"). **The destructive branch runs only for an invoice the books never saw.** That means one dated before the books start, or one whose posting failed and was swallowed (M4).

So the harness-only commit `1b87dbc` adds `01-invoice-generation/invoice-delete-m9-probe.json`. It runs after every other write, in five steps:
1. create an April invoice for Waberi Heights 305 (`INV-25-000035`), "issued early by mistake";
2. DELETE it;
3. GET it;
4. cancel it;
5. GET it.

It also adds a fault hook, `scripts/golden-master/faults/m9-unposted-probe-invoice.ts`. The hook makes the journal plan throw for 305 invoices that carry no deposit, which matches only the probe. That leaves the probe invoice unposted, as a swallowed posting failure would.

The M9 runs don't use the index hook. The M1, M3 and M2 controls showed that it changes no output. The parent for the harness compare is therefore `m2-nohook`.

**Baseline re-captured at `1b87dbc` (`m9h`), compared with `m2-nohook` (`m9-harness.compare.txt`): 27/31 identical, exit 1.**
- The new probe file. The DELETE is **409, "This Invoice is in the books and cannot be deleted. Cancel it instead (cancel its payments first)."** The old handler maps any message containing "payments" to 409. The invoice stays PENDING, and the cancel gives CANCELLED.
- `journal-lines.json`: +4 lines. e381 INVOICE INV-25-000035 Dr 1100 550.00 / Cr 2110 550.00 (Khadija) `[REVERSED]`, and e382, its reversal `[REVERSAL]`.
- `trial-balance-2025-03-31.json`, 8 lines. Only `totalDebit` and `totalCredit` of the two accounts move, by +550 (1100: debit 83107.8 → 83657.8 and credit 68113.1 → 68663.1; 2110: credit 54850 → 55400 and debit 43386.8 → 43936.8). The net balances are unchanged, because the posting and its reversal cancel out.
- `manifest.json`: the new file entry, plus counts Invoice 126→127 and JournalEntry 380→382.

**The parent's fault run (`m9h-fault`) shows the defect.** The DELETE answers **200 "Invoice INV-25-000035 permanently deleted"**. The GET, the cancel and the GET after it all answer **404**. The invoice row is gone. **The run then exits 1, through the harness's own check** ("2 ObjectId(s) in the outputs match no document in the database: 67d93610000000000000101c", in the probe file and in `05-alarms/posting-failures.json`). The M4 alarm row still points at the invoice that was deleted afterwards. The outputs were written, so the compare is still valid. The harness failing on a vanished document is itself the M9 evidence.

### Delta 1: the fix, normal run (`m9.compare.txt`: `m9h` against `m9`)

**30/31 identical, exit 1.** Only `invoice-delete-m9-probe.json` differs, by 3 lines in the DELETE response:
```
-       "error": "This Invoice is in the books and cannot be deleted. Cancel it instead (cancel its payments first).",
+       "code": "INVOICE_DELETE_NOT_ALLOWED",
+       "error": "Invoices can't be deleted. Cancel INV-25-000035 instead (cancel its payments first): it stays listed as Cancelled.",
```
The status stays 409. GET, cancel and GET are identical. For an invoice that is in the books, the only change is a refusal that no longer depends on whether the invoice was posted.

### Delta 2: the fix under the fault (`m9-fault.compare.txt`: `m9h-fault` against `m9-fault`)

**28/31 identical, exit 1.** The candidate run itself exits 0: no vanished document.

1. **`invoice-delete-m9-probe.json` (208 lines). This is the fix.** The DELETE goes from 200 "permanently deleted" to **409 `INVOICE_DELETE_NOT_ALLOWED`**. The GET goes from 404 to **200, the invoice PENDING**. The cancel goes from 404 to **200 "Invoice cancelled"**. The final GET goes from 404 to **200, CANCELLED**. The create response's `id` changes from the raw `67d93610000000000000101c` (labelled as unknown, because the document was gone) to `Invoice#127`. The 208 lines are the three bodies, which hold full invoice detail now that the invoice exists.
2. **`05-alarms/posting-failures.json` (2 lines).** The M4 alarm row for the probe invoice's failed posting (INVOICE_SYNC, present on both sides) now resolves its source to `INV-25-000035`. Before, it held an unknown id, because the invoice it named had been deleted.
3. **`manifest.json` (14 lines).** The `unknownIds` lists of the two files above empty out, and the probe file's `idLabels` and `auditStamps` counts change from 5 to 6 and from 1 to 2. `documentCounts` Invoice goes from 126 to 127: the invoice still exists.

Nothing else differs. With the fault, the probe invoice was never in the books, so the journal lines and trial balances are identical on both sides.

---

## Ledger review (2026-11-06)

**Reviewer:** the ledger agent (money correctness). I had not seen the work before this review. I judged it from the code (`git diff <parent> <commit>`), the compare files and output trees in `C:\dev\sukaan-wt\tier2\golden-master-out\`, and my own re-runs. Nothing was committed or pushed. The worktree is back on `spike/tier2-m9-no-hard-delete` (`87d2898`), clean, with `prisma generate` re-run.

### Verdicts

| Fix | Verdict | One-line reason |
|---|---|---|
| M4 | **ACCEPTED WITH NOTES** | The delta is exactly the alarm row plus 17 pairs of a raw-id fragment. Notes are for the release, not the delta |
| M1 | **ACCEPTED WITH NOTES** | W09 and W10 are correct and balanced. The follow-on effects are exactly what they imply. One write-up sentence is wrong, and two release conditions apply |
| M3 | **ACCEPTED** | Mechanically, every changed line is an invoice-number map, one of four raw-id fragments, or an HMAC signature that recomputes from its body |
| M2 | **ACCEPTED WITH NOTES** | The delta is exactly "every RCP-2025-N with N ≥ 96 becomes N−1". **A typed receipt number can still duplicate a pre-cutoff number after T.** That must be closed before the release |
| M9 | **ACCEPTED** | Normal run: refusal text only. Fault run: the invoice survives and is cancelled. My re-run of the fault run matches 31/31 |

No fix is rejected. Every compare changes no more than its delta describes, and every fix changes the golden master (M4 and M9 only under their fault hooks, as documented).

### How I checked (independent of the write-up)

**Mechanical replays of the M2 and M3 deltas** (scripts in my session scratchpad, not committed):
- **M2.** In `m3`, every `RCP-2025-(\d{5})` with N ≥ 96 was replaced by N−1. The result is **byte-identical to `m2` in all 13 changed files**, with 0 unexplained.
- **M3.** I built the old→new invoice-number map from every `Invoice#n` label in both trees: 34 changed, 22 unchanged. I applied it, plus the four reference fragments `d61→d62`, `e61→e62`, `e65→e66` and `e71→e72`. I masked **only** the `x-webhook-signature` value. All 12 changed files then match, with `journal-lines.json` as a pure reorder.

**Re-runs on my own mongod** (`GM_MONGO_PORT=27122`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger`, from `t2-seed`, `prisma generate` after each checkout; mongod stopped afterwards and port 27122 confirmed closed):

| Re-run | Code | Compared with | Result |
|---|---|---|---|
| `rv-m1h` | `197a87b` | `golden-master-out/m1h` | **30/30 identical** |
| `rv-m1` (index hook) | `033fe80` | `golden-master-out/m1` | **30/30 identical**; against `rv-m1h`, the same 6 files differ with the same sha256 values as `m1.compare.txt` |
| `rv-m2` (index hook) | `3d2e887` | `golden-master-out/m2` | **30/30 identical**; both indexes CREATED at T = 2025-03-18T09:00:03.600Z |
| `rv-m9-fault` (M9 fault hook) | `87d2898` | `golden-master-out/m9-fault` | **31/31 identical** |

**Why `m1h` needed it.** `m1h.log` records `candidate code 1b2fec9 (uncommitted changes in src/ or prisma/)`, not `197a87b`. The write-up says the tracked tree was exactly `197a87b`, but the label can't show that, because `scripts/` changes are not part of it. The re-run at the committed `197a87b` reproduces `m1h` exactly, so the parent of the M1 delta stands.

**A provenance discrepancy that doesn't matter.** The write-up says the `m9` and `m9-fault` logs print `c31d346`. They print `87d2898`.

### M4 (`118784c` harness, `1b2fec9` fix)

**Every line accounted for.**
- `m4.compare.txt`: **29/29 identical** (manifest `f59e9fd4…` on both sides).
- `m4-fault.compare.txt`: 4 files differ.
  - `05-alarms/posting-failures.json`: `[]` becomes one row (`INVOICE_SYNC`, `INV-25-2433`, `Error`, `GM fault injection…`). **This is the fix.**
  - `waafipay.json` (9 pairs), `payments.json` (6) and `invoices-after.json` (2) hold 17 pairs. Every one is the substitution `INV-00000e5d-m8e9j1c0 → INV-00000e5e-m8e9j1c0`, including the copy inside the receipt e-mail HTML.
- **That string is W06's WaafiPay reference, built from a raw id.** `generateWaafiReferenceId` builds it as `` `INV-${invoiceId.slice(-8)}-${Date.now().toString(36)}` `` (`waafi-invoice-payment.service.ts:61-67` at `1b2fec9`). So it embeds the raw ObjectId tail.
  - W06 is a synchronous `API_PURCHASE` (no webhook body), so **no signature depends on it**. `waafipay.json` lines 66-100 show it in the provider `reply` and `request` only.
  - W02's reference `…d61…` does **not** move. That fits the alarm row being written after the manual invoice and before W06's invoice.
  - Amounts (200), status (REFUNDED), receipt (RCP-2025-00112), `Invoice#122` and `FinancialPayment#112` are identical on both sides.
- **No money moved:** both trial balances, `journal-lines.json`, the six Owner statements, Cash & Bank and the health check are identical.

**Harness commit `118784c`.**
- `m4-harness.compare.txt`: 27/29, the new file (`[]`) plus its manifest entry only.
- The output is a raw `find` read, appended after every other output. It writes nothing and changes no mask.
- The fault hook is used only in the `*-fault` runs. **It doesn't weaken the gate.**

**Design.**
- `PostingFailure` (area books, no update or delete path) is written outside the failed transaction: the global client, or the caller's plain client.
- I checked the `db` passed in by the catch-up and re-post callers. It is `prisma` (`accounting.service.ts:61` `const db = () => prisma`), so the row survives the rollback.
- Invoice cancellation (`InvoiceController.ts:952-967`) is transactional and not a swallow point. The exclusion is correct.

**Notes (not blocking).**
1. **The gap the builder admits: only `INVOICE_SYNC` has a golden-master fault run.** This doesn't block the delta.
   - Each other swallow point is one call to the same `raisePostingFailure`.
   - `CATCH_UP` and `SUPPLIER_UTILITY_REPOST` have unit tests.
   - **`WAAFI_RECONCILE_FINALIZE` should get a unit test before the release.** It is the one alarm that means the customer's money was taken and nothing was recorded.
2. **A record that stays stuck writes a new row on every background catch-up start.** The minimum interval is 5 minutes, while the books page is open. That is noise, not money, but the operator query should group by `sourceType, sourceId`.
3. **The harness output reads only `cursor.firstBatch`, which holds 101 documents by default.** That is harmless on the demo seed. At the production rehearsal it would truncate silently past 101 rows.

### M1 (`197a87b` probes, `033fe80` fix)

**Every line accounted for** (`m1.compare.txt`, 6 files; the manifest doesn't differ).
- **`waafipay-m1-probes.json`.** I parsed both sides. `steps` (W09a, W09b, W10a, W10b, W10c) are **identical**. Every change is in `after`:

  | | Transaction | Payment | Invoice |
  |---|---|---|---|
  | W09, before | COMPLETED | FinancialPayment#113, RCP-2025-00113, 100, PARTIAL | INV-25-1993 PARTIALLY_PAID, paid 100, balance 300 |
  | W09, after | PROCESSING, "Webhook amount 1 does not match 100; not recorded" | none | OVERDUE, paid 0, balance 400 |
  | W10, before | CANCELLED | none | INV-25-9411 OVERDUE, paid 0, balance 400 |
  | W10, after | COMPLETED | FinancialPayment#113, RCP-2025-00113, 80, PARTIAL | PARTIALLY_PAID, paid 80, balance 320 |

  The remaining lines are the payment detail block moving from W09 to W10. The reference fragments `e65` (W09) and `e71` (W10) appear on both sides unchanged.
- **`journal-lines.json`.** e380 goes from Dr EVC 100 / Cr 1100 100 / Dr 2110 100 / Cr 2100 92.00 / Cr 4100 8.00 (Dr 200 = Cr 200), on Waberi Heights 201, to Dr 80 / Cr 80 / Dr 80 / Cr 73.60 / Cr 6.40 (Dr 160 = Cr 160), on 202. **Balanced on both sides.** The owner dimension stays Fadumo, which is correct: both Units are hers.
- **`trial-balance-2025-03-31.json`** (10 pairs).
  - EVC Plus debit −20.00. 1100 debit +20.00 (and totalCredit −20.00). 2100 credit −18.40. 2110 credit +20.00 (and totalDebit −20.00). 4100 credit −1.60.
  - Net per column: debits −20 + 20 = 0; credits −18.40 + 20 − 1.60 = 0.
  - **Correction to the write-up.** Under M1 §4 it says "the per-account totals and the grand totals move by the same amounts". **The grand totals don't move.** `totals` is `{debit: 111002.6, credit: 111002.6}` and `balanced: true` in both `m1h` and `m1`. That is what double entry requires, and the compare correctly shows no `totals` line.
- **`owner-fadumo-ledger.json`.** RENT_INCOME 100 → 80 and SERVICE_FEE 8.00 → 6.40 (8 % of 80) for `FinancialPayment#113`; Unit#33/201 → Unit#34/202. Running balances 7980 → 7960 and 7972 → 7953.60. Closing balance 7972 → 7953.60 (−18.40, equal to the 2100 change).
- **`cash-and-bank.json`.** EVC Plus 25144.59 → 25124.59 (list and detail), and its top movement 100 → 80 with `balanceAfter` following.
- **`books-health-check.json`.** Cash −20, Owner Funds Payable −18.40, Tenant Receivable +20, on both the expected and the actual side. The pre-existing 0.01 Tenant Receivable gap is unchanged.
- **Ledger rules.** Owner rent stays a liability (2110 → 2100), and only the fee is income (4100). No deposit, Association book or Fund is touched.

**Harness commit `197a87b`.**
- `m1-harness.compare.txt`: 23/30. The probes run after every output that precedes them, and `payments.json`, `invoices-after.json` and `waafipay.json` are identical. Only outputs read later receive the W09 payment.
- No mask is added or changed.
- **One coverage note.** `cash-and-bank.json` keeps the latest 50 movements, so the probe payment pushes `AccountTransaction#6` (Payment RCP-2025-00002, 700.00, Account#4) out of the compared window. R2 ranks in that file shift by one (`t#182 → t#181` …). That seeded movement is still covered through `journal-lines.json` and the trial balance, so this doesn't weaken the gate in a way that matters.

**Design.**
- **Transactional finalize.** The existence check, the payment, its Cash & Bank, its books and the `WaafiPayTransaction` COMPLETED update are now in one `withCashAndBankTransaction` (`033fe80`, `waafi-invoice-payment.service.ts:807-877`). Two concurrent finalizes both write the same transaction row and the same Account balance, so MongoDB aborts one with a write conflict.
- **The retry.** `isRetryableWriteConflict` (`cash-and-bank-rules.ts:331-337`: P2034 or WriteConflict/TransientTransactionError) re-runs it, and the re-run finds the first payment. P2002 is resolved to the winner, or re-thrown if none is found. **No lost payment and no double count.**
- **The partial unique index on `gatewayReference`** (`$type: "string"`, `createdAt >= T`) is a correct second line of defence. No code path supplies `createdAt` on `FinancialPayment` (checked: all four `financialPayment.create` callers).

**Notes.**
1. **Release condition: late approval is reachable from the legacy callback.**
   - `handleLegacyCallback` (`src/controller/public/WaafiPayWebhookController.ts:89-135`) is authenticated by a query-string token only. It has no signature and no amount.
   - It passes its own `waafiResponse` to `finalizeWaafiPayTransaction` (line 122). After `033fe80`, a 2001/APPROVED legacy callback now **records a payment of `tx.amount` on a CANCELLED or FAILED transaction** (`waafi-invoice-payment.service.ts:678-696`). Before, those were terminal.
   - FAILED transactions accumulate for ever, so a misdirected or forged legacy callback can now turn any old failed attempt into recorded money that was never received.
   - Before the release, restrict late approval to the signed, amount-checked HPP webhook. Or decide the open legacy-callback question (M1 "Decided, or not done") first.
2. **A refused mismatched approval leaves only a log line.**
   - The transaction stays PROCESSING with `rawResponse {webhook, refused: "AMOUNT_MISMATCH"}`. Poll and reconcile never finalize it, because `isPaymentSuccessful` needs `responseCode === "2001"` on the stored response, and the stored response has none. That part is correct.
   - After 5 minutes the stale auto-fail (`:277-284`) sets FAILED and overwrites `responseMsg` with "Payment timed out…".
   - **Money may really have arrived** (1.00 in the probe), and the only durable trace is the `rawResponse` flag. Recommend a durable record (a `PostingFailure`-style row) so staff reconcile it.
3. **Split corrections still use the old exemption.** `payment-split.service.ts:54` and `:141` (`87d2898`) keep `allowRentOver: list.some((p) => !!p.gatewayReference)`, so the split-problem report and split corrections still let any payment put rent over once one gateway payment exists. The claim "one gateway payment no longer exempts every later payment" holds for new payments only.
4. **Excess on rent is unchanged and only logged now.** A gateway overpayment still puts the excess on rent, so the Owner is credited money that is really a tenant credit (`[WAAFI_OVERPAYMENT]`). This is pre-existing, not introduced, and stays on the Phase 1 list.

### M3 (`b2ac1ee`)

**Every line accounted for** (`m3.compare.txt`, 12 files; the manifest and document counts don't differ). In the mechanical replay above, nothing is left over.
- **Invoice numbers.** 34 changes, from `INV-25-2433 → INV-25-000001` to `INV-25-9411 → INV-25-000034`, in creation order, matching the write-up's map. **The 22 seeded numbers are unchanged**, including INV-25-0073, INV-25-8370 and INV-25-2261.
- **Raw-id fragments.** `d61/e61/e65/e71 → d62/e62/e66/e72`. They come from `invoiceId.slice(-8)`, as above. The new `DocumentNumberCounter` document is created before the first invoice is inserted, so every later raw id is one higher. R1 labels are unchanged, and the replay proves it.
- **Signatures.** I recomputed HMAC-SHA256(`whsec-golden-master-simulated`, `timestamp.eventId.JSON(payload)`) for W03, W04, W05, W09b and W10c from the recorded bodies, using the payload order of `scenario.ts:552-556`. **All 10 (5 per side) match their recorded signature.** Amounts (1100, 1100, 1100, 1, 80) are identical. They are pure artefacts of the reference string.

**Design.**
- One atomic `$inc` per number. A number not saved is a gap, never a duplicate.
- The floor only reads the 6-digit format, and old 4-digit numbers can't collide with it. Issued numbers are never renumbered. Utility-only invoices take the number inside a retrying transaction. That is sound.
- **D3 layout check, partial.** No backend or `sukaan-web` (`d177dc6`) code parses, slices or pads invoice numbers by format; only preview fixtures hard-code `INV-26-4829`. I did **not** render a PDF to check that the two extra characters fit. D3 also still awaits the human's confirmation.

### M2 (`3d2e887`)

**Every line accounted for** (`m2.compare.txt`, 13 files).
- The replay "N ≥ 96 → N−1" explains every changed byte.
- **The claim checks out.** In `m3` the issued set is `00001–00094, 00096–00113` (`transcript.json`: P07 `…00094`, P08 `MANUAL-0001`, P09 `…00096`). `00095` appears in no `m3` output. In `m2` the set is gapless, `00001–00112`.
- The floor is 89 (the seed's highest), so P01 stays `…00090`.
- `…00109` (in `m3`) isn't in the transcript, because it belongs to a Fadumo payment shown in `payments.json`. It shifts like the rest.
- No amount, allocation, status or balance changed.

**Design.**
- **Counter and floor-on-first-use.**
  - `receiptNumberFloor` (`account-ledger.service.ts:17-29`) reads every `RCP-<year>-` receipt of the Company, deleted ones included, and takes the highest numeric tail. That is the A3 maximum, so the values equal R2's.
  - Creation is safe under P2002. The P2034 device for a counter that the open transaction can't see re-runs on the retrying runner, and every caller runs on it (`PaymentController.ts:525, 841`, `LeaseController.ts:1108`, `waafi-invoice-payment.service.ts:820`, `deposit-settlement.service.ts:208`).
  - Generated numbers skip any number already held, historical included (`findFirst` with no `createdAt` or `isDeleted` filter).
  - **I accept replacing R2 with the lazy floor**, subject to the human accepting the plan change. Two side effects to know:
    - nothing is verified before the release (R4 becomes "check the counter after first use");
    - a historical typed value that happens to match `RCP-YYYY-\d+` (for example a typo `RCP-2025-99999`) sets the floor for that year.

    Recommend that `indexes-up --dry-run` or the A3 survey prints each Company's floor, so the operator sees it before the release.
- **Release condition: a typed receipt number can duplicate history after T.**
  - A typed receipt number is used as typed (`PaymentController.ts:525`, `:841`: `typedReceiptNumber || generate…`), with **no lookup against existing receipts**.
  - The partial index covers only documents with `createdAt >= T`, so it can't see a pre-cutoff receipt.
  - So a user who types a number a customer already holds from before T (for example `RCP-2025-00090`) **gets a second receipt with that number after the cutoff, and nothing refuses it.**
  - M2's own defect statement (backend-money #17) names user-typed collisions.
  - **Fix before the release:** inside the payment transaction, `findFirst({companyId, receiptNumber: typed})` (any `createdAt`, any `isDeleted`), refusing with the same 409.
- **A misleading 409 in a rare race.** A generated number and a concurrently typed one can collide after T. The index refuses one, and if the generated row loses, it gets the "typed number already used" 409. That is rare and has no money effect: the transaction rolls back.
- **The cutoff `UNIQUENESS_CUTOFF`.**
  - It has no default and must be a zoned ISO instant. A T that is too early is refused (DUPLICATES, exit 1, nothing built), and a different T on re-run is a CONFLICT. That is correct.
  - **A T in the future is accepted.** Receipts and gateway references created between the release and T would then be uncovered. Recommend refusing T > now in `scripts/indexes-up.ts`, and also bounding it by the release window (D1).
- **Multi-invoice deposit settlement, one number per payment row.** This is correct.
  - Each `FinancialPayment` is a receipt, and a shared number would break the `{companyId, receiptNumber}` uniqueness from T.
  - `applyDepositSettlement` returns `void`, so no response shape changes (ADR-018).
  - Not in the golden-master scenario; covered by the unit test only.
- **The builder's gap: the typed-duplicate 409 has no handler test.** This doesn't block the delta.
  - The failure mode if the P2002 target text doesn't match is a 500 after the transaction rolls back. No money is affected.
  - It should be tested together with the history check above, because both belong to the same release condition.

### M9 (`1b87dbc` probe, `87d2898` fix)

**Every line accounted for.**
- **`m9.compare.txt`:** 30/31, one hunk. `error` text changes and `code: "INVOICE_DELETE_NOT_ALLOWED"` is added. Status stays 409. GET, cancel and GET are identical.
- **`m9-fault.compare.txt`:** 28/31.
  - **Probe file.** Parent: DELETE 200 "permanently deleted", then 404, 404, 404, with create id `UnknownId(67d93610000000000000101c)`. Fix: DELETE 409, GET 200 PENDING, cancel 200 CANCELLED, GET 200 CANCELLED, with create id `Invoice#127`. The candidate's probe file has the same sha256 as the normal run's (`4796bc78…`): **the answer no longer depends on whether the invoice was posted.**
  - **`posting-failures.json`.** `UnknownId(…)` becomes `INV-25-000035` (2 lines).
  - **`manifest.json`** (14 lines). The two `unknownIds` lists empty out, `idLabels` 5→6, `auditStamps` 1→2, and Invoice 126→127.
  - Journal lines and trial balances are identical: the unposted invoice is never in the books.
- **The code.**
  - `hardDeleteInvoice` is removed from `invoice.service.ts`.
  - The only remaining `invoice.delete*` is `src/prisma/purge-company-data.ts:70` (the dev `db:purge`), outside the API.
  - Cancellation is untouched.

**Harness commit `1b87dbc`.**
- `m9-harness.compare.txt`: 27/31. e381 (Dr 1100 550.00 / Cr 2110 550.00 `[REVERSED]`) and e382 (its reversal) net to zero. 1100 and 2110 `totalDebit` and `totalCredit` each rise by 550 on both sides, and the balances are unchanged.
- **One line the write-up didn't list.** The manifest also changes `journal-lines.json`'s `idLabels` 371 → 372, a consequence of the new invoice label.
- **The fault hook matches only the probe.** `m9h-fault/05-alarms/posting-failures.json` holds exactly one row (the probe invoice), and every swallowed invoice-posting failure writes one.
- No mask changes, and **the gate isn't weakened**.

**Note.** M9's other half in EXISTING-DEFECTS (cancelled documents keep `paidAmount` with `balance: 0`, and edits in place) is outside ADR-034's Tier 2 scope, which is the hard-delete path only. It remains Phase 1. I did not review the `sukaan-web` diff beyond the D3 grep above.

### Acceptance conditions carried to the baseline release (BASELINE-CUTOVER-plan §7)

1. **M2:** refuse a typed receipt number already held by **any** receipt, pre-T included, inside the payment transaction. Add handler tests for the single and bulk 409.
2. **M1:** keep late approval (FAILED/CANCELLED → payment) away from the unsigned legacy callback, or decide that callback's future first.
3. **`scripts/indexes-up.ts`:** refuse `UNIQUENESS_CUTOFF` later than now.
4. **M1:** leave a durable record of a refused mismatched approval.
5. **M4:** add a unit test for `WAAFI_RECONCILE_FINALIZE`.
6. **Write-up:** correct the M1 trial-balance sentence. The grand totals don't move, and stay at 111,002.60 on both sides.

---

## Release conditions 1-3 (2026-11-06)

**Code:** `sukaan-api`. Three new spike branches, stacked on `spike/tier2-m9-no-hard-delete` (`87d2898`) in the order RC1 → RC2 → RC3, one commit each, pushed. Nothing is merged or force-pushed, and no existing branch was changed. The worktree `C:\dev\sukaan-wt\tier2` is left on `spike/tier2-rc3-cutoff-not-in-future` (`ac957a7`), clean, with `prisma generate` run.

**Runs.** My own `mongod`: `GM_MONGO_PORT=27123`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-tier2-rc`, database `gm_rc`. Every run is `--from-seed golden-master-out/t2-seed`, without the index hook unless stated, like the M9 runs. Compares use `GM_DIFF_LINES=100000`. Outputs, logs and compare files are in `C:\dev\sukaan-wt\tier2\golden-master-out\` (not committed). Each RC was run once before its commit, to write the message, and again at the commit, so each log names its commit.

**Parent baseline.** `rc0`, at `87d2898`, against the earlier `m9` (port 27118): **31/31 identical** (`rc0-vs-m9.compare.txt`). So each delta below is measured on a reproduced parent.

| RC | Branch | Commit | Red (on its parent) | Green | Golden master against its parent |
|---|---|---|---|---|---|
| 1 | `spike/tier2-rc1-typed-receipt-lookup` | `b4faa60` | 4 failed, 5 passed (of 9) | 9/9 | `rc0` → `rc1`: **31/31 identical** |
| 2 | `spike/tier2-rc2-late-approval-signed-only` | `b494c71` | 4 failed, 2 passed (of 6) | 6/6 | `rc1` → `rc2`: **30/31**, only `posting-failures.json` (+1 row) |
| 3 | `spike/tier2-rc3-cutoff-not-in-future` | `ac957a7` | 2 failed, 14 passed (of 16, mongod) | 16/16 | `rc2` → `rc3`: **31/31 identical** |

Full suite and `npm run typecheck` on each commit (no mongod variable set):
- RC1: 70 files, 737 passed, 12 skipped.
- RC2: 71 files, 743 passed, 12 skipped.
- RC3: 71 files, 744 passed, 13 skipped.

Typecheck is clean on all three.

### RC1 (M2): a typed receipt number is checked against every receipt

**Branch** `spike/tier2-rc1-typed-receipt-lookup`, **commit** `b4faa60`.

**What changed.**
- **`resolveReceiptNumber(companyId, typed, db)`** is new, in `src/services/financial/account-ledger.service.ts`, next to `generateReceiptNumber`.
  - Both handlers in `PaymentController.ts` (`createPayment`, `createBulkPayments`) call it **inside the Payment's own `withCashAndBankTransaction`**. These are the two lines the ledger named, formerly `typedReceiptNumber || generate…`.
  - A typed number is looked up with `findFirst({ companyId, receiptNumber })`. That covers **any `createdAt`, before or after T, deleted rows included**. If a receipt is found, it throws `ReceiptNumberTakenError`.
  - With nothing typed, it is the counter, exactly as M2 left it.
- **`isReceiptNumberTaken`** now also accepts `ReceiptNumberTakenError`. So the refusal is the **same** 409 `{ success: false, error: "This receipt number is already used. Leave it empty to get the next number." }` and the same bulk row failure as the index's P2002 path.
- The check is in the service function, not only the route. These two handlers are the only callers that accept a typed number (`FinancialValidation.ts` `paymentCreateSchema`). Every other caller generates.

**Tests** (`src/controller/admin/financial/receipt-number-typed.rc1.test.ts`).
- These are handler-level tests on FakePrisma. A proxy simulates the partial index from T on creates in a transaction, and only it can raise P2002.
- **Red on `87d2898`: 4 failed, 5 passed** (`golden-master-out/rc1-red.txt`). The four failures are the defect:
  - single, held from before T: 201;
  - single, held by a deleted receipt: 201;
  - bulk, held from before T: 201;
  - bulk, two rows typing one new number before the index exists: 201.
- The five that passed on the parent:
  - held after T: 409 through the index;
  - **the index's own P2002, single and bulk: the same 409 or row failure.** This is the handler test the M2 write-up said was missing; it now exists;
  - two controls: a free typed number, and no typed number.
- **Green: 9/9.**

**Golden master: `rc0` against `rc1`, 31/31 identical, exit 0** (`rc1.compare.txt`). This was expected, and it says so in the commit message. The scenario types one receipt number, P08's `MANUAL-0001`, and nothing already holds it. The effect is shown only by the test.

**Left open.**
- **The rare race** the ledger noted is unchanged. A generated number and a concurrently typed one can collide after T. That still gives the "already used" 409 to whichever row loses, with no money effect.
- **Before T, between two concurrent requests,** two transactions typing the same new number can both pass the lookup. A read doesn't conflict in a MongoDB transaction. Before the index exists, nothing stops the second one. After T the index does.
- **The match is exact and case-sensitive** after `trim()`, as the index is.

### RC2 (M1): late approval only on the signed, amount-checked webhook; refused approvals leave a durable record

**Branch** `spike/tier2-rc2-late-approval-signed-only`, **commit** `b494c71`.

**What changed (condition 2).**
- **`finalizeWaafiPayTransaction(referenceId, response, { lateApprovalVerified })`** has a new option. Only `handleWaafiPayHppWebhook` passes `true`, at its finalize call. By then the controller has verified the HMAC signature, and the handler has passed its own amount and currency check (`webhookAmountMatches`).
- **Every other caller** leaves a CANCELLED or FAILED transaction final, as before M1:
  - the legacy `?token=` callback, which is unchanged in the controller;
  - poll;
  - reconcile;
  - the synchronous purchase answer.
- **The rule is in the service,** so no route, job or later caller can reach the late branch without the flag.
- **Unchanged:** the legacy callback still finalizes a PENDING or PROCESSING transaction, as it did before M1.

**What changed (condition 4). I reused `PostingFailure`; there is no new model and no new field.**
- Both refusals now write an append-only `PostingFailure` row through `raisePostingFailure`:
  - operation **`WAAFI_APPROVAL_REFUSED`**;
  - `sourceType` `WAAFI_PAY_TRANSACTION`;
  - `sourceId` = the WaafiPay `referenceId`;
  - `errorName` **`AMOUNT_MISMATCH`** (signed webhook, wrong amount or currency) or **`LATE_APPROVAL_UNVERIFIED`** (approved after CANCELLED/FAILED on any other path);
  - `errorMessage` gives the amounts or the status, and tells staff to check with WaafiPay.
- **Why `PostingFailure`:**
  - It is already the durable "money the provider may have taken that the books don't show" queue: `WAAFI_RECONCILE_FINALIZE` is in it.
  - It is append-only, in area books, and already has an operator query and a golden-master output.
  - The stale auto-fail writes only the `WaafiPayTransaction` row, so it can't overwrite the record. A status field on the transaction could be overwritten.
- **`schema.prisma`** changes only the comment that lists operations. Nothing in the database changes, and the area register needs no new line.
- **A cost of this choice:** `raisePostingFailure` also logs the line with the `[BOOKS_POSTING_FAILED]` tag. The specific tags are logged too: `[WAAFI_AMOUNT_MISMATCH]`, and the new `[WAAFI_LATE_APPROVAL_REFUSED]`.

**Tests** (`src/services/financial/waafi-late-approval.rc2.test.ts`).
- **Red on `b4faa60`: 4 failed, 2 passed** (`golden-master-out/rc2-red.txt`). The four failures:
  - the legacy callback recorded a payment on CANCELLED;
  - the legacy callback recorded a payment on FAILED;
  - a direct finalize (poll or reconcile racing a terminal status) recorded one on FAILED;
  - a mismatched approval wrote no row.
- The two that passed are controls: the signed webhook records a late approval (W10), and the legacy callback still finalizes PROCESSING.
- **Green: 6/6.**
- **Two M1 tests changed.** The tests in `waafi-invoice-payment.m1.test.ts` that called `finalize` directly for a late approval now pass `lateApprovalVerified: true`, and are renamed to the signed-webhook case. M1 is narrowed on purpose, not reverted.
- **One fact differs from the ledger's wording.** The stale auto-fail's code `5309` resolves to **CANCELLED** in this code, not FAILED. The test asserts what the code does, and that the refusal row survives the auto-fail unchanged.

**Golden master: `rc1` against `rc2`, 30/31 identical, exit 1** (`rc2.compare.txt`). One file differs: `05-alarms/posting-failures.json`.
```
- []
+ [ { "errorMessage": "Approval webhook reports 1 USD, the transaction is 100 USD; no payment recorded. Check with WaafiPay what was taken.",
+     "errorName": "AMOUNT_MISMATCH", "operation": "WAAFI_APPROVAL_REFUSED",
+     "source": "INV-00000e66-m8e9j1c0", "sourceType": "WAAFI_PAY_TRANSACTION" } ]
```
Line by line:
- **The row is the fix (condition 4).** It is probe W09: a signed approval for 1.00 against 100. `INV-00000e66-m8e9j1c0` is W09's reference, the same `e66` fragment given for W09 in the M3 section.
- **The probe output is unchanged.** `waafipay-m1-probes.json` is byte-identical, including W10. W10 is a late approval through the signed webhook, still COMPLETED with an 80 payment, which is the path RC2 keeps.
- **No money output changes,** and the manifest is identical.
- **No raw-id fragment moves.** The extra document is written after W09's references exist. W10's reference embeds an existing invoice's id. The M9 probe invoice created later is labelled (`Invoice#127`).

The unexplained count is zero. The pre-commit run `rc2-pre` matches `rc2` 31/31.

**The legacy-callback restriction isn't exercised by the demo scenario.** It has no legacy callback, so the effect there is shown by the test only. I did not make an uncommitted probe run for it.

**Left open.**
- **The legacy callback can still finalize an in-flight transaction** at `tx.amount`, with no signature and no amount. That includes one the signed webhook refused for a mismatched amount, which stays PROCESSING. This was so before M1 and is outside this condition. Whether the legacy callback should finalize at all is still the human's question (M1 "Decided, or not done").
- **A mismatched approval that is re-delivered** under a new event id writes another row. Rows are append-only, so the operator query should group by `sourceId`, as M4's note 2 already says.
- `[WAAFI_OVERPAYMENT]` still has no row (M1's note). That is out of scope here.

### RC3: `indexes-up` refuses a cutoff later than now

**Branch** `spike/tier2-rc3-cutoff-not-in-future`, **commit** `ac957a7`.

**What changed.**
- **`assertCutoffNotInFuture(cutoff, now = new Date())`** is new, in `src/config/uniqueness-cutoff.ts`.
- **`scripts/indexes-up.ts` calls it right after parsing T and before connecting,** also under `--dry-run`. It uses the script's existing refusal shape: `indexes-up: REFUSED: UNIQUENESS_CUTOFF=<T> is later than now (<now>). …`, **exit 2**, and nothing changed. `--down` takes no cutoff and is unaffected.
- **The golden-master hook is deliberately left alone.** It runs under the harness's frozen clock (2025-03-18T09:00) and places T 3.6 s after it, from the seed. Applying the check there would refuse every hook run.

**Tests** (`src/lib/partial-unique-indexes.mongo.test.ts`, run against my mongod at `127.0.0.1:27123`, database `tier2_index_test`, synthetic documents).
- **New process test.** T = now + 1 day, with and without `--dry-run`: exit 2, the message, and no index and no collection created.
- **New unit test** of the function, at the boundary: now + 1 ms is refused; now and earlier are accepted.
- **The three existing script tests used T = `2026-12-04T06:00:00Z`,** which is later than today. They now use a past T, `2026-01-04T06:00:00Z`. The duplicate case's synthetic documents (2026-12-10) are still after it, so it still exits 1.
- **Red on `b494c71`: 2 failed, 14 passed** (`golden-master-out/rc3-red.txt`). The script exited **0** and built the indexes with a T one day ahead. **Green: 16/16.**
- **A manual run** is in `golden-master-out/rc3-refusal.txt`. It prints the REFUSED line with exit 2, and the target database `rc3_probe` was never created (the databases on 27123 were `admin, config, gm_rc, local`).

**Golden master: `rc2` against `rc3`, 31/31 identical, exit 0** (`rc3.compare.txt`). This was expected: the harness never runs `scripts/indexes-up.ts`.
- **Control:** `rc3-hook` (with `GM_BEFORE_EXERCISE=scripts/golden-master/hooks/indexes-up.ts`) against `rc3`: **31/31 identical** (`rc3-index-control.compare.txt`). Both indexes were CREATED at T = 2025-03-18T09:00:03.600Z, so the hook is unaffected.

**Left open.**
- **"Bounded by the release window (D1)",** the ledger's second half of this recommendation, is not done. The script knows no window. T in the past is still accepted however far back, and a T that is too early is caught by the existing DUPLICATES check only if duplicates exist after it.
- **"Now" is the clock of the machine running the script.**

### Not done, or unproven, across RC1-3

- **The architecture test was not re-run** against these branches. No new model was added. RC2 reuses `PostingFailure`, which already needs the register line noted in the Summary, so the expected outcome is unchanged. That is unverified.
- **Ledger conditions 5 and 6 are not touched:** a `WAAFI_RECONCILE_FINALIZE` unit test, and the M1 trial-balance sentence.
- **Probe output.** The probe output for RC2's legacy path and RC1's typed duplicate exists only as tests. The demo scenario has neither case.
- **My mongod was stopped at the end** (`local-mongo.ts down`, port 27123). `status` reports it not running, and nothing listens on the port.

---

## A-3: release checks (brief 6)

**Code:** `sukaan-api`, the new branch **`spike/tier2-release-checks`**, stacked on RC3 (`ac957a7`). It has three commits, one per item, and it is pushed. Nothing is merged or force-pushed, and no existing branch was changed. Each commit is self-contained, so it can be cherry-picked onto the `-r2` stack.

| Item | Commit | Red (on its parent) | Green | Golden master |
|---|---|---|---|---|
| 1. Q4-3 floor bound | `cdd67f0` | none: new script, new tests | 13 unit + 4 mongod | no application code changed; not run separately |
| 2. Q4-5 overpayment row | `5a4507e` | 3 failed, 1 passed (of 4) | 4/4 | `rel-base` → `rel-q45`: **31/31 identical** |
| 3. Q4-6 window start | `ddfe7d7` | 4 failed, 16 passed (of 20, mongod) | 20/20 | `rel-q45` → `rel-q46`: **31/31 identical**; `rel-base` → `rel-q46`: 31/31 |
| 4. M3 on the printed PDF | no commit | — | — | — (rendered, see below) |

**Full suite and `npm run typecheck` on each commit,** with the mongod cases enabled (`TIER2_INDEX_TEST_URL` at 127.0.0.1:27125):
- `cdd67f0`: 73 files, 774 passed;
- `5a4507e`: 74 files, 778 passed;
- `ddfe7d7`: 74 files, 782 passed.

Typecheck is clean on all three. For reference, the parent `ac957a7` without the mongod (RC3's count) was 71 files, 744 passed, 13 skipped.

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27125`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rel`, database `gm_rel`.
- `t2-seed` was copied read-only from `C:\dev\sukaan-wt\tier2\golden-master-out\`. Every run is `--from-seed golden-master-out/t2-seed`. Compares use `GM_DIFF_LINES=100000`.
- Outputs, logs and compare files are in `C:\dev\sukaan-wt\tier2-rel\golden-master-out\` (not committed).
- **The parent was reproduced first.** `rel-base` ran at `ac957a7` on a clean detached checkout. Against the earlier `rc3` output it is **31/31 identical** (`rel-base-vs-rc3.compare.txt`).
- The mongod was stopped at the end: `local-mongo.ts down`, `status` reports it not running, and nothing listens on 27125.

### Item 1: the Q4-3 floor bound (`cdd67f0`)

**What it is.** `scripts/` had no survey (A3/A4 live as queries in `M2-M3-historical-survey.md`), so the script is new: `scripts/counter-floor-survey.ts`, with its logic in `src/lib/counter-floor-survey.ts`. Its shape follows `scripts/indexes-up.ts` + `src/lib/partial-unique-indexes.ts`.
- **Guards:** `DATABASE_URL` must be set explicitly (`.env` is not read), and `--confirm-database` must name its database. Refusals exit 2.
- **Read-only:** it uses `find` only.
- **Output.** For each Company, kind (RECEIPT / INVOICE) and year, it prints:
  - the floor, parsed exactly as `receiptNumberFloor` / `invoiceNumberFloor` parse it;
  - the year's count;
  - the count the bound uses;
  - the limit;
  - any counter document already created.
- **The bound:** `floor > 2 × count + 10` (R5-A3-1). The receipt count is all the Company's payments, because the old generator was count+1 with no year filter. The invoice count is that year's `INV-YY-` invoices.
- **Exit 1** while a flagged floor has no matching entry in the `--explanations` file. An entry holds the Company id, the kind, the year, the exact floor, the reason and `reviewedBy` (R5-A3-2).
- **Plan:** a short "(brief 6)" note was added to `BASELINE-CUTOVER-plan.md` §2 (after the survey table) and §4 (R4).

**Tests.**
- `src/lib/counter-floor-survey.test.ts`, 13 tests:
  - the bound;
  - the typo is flagged;
  - year two under count+1 is not flagged;
  - typed numbers never set a floor;
  - each Company is judged on its own count;
  - M3's 6-digit-only parse;
  - explanations match one floor value only;
  - malformed files are refused;
  - **parity:** on FakePrisma, the floor the survey prints is the one `generateReceiptNumber` and `generateInvoiceNumber` actually start from (`RCP-2025-40001`, `INV-25-000042`).
- `src/lib/counter-floor-survey.mongo.test.ts`, 4 tests, local mongod only, run as a process:
  - **a sane Company passes** (600 receipts `…00001–00600`, exit 0);
  - **the typo blocks** (`RCP-2025-40000` against 600 receipts: FLAGGED, limit 1210, exit 1);
  - **an explained floor passes** (exit 0), and an explanation for floor 39999 doesn't explain 40000 (exit 1, NOTE);
  - **refusals exit 2**;
  - in each case the database is byte-identical before and after (documents and indexes).

**Evidence:** a manual run on synthetic data is in `golden-master-out/rel-floor-survey-run.txt`:
```
OK        …05a1  INVOICE  25    4      2    2   14  -
OK        …05a1  RECEIPT  2025  600  600  600 1210  -
FLAGGED   …07b0  RECEIPT  2025  40000 600 600 1210  -
counter-floor-survey: BLOCKED: 1 flagged floor(s) have no explanation. …   exit 1
(with --explanations)  EXPLAINED …07b0 RECEIPT 2025 40000 …               exit 0
```

**Golden master:** not run for this commit on its own. It adds a script, a library nobody imports and tests, so the API's code paths are unchanged. `rel-q45` and `rel-q46` include it, and both are identical to `rel-base`.

### Item 2: Q4-5, the WaafiPay overpayment row (`5a4507e`)

**What changed.**
- `finalizeWaafiPayTransaction` still logs `[WAAFI_OVERPAYMENT]` and records the payment as before, with the excess on rent.
- When the amount taken is more than the balance + 0.02, it now also writes an append-only `PostingFailure` row through `raisePostingFailure`:
  - operation **`WAAFI_OVERPAYMENT`** (new in `POSTING_FAILURE_OPERATION`);
  - `sourceType` `WAAFI_PAY_TRANSACTION`;
  - `sourceId` = the referenceId;
  - `errorName` `OVERPAYMENT`;
  - the message gives the amount taken, the invoice number, the amount owed and the excess, and tells staff to refund it or settle it.
- There is no new model or field. `schema.prisma` changes only the comment that lists operations.
- **The row is written only by the finalize that created the payment, after its commit** (R5-A3-4). A re-delivered webhook or a racing poll or reconcile adds none.
- The message holds **no raw id**, so harness labels (R1) stay stable.

**Tests** (`src/services/financial/waafi-overpayment.q45.test.ts`, FakePrisma, the RC2 test's set-up). **Red on `ac957a7`: 3 failed, 1 passed** (`golden-master-out/rel-q45-red.txt`). **Green: 4/4.**
- 500 taken against 300 owed: the payment of 500 is recorded, with one row and its exact message. The log line is still written.
- A re-delivery plus two later finalizes give one payment and one row.
- The legacy callback finalizing an in-flight overpaid transaction (450) writes the row too, so the rule is in the service, not the route.
- Control: exact (300), under (120) and +0.01 (300.01, inside the tolerance) write no row. This is the one that passed on the parent.

**Golden master: `rel-base` (`ac957a7`) against `rel-q45` (`5a4507e`): 31/31 identical, exit 0** (`rel-q45.compare.txt`). **No changed line, so nothing needs explaining line by line.**
- That is expected and is not a regression. The demo scenario's WaafiPay steps (W02–W10) are never overpaid: the excess branch isn't reached, and `rel-q45.log` has no `[WAAFI_OVERPAYMENT]` line.
- The effect is shown by the test only, as RC1's was.
- A probe that would show it in the golden master belongs in a reviewed harness commit (R5-A3-4). Its expected delta is one `posting-failures.json` row plus the probe payment's own effects.

### Item 3: Q4-6, the cutoff is not earlier than the release window (`ddfe7d7`)

**Mechanism (R5-A3-3):**
- The **required environment variable `RELEASE_WINDOW_START`** has no default and is validated like `UNIQUENESS_CUTOFF`: an ISO 8601 instant with an explicit zone. It is in `src/config/uniqueness-cutoff.ts` (`parseReleaseWindowStart`, `assertCutoffNotBeforeReleaseWindow`).
- `scripts/indexes-up.ts` checks it right after RC3's check and **before connecting**, also under `--dry-run`. A missing or malformed value, or T < window start, gives `indexes-up: REFUSED: …`, **exit 2**, and nothing changed.
- With RC3, T must lie within [window start, now]. D1's default (T = window start) is accepted.
- `--down` needs neither value.
- There is no maximum age, because a later deploy re-runs the script with the same values. The golden-master hook is left alone, as RC3 left it.

**Tests** (`src/lib/partial-unique-indexes.mongo.test.ts`, mongod).
- The existing script tests now also pass `RELEASE_WINDOW_START = T`.
- New tests:
  - a T earlier than the window start gives exit 2 and the message, creates nothing (no collection at all), with and without `--dry-run`;
  - a missing or zone-less window start gives exit 2 and creates nothing;
  - a T inside the window gives exit 0 and prints the window start; `--down` runs without it;
  - a unit test of the boundary: start − 1 ms is refused; the start and later are accepted.
- **Red on `5a4507e`: 4 failed, 16 passed** (`golden-master-out/rel-q46-red.txt`): the parent exited 0 and built the indexes with a T a year before the window. **Green: 20/20.**

**A manual run** (`golden-master-out/rel-q46-refusal.txt`):
```
UNIQUENESS_CUTOFF=2025-06-01T00:00:00Z RELEASE_WINDOW_START=2026-11-06T19:00:00Z
indexes-up: REFUSED: UNIQUENESS_CUTOFF=2025-06-01T00:00:00.000Z is earlier than the release window start RELEASE_WINDOW_START=2026-11-06T19:00:00.000Z. T must lie within the release window (BASELINE-CUTOVER-plan.md D1): not before it opens, and not after now.   exit 2
(no RELEASE_WINDOW_START) indexes-up: REFUSED: RELEASE_WINDOW_START is not set. …   exit 2
databases on 27125: admin, config, gm_rel, local      (rel_q46_probe was never created)
```

**Golden master.**
- `rel-q45` against `rel-q46` (`ddfe7d7`): **31/31 identical, exit 0** (`rel-q46.compare.txt`).
- `rel-base` against `rel-q46`: **31/31 identical** (`rel-base-vs-q46.compare.txt`).

This was expected, because the harness never runs `scripts/indexes-up.ts`. **Control:** `rel-q46-hook`, with `GM_BEFORE_EXERCISE=scripts/golden-master/hooks/indexes-up.ts`, against `rel-q46` is **31/31 identical** (`rel-q46-index-control.compare.txt`). Both indexes were CREATED at T = 2025-03-18T09:00:03.600Z, so the hook is unaffected.

**Not done:** `RELEASE_WINDOW_START` is not written into plan §7.1 or `deploy.sh`. `deploy.sh` has no index step yet in this repo.

### Item 4: M3's two extra characters on the printed PDF (rendered, not measured)

**Where invoice numbers are printed.**
- **Web (`C:\dev\sukaan-wt\tier2-web`, `d177dc6`).** Tenant invoice numbers from M3's `generateInvoiceNumber` print in:
  - `components/pdf-html/InvoicePdfTemplate.tsx`: the heading `Invoice #…` (20 px bold), and the footer "Invoice reference" (`PdfFooter`, 10 px);
  - `PaymentReceiptPdfTemplate.tsx`: "Applied to …" (12 px).
- **Not affected by M3.** `OwnerInvoicePdfTemplate` and `OwnerReceiptPdfTemplate` print **owner** invoice numbers, which have their own generator (`owner-invoice.service.ts`, `OWNER_INVOICE_NUMBER_PREFIX`).
- **API.** `src/utils/pdfGenerator.ts` (pdfkit) has **no callers**. It is a leftover booking/ticket invoice.

**How it was rendered.** Nothing was installed. The script is `golden-master-out/rel-pdf-render/render-invoice-number.js`, run with the system Node.
- It uses `tier2-web`'s existing `node_modules`: `typescript` to compile the TSX, `react-dom/server`, `@tailwindcss/postcss` over `app/globals.css`, `puppeteer-core`, and `html2canvas-pro`.
- It drives the system Chrome.
- The real templates are rendered with the app's own preview fixtures (`app/dashboard/admin/settings/pdf/_components/preview-fixtures.ts`), with only `invoiceNumber` changed.
- They are laid out at A4 width (794 px, as `generatePdf.ts` sets), then captured with **html2canvas-pro at scale 2, the image `generatePdf.ts` puts into jsPDF**.
- Numbers: `INV-26-4829` (old, 4 digits; every old number has this length) and `INV-26-999999` (the longest new one).
- Each was rendered in the template's font stack, and again with a **Verdana stress font** forced. Verdana is wider than Inter.
- I looked at the PNGs. The new number is on one line in the heading and the footer, and in the receipt's "Applied to" line. Nothing is truncated, and nothing overlaps the "Amount due" column.

| Place | Font | Old: width / lines | New: width / lines | Box width | Overflow |
|---|---|---|---|---|---|
| Invoice heading (20 px) | template | 123 px / 1 | 147 px / 1 | shrink-wrapped; ≥ 290 px clear of the "Amount due" column in both fonts (read off the PNGs) | no |
| Invoice heading | Verdana | 147 / 1 | 175 / 1 | as above | no |
| Invoice footer reference (10 px) | template | 62 / 1 | 74 / 1 | 223.7 | no |
| Invoice footer reference | Verdana | 74 / 1 | 88 / 1 | 223.7 | no |
| Receipt "Applied to" (12 px) | template | 73 / 1 | 87 / 1 | 339.5 | no |
| Receipt "Applied to" | Verdana | 91 / 1 | 109 / 1 | 339.5 | no |

**Two caveats.**
1. **Inter wasn't available locally.** The templates name `"Inter"`, but `next/font` registers Inter under a generated family name, so in the app the literal name likely falls back to the system UI font as well. The Verdana run bounds the font risk.
2. **The dead API generator is tight.** Measured with pdfkit and rendered (`api-pdfkit-INV-26-999999.pdf`, read): `Invoice #: INV-26-999999` is 111.6 pt in a 112 pt box, so it fits on one line. The old number is 100.5 pt.

**Evidence:** `C:\dev\sukaan-wt\tier2-rel\golden-master-out\rel-pdf-render\`. It holds 8 html2canvas PNGs, 8 DOM screenshots, `measurements.json`, the two pdfkit PDFs and the render scripts. **Nothing is committed for item 4.** The render script depends on the web repo's `node_modules` and the local Chrome, so it is not a repeatable test for `sukaan-api` (R5-A3-5).

### Left open (A-3)

- **Item 2's effect isn't in the golden master.** The scenario has no overpayment, and a probe is a separate harness commit (R5-A3-4).
- **`RELEASE_WINDOW_START` isn't yet in plan §7.1** or in a `deploy.sh` index step.
- **The architecture test was not re-run.** No model was added; `PostingFailure` already needs its register line (Summary).
- **Ledger conditions 5 and 6** (the `WAAFI_RECONCILE_FINALIZE` unit test, and the M1 sentence) and **Q4-7's split-correction item** were not in this brief, and are not touched.


---

## C5: split corrections take rent once (brief 6)

**Date:** 2026-11-06, overnight (brief 6). **Code:** `sukaan-api`. New branch **`spike/tier2-c5-split-once`**, stacked on RC3 (`ac957a7`), pushed. Nothing is merged, force-pushed or rewritten. The worktree is `C:\dev\sukaan-wt\tier2-c5`.
**Defect:** ledger review, M1 note 3. Round 4 Q4-7: "condition 5 is not waivable".
**Scope rule:** the two commits are self-contained and touch only what C5 and acceptance condition 5 need, so they can be cherry-picked onto the M1 `-r2` stack.

| Commit | What | Red on its parent | Green | Golden master against `ac957a7` |
|---|---|---|---|---|
| `0c68bab` | C5 fix + `payment-split.c5.test.ts` | **6 failed, 1 passed** (of 7; the passing one is the control) | 7/7 | demo **31/31 identical**; with the uncommitted probe, **26/32**, exactly the reviewed delta below |
| `900d6a8` | test only: `waafi-reconcile-alarm.m4.test.ts` (ledger acceptance condition 5) | n/a (test-only). Mutation check: with the alarm call disabled, **2 failed, 1 passed** | 3/3 | demo **31/31 identical** (`c5-alarm-test.compare.txt`) |

Full suite: at `0c68bab`, 72 files, 751 passed, 13 skipped. At `900d6a8`, 73 files, 754 passed, 13 skipped. `npm run typecheck` is clean at both commits.

### What changed (`0c68bab`)

`src/services/financial/payment-split.service.ts`, two lines:
- `listSplitProblems` (was `:54`): `overpaidCharges(billed, list, { allowRentOver: list.some((p) => !!p.gatewayReference) })` becomes `overpaidCharges(billed, list)`.
- `fixPaymentSplit` (was `:141`): `overpaidCharges(invoiceChargeAmounts(invoice), after, { allowRentOver: after.some((p) => !!p.gatewayReference) })` becomes `overpaidCharges(invoiceChargeAmounts(invoice), after)`.

This applies M1's rule with nothing exempted. Under M1, only a gateway payment **being recorded** may put its excess on rent (`assertNotOverpaid`, `allowRentOver: !!payment.gatewayReference`), because the money is already taken. A correction or a report records no money, so nothing is exempt. Everything else stays as it was:
- the error shape (`JournalRuleError` → 400, the same message);
- the transaction boundary (the route's `withCashAndBankTransaction`);
- the response shapes (ADR-018);
- `overpaidCharges` and `assertNotOverpaid`.

The rule sits in the service, so every caller of the route gets it.

**The decision taken: R5-A2-1** (round 5 file). An Invoice that a WaafiPay overpayment carried over its total (`[WAAFI_OVERPAYMENT]`) is now **listed** in the split report. No re-split is accepted on it, because some charge must stay over whatever the split. The web app has no "Fix split" button on a gateway payment, so if that payment is the Invoice's only one, the row stays until the excess is refunded. The alternative (rent over allowed up to the Invoice's total excess) is described there with what changes. **R5-A2-2:** Invoices that pre-C5 corrections already left with rent taken twice appear in the report after the release. A read-only survey before the release is recommended. None was made tonight.

### Tests (`src/services/financial/payment-split.c5.test.ts`, FakePrisma, the shape of `payment-split.service.test.ts`)

The Invoice is rent 600 + Security Deposit 600. Red on `ac957a7` (`golden-master-out/c5-red.txt`): 6 failed, 1 passed.
1. A manual payment re-split onto rent the gateway payment already paid is **refused**. On the parent it was accepted. The Owner ledger stays 600, as do Owner Funds Payable and Deposits Held.
2. The gateway payment itself re-split onto rent a manual payment already paid is refused. This rules out option (c) in R5-A2-1.
3. The only payment, a gateway payment of 1200, re-split as rent 1200, is refused.
4. The split report lists rent 1200 of 600 on an Invoice with a gateway payment. The parent listed nothing. Putting the manual payment on the deposit is accepted and clears the report.
5. *Control (it passed on the parent too):* swapping two payments' splits one at a time, each step within what was billed, is accepted.
6. A re-split that **passes through** rent 900 of 600 is refused, even though a second re-split would end within what was billed. Corrections are made one Payment at a time, so the intermediate state is real: the Owner is credited and the books are re-posted.
7. R5-A2-1, pinned: a gateway overpayment (1300 on 1200) is listed (rent 700 of 600), and no re-split hides it.

Green: 7/7 (`golden-master-out/c5-green.txt`). The existing `payment-split.service.test.ts` passes unchanged (2/2).

### Golden master

**Runs.** My own `mongod`: `GM_MONGO_PORT=27124`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-c5`, databases `gm_c5` (`gm_c5_a`/`gm_c5_b` for the two pre-commit runs). The seed `t2-seed` was copied unchanged from `C:\dev\sukaan-wt\tier2\golden-master-out\t2-seed`. Every run is `--from-seed`, without the index hook, like the RC runs. Compares use `GM_DIFF_LINES=100000`. Outputs, logs and compare files are in `C:\dev\sukaan-wt\tier2-c5\golden-master-out\` and are not committed.

| Run | Code (as its log prints it) | Hook |
|---|---|---|
| `c5-parent` | `ac957a7` | none |
| `c5-parent-probe` | `ac957a7` | C5 probe |
| `c5-fix` | `0c68bab` | none |
| `c5-fix-probe` | `0c68bab` | C5 probe |
| `c5-fix-pre`, `c5-fix-pre-probe` | `ac957a7 (uncommitted changes in src/)`: the fix before its commit | none / probe |
| `c5-alarm-test` | `900d6a8` | none |

**Delta 1: the demo (`c5.compare.txt`, `c5-parent` against `c5-fix`): 31/31 identical, exit 0.** This was expected:
- the demo's only split correction, P22, re-splits P06 on Hodan Towers 104, which has no gateway payment;
- the split-problem report is not an output.

So the demo never exercises C5. The pre-commit run matches too (`c5-pre-vs-commit.compare.txt`, 31/31).

**The probe (uncommitted).** `scripts/golden-master/faults/c5-split-correction-probe.ts` is used as `GM_BEFORE_EXERCISE`. It is untracked and was never committed. It patches two in-process exports:
- `OwnerFinanceController.getOwnerLedger`: on the first call, which is the first owner-statement read and comes after every other write of the scenario, the probe runs first.
- `runScenario`: the probe's record is appended as one more output, `06-probes/c5-split-correction-probe.json`.

It takes **W03's WaafiPay payment**: `FinancialPayment#111`, RCP-2025-00110, 1100, on Waberi Heights 305's manual Invoice **INV-25-000001** (deposit 550 + rent 550), split deposit 550 / rent 550. Then:
- **C5a** reads the split report.
- **C5b** calls `POST /accounting/payments/:paymentId/split` with rent 1100 and deposit 0.
- **C5c** reads the report again.
- **C5d** writes the split C5b would have stored, raw, as pre-C5 code left it in production. Where C5b already stored it, nothing is written. **C5e** reads the report, and then the raw write is undone.

C5b calls the API directly, because the web app offers no "Fix split" on a gateway payment. In the UI, the same defect is reached by re-splitting a **manual** payment on such an Invoice (test 1).

**The hook's effect on the parent (`c5-probe-on-parent.compare.txt`, `c5-parent` against `c5-parent-probe`): 26/32.** This is the defect, made visible.
- The parent **accepts** C5b. The Owner (Khadija) is credited 1100 of rent on a 550 rent charge, and the report stays `[]` at C5a, C5c and C5e.
- `owner-khadija-ledger.json`, `journal-lines.json`, `trial-balance-2025-03-31.json` and `books-health-check.json` change.
- The probe file appears, and the manifest changes (JournalEntry 382→384, OwnerLedgerTransaction 226→227).

**Delta 2: the fix under the probe (`c5-probe.compare.txt`, `c5-parent-probe` against `c5-fix-probe`): 26/32 identical, exit 1.** Six files differ. Below, `-` is the parent and `+` is the fix.

1. **`06-probes/c5-split-correction-probe.json` (28 removed, 63 added). This is the fix.**
   - **C5b:** `200 { data: { paymentId: FinancialPayment#111, reposted: 1, split: { RENT: 1100, SECURITY_DEPOSIT: 0, … } }, message: "Payment split fixed" }` becomes **`400 { success: false, error: "Rent would still be paid 1100.00 of 550.00 billed on INV-25-000001. Change this or another Payment's split." }`**. The correction that took rent twice is refused.
   - **The `afterCorrection` and `end` snapshots.** The payment's `allocatedRent 1100 / allocatedDeposit 0` becomes `550 / 550`, unchanged from `before`. Its Owner-ledger row `OwnerLedgerTransaction#227, 1100, "Rent payment RCP-2025-00110 (split corrected)", runningBalance 4528.91` becomes `#222, 550, "Rent payment RCP-2025-00110", 3978.91`, the original row, never reversed.
   - **C5d:** "no write: the correction above already stored this split" becomes "split written raw as rent only (the correction above was refused)". This is how the probe works: under the fix it has to write the pre-C5 state itself.
   - **C5e:** `data: []` becomes one problem: INV-25-000001, `over: [{ type: RENT, billed: 550, paid: 1100 }]`, its one payment `gateway: true` with split rent 1100, and the suggestion deposit 550 / rent 550. **The report now shows rent taken twice on an Invoice with a gateway payment.** That is the report half of the fix.
   - **One raw id.** The `suggestion` object is keyed by the payment's raw ObjectId (`67d936100000000000000f83`). R1 labels ids in values and inside strings, but not object keys. It is the same document as `FinancialPayment#111` and the same on both sides. It shows up only because the parent's report is empty. This is a limit of the harness for this probe, not a change.
   - C5a, C5c (`[]` on both sides), the request and `before` are identical.
2. **`owner-khadija-ledger.json` (5 lines removed, 5 added).** The closing `balance` goes from 4528.91 to **3978.91** (−550). The RCP-2025-00110 row: 1100 → **550**, `OwnerLedgerTransaction#227` → `#222`, the note loses "(split corrected)", and `runningBalance` 4528.91 → 3978.91. Khadija is credited the 550 rent once, not 1100.
3. **`journal-lines.json` (16 lines: 12 removed, 4 added).** The parent's re-post marks e369 (RCP-2025-00110) `[REVERSED]`, adds its reversal e383, and adds e384 with 2110 Dr **1100** / 2100 Cr **1100**. The fix keeps e369 as it was: EVC Plus Dr 1100 / 1100 Tenant Receivable Cr 1100 / 2110 Dr 550 / 2100 Cr 550. Both sides balance. The change is that the re-post doesn't happen.
4. **`trial-balance-2025-03-31.json` (10 removed, 10 added; 4 accounts).**
   - **2100 Owner Funds Payable:** credit 35569.92 → **35019.92** (−550); totalCredit 41302.42 → 40202.42; totalDebit 5732.5 → 5182.5.
   - **2110 Uncollected Owner Rent:** credit 10913.20 → **11463.20** (+550); totalCredit 55950 → 55400; totalDebit 45036.8 → 43936.8.
   - **EVC Plus and 1100 Tenant Receivable: the balances don't change.** Only their gross totals drop by 1100 on each side (EVC Plus 28140.59/3016 → 27040.59/1916; 1100 84757.8/69763.1 → 83657.8/68663.1), because the reversal and the re-post are gone.
   - **The grand totals don't move:** `{ debit: 111002.6, credit: 111002.6 }` on both sides.
   - On the parent, 550 of the tenant's Security Deposit moved into the Owner's payable: 2110 was debited 550 beyond what the Invoice billed. The fix leaves it where it was.
5. **`books-health-check.json` (2 removed, 2 added).** Owner Funds Payable `expected` and `actual` go from 35569.92 to 35019.92. The check balanced on both sides, so it never caught the double count. The split report is the only thing that detects it, and only with the fix.
6. **`manifest.json` (2 removed, 2 added).** JournalEntry 384 → 382 (no reversal or re-post) and OwnerLedgerTransaction 227 → 226 (no "(split corrected)" row). No R1 label in any other file shifted, because the probe's documents are the last ones created.

**The strongest check.** With the fix and the probe, files 2 to 5 are **byte-identical to the parent run without the probe** (`c5-parent`), checked with `cmp`. Their sha256 values are `de1a8d9f…`, `bd994caa…`, `68272da9…` and `7646734c…`. Under the fix, the attempted correction, plus the probe's raw write and its undo, leaves the books exactly as if nothing had been tried. Every other file (26) is identical. **Unexplained lines: 0.** The pre-commit probe run matches the commit's run 32/32 (`c5-probe-pre-vs-commit.compare.txt`).

### Acceptance condition 5: the WaafiPay reconcile alarm (`900d6a8`, test only)

`src/services/financial/waafi-reconcile-alarm.m4.test.ts` runs on FakePrisma with the schema, like the RC2 test. A PROCESSING `WaafiPayTransaction` holds a stored provider answer of 2001/APPROVED, so `reconcileInFlightWaafiTransactions` finalizes it. The fault: `recordPaymentInBooks` throws inside finalize's transaction.
1. **Reconcile still resolves.**
   - Nothing is recorded: no payment, no cash, and the transaction stays PROCESSING (rolled back).
   - **One `PostingFailure` row:** `operation WAAFI_RECONCILE_FINALIZE, sourceType WAAFI_PAY_TRANSACTION, sourceId REF1, errorName Error, errorMessage "injected books posting fault"`.
   - The `[BOOKS_POSTING_FAILED] … operation=WAAFI_RECONCILE_FINALIZE source=WAAFI_PAY_TRANSACTION:REF1` line is logged.
2. A second failing reconcile writes a second row (append-only; M4's note 2: group by `sourceId`).
3. Control: with no fault, there is one payment, COMPLETED, no row, no tag.

3/3 pass. It is test-only, so there is no red on its parent. **The mutation check:** with the `raisePostingFailure` call in the reconcile catch disabled, tests 1 and 2 fail and the control passes (`golden-master-out/c5-reconcile-alarm-mutant.txt`). The edit was reverted with `git checkout`. The golden master at `900d6a8`, against `c5-parent`, is **31/31 identical**. The harness never loads a test file.

### Not done, or unproven

- **The architecture test was not re-run.** No model or import crossing was added; the fix only removes an option argument.
- **Only one probe case went through the golden master:** the gateway payment re-split through the API. The manual-payment case (the UI path) and the report over a two-payment pre-C5 state are proven by unit tests only.
- **The probe is uncommitted, by instruction.** Re-creating the delta needs that file, which is in this worktree, untracked.
- **No production survey** of Invoices already in the pre-C5 state (R5-A2-2).
- `docs/known-bugs-phase0.md` was not edited. This run may only append to this file, the progress log and the round 5 file.
- **The ledger's acceptance condition 6** (the M1 trial-balance sentence) is not touched.

---

## Ledger review: C5 and A-3 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't build either piece. I judged them from the code (`git diff`), the compare files, the PNGs and my own re-runs, not from the write-ups.
- **Nothing was committed, pushed or edited.**
- **My own mongod:** `GM_MONGO_PORT=27128`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger2`, database `gm_lr2`. It was stopped at the end.
- **Worktrees:** both are back on their branch tips, `spike/tier2-c5-split-once` (`900d6a8`) and `spike/tier2-release-checks` (`ddfe7d7`). Both are clean apart from the untracked C5 probe, and `prisma generate` was re-run after every checkout.
- **My outputs** are `lr2-*`, in each worktree's ignored `golden-master-out\`.

### Verdicts

| Item | Verdict | One-line reason |
|---|---|---|
| C5 fix (`0c68bab`) | **ACCEPTED WITH NOTES** | The rent double count is real, and the fix stops it in both places. I reproduced the delta exactly: under the fix, the money outputs equal the run with no probe, byte for byte. R5-A2-1's suggested remedy runs into known-bugs row 11 |
| Reconcile-alarm test (`900d6a8`) | **ACCEPTED** | It drives the real `reconcileInFlightWaafiTransactions`. Its assertion can only pass through the one `WAAFI_RECONCILE_FINALIZE` call site. Acceptance condition 5 is closed |
| A-3 item 1, floor survey (`cdd67f0`) | **ACCEPTED WITH NOTES** | The floor parity holds, the bound is sound in the direction that matters, and the count claim is right at `676528b`. The "reviewed" part of an explanation is only a text field |
| A-3 item 2, overpayment row (`5a4507e`) | **REJECTED as submitted (missing evidence; the code is sound)** | The demo never overpays, and the delta is shown by a unit test only. The rule requires a probe run, uncommitted or committed separately. R5-A3-4's reason for not making one contradicts that rule |
| A-3 item 3, `RELEASE_WINDOW_START` (`ddfe7d7`) | **ACCEPTED WITH NOTES** | The refusals are correct in every case they cover. One D1 edge (T after the window start) is accepted, and R5-A3-3's claim that it can't be enforced is wrong |
| A-3 item 4, M3 on the PDF | **ACCEPTED** | I read the PNGs: `INV-26-999999` is on one line everywhere, with room to spare, Verdana included. One template family the write-up didn't mention is dead code |

### C5 (`0c68bab`)

**The code.** `git diff ac957a7 0c68bab` touches two lines in `payment-split.service.ts`: the `allowRentOver` option is removed from `listSplitProblems` and from `fixPaymentSplit`. The remaining callers are as follows:
- `allowRentOver` is now passed in one place only: `recordPaymentInBooks` → `assertNotOverpaid(…, { allowRentOver: !!payment.gatewayReference })` (`rent-postings.service.ts:198`). That is the gateway payment **being recorded**, which is M1's rule.
- `listSplitProblems` and `fixPaymentSplit` have one caller each, in `AccountingController.ts:130` and `:136`.

So no path left in the code lets a correction put rent over, and the report no longer hides rent over.

**Does it stop rent being counted twice?** Yes, and the probe proves it, not just the test.
- On the parent, the probe re-splits W03's 1100 gateway payment on INV-25-000001 (deposit 550 + rent 550) as rent 1100. That is accepted.
- The Invoice's own entry e309 posted Cr 2110 550 and Cr **2000 Security Deposits Held 550**. The re-post e384 then debits 2110 by **1100** and credits 2100 by 1100.
- So the same 550 of cash is now both the tenant's deposit (2000 unchanged) and Khadija's payable (+550, owner ledger 3978.91 → 4528.91). 2110 is left with a 550 **debit** on this Invoice, and that is netted away inside the account's credit balance (10913.20 vs 11463.20).
- The trial balance still balances, and `books-health-check` still says `ok`, because owner ledger and 2100 moved together. **That is the double count, and nothing but the split report can see it.**
- Under the fix, C5b is a 400 with the stated message. The payment keeps 550/550, `OwnerLedgerTransaction#222` is never reversed, and C5e lists the Invoice.

**My re-runs (own mongod, from `t2-seed`).**

| Run | Code | Compared with | Result |
|---|---|---|---|
| `lr2-fix-probe` | `900d6a8` + probe (`0c68bab` plus a test file the harness never loads) | `c5-fix-probe` | **32/32 identical** |
| `lr2-parent-probe` | `ac957a7` + probe (detached checkout, then back to the tip) | `c5-parent-probe` | **32/32 identical** |
| `lr2-parent-probe` → `lr2-fix-probe` | | `c5-probe.compare.txt` | **26/32, the same six files, and the hunks are line-for-line identical to the builder's compare** (`diff` of the two compare bodies is empty) |

- **The strongest check holds.** `sha256` of `owner-khadija-ledger.json`, `journal-lines.json`, `trial-balance-2025-03-31.json` and `books-health-check.json` is identical in `c5-parent` (no probe), `c5-fix` and `c5-fix-probe`: `de1a8d9f…`, `bd994caa…`, `68272da9…`, `7646734c…`.
- The only file set difference is the added probe output.
- **I checked every line of `c5-probe.compare.txt`.** Each is one of these:
  - the refused C5b;
  - the `afterCorrection`/`end` snapshots (550/550, `#222`);
  - the C5d text;
  - the C5e listing;
  - Khadija's 550;
  - the e369 `[REVERSED]` / e383 / e384 lines;
  - EVC Plus and 1100 gross totals ±1100 with unchanged balances, 2100 −550, 2110 +550;
  - the health check 35569.92 → 35019.92;
  - JournalEntry 384 → 382 and OwnerLedgerTransaction 227 → 226.
- Grand totals 111,002.60 don't move. **Unexplained lines: 0.**
- The raw-id key in `suggestion` is a harness limit, as stated.
- **The demo compare** (`c5.compare.txt`, 31/31) is correct: P22 is on Hodan Towers 104, which has no gateway payment, and the split report isn't an output.

**Does it block a legitimate correction?** Not one that was right before, with one narrow exception that R5-A2-1 already names.
- `fixPaymentSplit` checks the **whole Invoice after the change**, not "no worse than before". So on an Invoice that a gateway overpayment carried over its total, **every** re-split is refused. That includes correcting a manual payment made earlier between water and electricity, which has nothing to do with rent.
- Two other limits are old rules, not C5's. Invoices without a gateway payment have always worked this way: a full swap of two fully allocated payments can't be done one at a time. C5 only brings gateway Invoices under the same rule, and refusing the intermediate state is right, because it is posted (test 6).

**R5-A2-1: (a) accepted. Usability cost: not a release blocker. The remedy text must change.**
- **(b) must not be taken.** It would hide a pre-M1 duplicate WaafiPay payment inside the "total excess" allowance, and that is the exact class Tier 2 exists to show. That reason alone decides it.
- **The listed row is true.** The excess really is credited to the Owner as rent (M1 note 4). A report that keeps showing it until it's settled is the report doing its job. It is not a usability regression in the money sense.
- **The remedy the decision gives is a misposting.** It says "Clearing it means refunding the excess". The only refund path is the partial WaafiPay refund (`refundPaymentInBooks`, `rent-postings.service.ts:367-414`), which **is known-bugs row 11 / ADR-040 H7**:
  - it marks the whole payment REFUNDED;
  - it reverses the Owner's whole rent credit;
  - it books the part kept as **4900 Other Income**.
  - Following the decision's advice would turn an Owner's rent into Company revenue, against the rule that owner rent is a liability and never income.
- **A better rule, for Phase 1 and not needed for this release:** refuse a correction only if it makes any charge's overage larger, or creates a new one. On the C5 tests:
  - it still refuses tests 1, 2, 3, 4 and 6;
  - in test 7, it still refuses the deposit-700 re-split and accepts only the no-op;
  - it lets a correction that doesn't touch the excess go through.
  - It can't take rent twice, because nothing over can grow.

**R5-A2-2: the default (b) isn't enough. I recommend (a) as a release condition (a read-only count).**
- Each hit is a payment that credited an Owner rent the tenant didn't owe, and some may have been paid out.
- The human should know how many there are before the report shows them to staff.
- The survey must report two groups apart:
  - **total paid > total billed** (a gateway overpayment, true and expected);
  - **rent over while the total is within billed** (the pre-C5 double count).
- The report's own rule mixes the two.

### Reconcile-alarm test (`900d6a8`)

- **It tests the real path.**
  - It calls `reconcileInFlightWaafiTransactions(INV)` on a PROCESSING transaction whose stored answer is `2001`/APPROVED. That takes the `isPaymentSuccessful` branch (`waafi-invoice-payment.service.ts:281-299` at `900d6a8`).
  - The fault is injected by mocking `recordPaymentInBooks` in its own module, which is the import `finalizeWaafiPayTransaction` uses. The row's `errorMessage` "injected books posting fault" proves the error came through that path and out of finalize.
- **It fails when the call is removed.**
  - `WAAFI_RECONCILE_FINALIZE` is used at exactly one call site (`:290-296`). Nothing else writes that operation.
  - Test 1 asserts `toEqual([one row with that operation])`, and test 2 asserts two such rows. Remove the call, and both get `[]`.
  - The builder's mutant output (`c5-reconcile-alarm-mutant.txt`) shows exactly that: 2 failed, with the control passing. **I didn't repeat the mutation, because I may not edit code.** The reasoning above makes the result structural.
- **The test also proves the rollback:** no payment, Account balance 0, still PROCESSING.
- I ran it: 3/3. I also ran `payment-split.c5.test.ts` (7/7) and `payment-split.service.test.ts` (2/2).

### A-3 item 1: the floor survey (`cdd67f0`)

**Parity.** The survey's printed floor is what the generators would start from.
- **Receipt:** `^RCP-(\d{4})-(\d+)$` against `receiptNumberFloor`'s `startsWith("RCP-YYYY-")` plus `/^\d+$/` tail. Every row of the Company counts, deleted included, and the client has no soft-delete filter.
- **Invoice:** `^INV-(\d{2})-(\d{6})$` against `NEW_INVOICE_NUMBER` over `startsWith("INV-YY-")`.
- Both read the same rows and take the same maximum. The two FakePrisma parity tests assert this through the real `generateReceiptNumber` and `generateInvoiceNumber`. I ran the unit file: 13/13.

**Is the count claim right?** Yes.
- At `676528b` the generator was `prisma.financialPayment.count({ where: { companyId } })` + 1: no year filter, no `isDeleted` filter, no soft-delete extension.
- Its callers were `PaymentController.ts:500` and `:804`, `deposit-settlement.service.ts:207`, and the demo seed.
- So an honest `RCP-YYYY-N` has N ≤ (the Company's rows at that time) + 1 ≤ (all its rows now) + 1, unless payment rows were hard-deleted. The factor 2 absorbs that.
- A per-year count would flag every honest Company in its second year.

**Is `2 × count + 10` a sound bound?** It is sound in the direction that matters. A floor that is too high **only ever leaves a gap**: the floor is at least the true maximum, and `takeNextNumber` skips any number already held. So a duplicate is impossible whatever the floor is. Gaps are not where the risk lies. The risk is format exhaustion or a runaway number:
- **Invoices:** a floor near 999999 would make the 7-digit numbers that R5-A3-5 shows wrap in the dead pdfkit generator.
- **Receipts:** a large leap.

The bound catches any typo of that scale (×10) once a Company has more than a couple of rows.

**Can a real typo slip under it?** Yes, in three ways. **None can cause a duplicate**, only a gap:
1. A typo within the factor, such as a changed leading digit (`00612` → `01112` against 600 receipts, limit 1210).
2. **A mistyped future year:** `RCP-2027-00900` typed in 2026 by a Company with 600 rows in total is not flagged. The next year's numbering then starts at 901.
3. **Invoices.** Before M3, nothing ever generated a 6-digit `INV-YY-NNNNNN`. So **the honest pre-release invoice floor is always 0**, and any non-zero floor is typed or imported. The bound lets anything up to 2 × count + 10 through. **Recommendation, not a condition:** before the release, flag any invoice floor > 0.

**Does the explanation mechanism stop "explaining away" without review?** Mechanically, it stops stale explanations, because each entry binds the exact floor. It doesn't stop self-review:
- `reviewedBy` is any non-empty string, and the operator who runs the survey can write it.
- The file is kept off the repo, so nothing records what was explained.
- In practice an explanation is also the only way through. History can't be edited, and there is no floor override. So "explained" means "the gap is accepted". That is fine, provided a second person actually accepts it.

That is a release condition (below).

### A-3 item 2: the overpayment row (`5a4507e`)

**The code is sound.**
- The row is written only when `outcome.created`, after `withCashAndBankTransaction` commits.
- The early `existingPayment` return, the in-transaction `existing` branch and the P2002 winner path all return before it. So a re-delivery or a racing finalize adds no row.
- Writing it outside the transaction is right. A failed write inside a MongoDB transaction aborts the transaction even when it is caught, so a logging failure could lose the payment.
- I ran the test: 4/4.

**Can a crash between commit and row lose it?** Yes.
- The `[WAAFI_OVERPAYMENT]` log line is written **before** the transaction. So it shows an attempt, not a recorded payment, and it isn't a substitute for the row.
- **This is acceptable for this alarm, but only because C5 ships with it.** The condition can be derived again from data that is durable. With C5, the split report lists every Invoice whose rent is over, and a gateway overpayment always is (R5-A2-1, test 7). The split report is the backstop, in the spirit of ADR-045 control 3.
- If item 2 were ever released without C5, a crash would lose the alarm silently.

**A note (not blocking): `outstanding` is stale.**
- It is `tx.invoice.balance`, read before the transaction, and it isn't re-read when `withCashAndBankTransaction` retries.
- A retry happens precisely when another write to the same Invoice conflicts, for example a concurrent manual payment. That is the case where the stale balance can miss an overpayment or understate its excess.
- The allocation has the same staleness, which was already so before M1.
- **Recommendation:** decide from the committed state, `outcome.invoiceAfter` (paid > total + tolerance). C5's report catches the miss in the meantime.

**Why it is rejected.**
- **The rule in force:** "where the demo never exercises the defect, the delta must be shown by a probe run, uncommitted or committed separately".
- **The gap:** the demo has no overpayment, and the only evidence is a unit test.
- **R5-A3-4's reason doesn't hold:** it says a probe must be a reviewed harness commit (ADR-040 H2), but the rule explicitly allows an uncommitted one. C5's probe is the precedent.
- **To accept it:** make an uncommitted `GM_BEFORE_EXERCISE` probe (a signed HPP approval for more than the balance, after the scenario's other writes, as C5's probe does). Run it on `ac957a7` and on `5a4507e`.
- **The expected delta** between those two probe runs is **exactly one added row** in `05-alarms/posting-failures.json`:
  - `WAAFI_OVERPAYMENT`, `OVERPAYMENT`, the reference, and the message with the amount, the invoice number, the amount owed and the excess.
  - Nothing else: the payment's own effects are on both sides.
  - (R5-A3-4's "plus the probe's own payment effects" is the delta against a run without the probe, not against the parent with it.)
- I didn't make that probe, because this review may not add code.

### A-3 item 3: `RELEASE_WINDOW_START` (`ddfe7d7`)

**Every case, with W = the window start:**

| Case | Result | Right? |
|---|---|---|
| T or W missing or malformed | exit 2, before connecting | yes |
| T > now | exit 2 (RC3, checked first) | yes |
| T < W | exit 2 | yes (Q4-6) |
| W > now | any T ≥ W is > now, so exit 2 | yes, no gap |
| W ≤ T ≤ now | accepted | **partly**: see below |
| `--down` | needs neither | yes |

- **T in (W, now] is accepted, and D1 forbids it.** D1 says T is "no later than the start of the release window", and Q4-6 says "not earlier". Together they mean T = W.
- R5-A3-3 says the script "can't enforce 'no later than the start' separately, because the start is what it is given". **That is wrong.** Given W, refusing T > W is the same one-line comparison.
- The practical harm is small. The script runs before the restart, so RC3's T ≤ now still puts every new-code document after T. It matters only if the script is run after the new code has started.
- **Recommendation:** refuse T ≠ W.
- **The check is only as good as W.** Both values come from the same operator in the same environment, so a wrong W makes the check vacuous. Hence the release condition below. The write-up's own "Not done" agrees.
- **Minor, also present in `parseUniquenessCutoff`:** a calendar-invalid date that matches the pattern rolls over silently (`2026-02-30T00:00:00Z` → 2 March). The script prints the parsed instant, so the operator can see it. A round-trip check would refuse it.

### A-3 item 4: M3 on the PDF

I read `invoice-new-verdana-stress-html2canvas.png` and `receipt-new-verdana-stress-html2canvas.png`, the worst case.
- **The invoice:**
  - The heading `Invoice #INV-26-999999` is on one line and ends about 590 px (at scale 2) clear of "$1,850.00".
  - The footer "INVOICE REFERENCE" `INV-26-999999` is on one line, well inside its column.
- **The receipt:** "Applied to INV-26-999999" is on one line, well inside its column.
- `measurements.json` agrees: the line count is 1 everywhere and `boxOverflowX` is false.
- The heading's `h2` grows from 215 to 226 px because it is shrink-wrapped, so number-right = box-right is expected, not an overflow.
- **"Fits" is supported.** The one thing still open is D3's confirmation by the human, as the write-up says.
- **One addition.** `sukaan-web` also has a react-pdf family that prints invoice numbers (`components/pdf/financial/InvoicePdf.tsx`, `PaymentReceiptPdf.tsx`, `components/pdf/invoice/document.tsx`). The write-up didn't mention it. **No file outside `components/pdf/` imports it** (grep), so, like the API's pdfkit generator, it is dead and wasn't rendered. If it is ever revived, it needs the same check.

### A-3 golden master

My re-run `lr2-rel-tip`, at the branch tip `ddfe7d7` (all three commits), from `t2-seed`, against the builder's `rel-base` (`ac957a7`), is **31/31 identical**. Its log has no `[WAAFI_OVERPAYMENT]` line.
- That confirms the demo never reaches the overpayment branch. It is also why item 2 needs a probe.
- Items 1 and 3 are scripts that the harness never runs. Their probe evidence is the manual runs on a real mongod (`rel-floor-survey-run.txt`, `rel-q46-refusal.txt`) and the index-hook control (31/31). I checked those files, and they show what the write-up quotes.

### Release conditions from this review (BASELINE-CUTOVER-plan §7)

1. **A-3 item 2:** an uncommitted probe run showing exactly one added `WAAFI_OVERPAYMENT` row between parent and fix, and nothing else, reviewed by the ledger. Until then item 2 isn't accepted.
2. **Items 1 and 2 ship with C5,** or a sweep of gateway Invoices with paid > total replaces C5 as the backstop for a lost overpayment row.
3. **R5-A2-1's remedy text:** remove "clearing it means refunding the excess" or qualify it. The partial refund is known-bugs row 11 and moves Owner rent into Other Income. Until Phase 1, an over-total gateway Invoice stays listed, and no partial refund is made to clear it.
4. **R5-A2-2:** run the read-only count before the release, per Company. Report "total paid > total billed" and "rent over within total" separately.
5. **Floor survey explanations:** each one is accepted by the human, not by the operator who ran the survey. The file's sha256 and the explained rows (kind, year, floor; no ids) are recorded in the release record.
6. **`RELEASE_WINDOW_START`:** written into plan §7.1 before the window opens. The `indexes-up` run uses that recorded value.

**Recommendations (not conditions):**
- refuse T ≠ W;
- flag any invoice floor > 0 before the release;
- decide the overpayment from `invoiceAfter`;
- the Phase 1 "no overage may grow" correction rule.

**Still open from the earlier review:** acceptance condition 6 (the M1 trial-balance sentence) wasn't in either brief. It remains open.


---

## A-1: M1 re-cut with a terminal refusal (brief 6)

**Why.** Round 4 Q4-4 rejected part of the default. After RC2, the unsigned legacy `?token=` callback could still finalize a PENDING or PROCESSING transaction. That included one the signed webhook had just refused for a mismatched amount, because the refusal left it PROCESSING. Under ADR-048 condition 4, M1 is **redone, not patched**: re-cut from M4's tip as new `-r2` branches, with RC2 folded in. **No old branch was moved:** all eight old Tier 2 branch tips, local and remote, are as they were.

**Runs.** My own `mongod`: `GM_MONGO_PORT=27118`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-tier2`, database `gm_a1`. Every run is `--from-seed golden-master-out/t2-seed`, with no index hook, like the RC runs. Compares use `GM_DIFF_LINES=100000`. Outputs, logs and compare files are `C:\dev\sukaan-wt\tier2\golden-master-out\a1-*` (not committed). The mongod was stopped at the end: `status` reports it not running, and nothing listens on 27118. The worktree `C:\dev\sukaan-wt\tier2` is left on `spike/tier2-rc3-cutoff-not-in-future-r2` (`60e6e24`), clean, with `prisma generate` run.

### Branches and commits (`sukaan-api`, all pushed with `-u`, nothing merged, nothing force-pushed)

| Branch | Commit | From | Full vitest (typecheck clean on every row) | Golden master against the old run of the same step |
|---|---|---|---|---|
| `spike/tier2-m1-waafipay-r2` | `4020846` | `197a87b` (probes) | harness only; its tree is identical to `197a87b` (`67e09ec9…`) | = `m1h`, by tree identity |
| | **`d950ff1`** | **new: M1 + RC2 + `AMOUNT_REFUSED`** | 70 files, 740 passed, 9 skipped; mongod index test 11/11 | old M1 `m1-nohook`: **28/30**, A-1 delta only |
| `spike/tier2-m3-invoice-numbers-r2` | `48930d5` | `b2ac1ee` | 70 files, 742 passed, 9 skipped | `m3-nohook`: **28/30**, A-1 delta only |
| `spike/tier2-m2-receipt-numbers-r2` | `9718c7e` | `3d2e887` | 70 files, 743 passed, 12 skipped | `m2-nohook`: **28/30**, A-1 delta only |
| `spike/tier2-m9-no-hard-delete-r2` | `6055d8e` | `1b87dbc` | 70 files, 743 passed, 12 skipped | `m9h`: **29/31**, A-1 delta only |
| | `faa6241` | `87d2898` | 71 files, 746 passed, 12 skipped | `rc0`: **29/31**, A-1 delta only |
| `spike/tier2-rc1-typed-receipt-lookup-r2` | `aea985d` | `b4faa60` | 72 files, 755 passed, 12 skipped | `rc1`: **29/31**, A-1 delta only |
| `spike/tier2-rc3-cutoff-not-in-future-r2` | **`60e6e24` (tip)** | `ac957a7` | 72 files, 756 passed, 13 skipped; mongod index test 16/16 | fresh `ac957a7`: **30/31, one line** |

- **"A-1 delta only"** means exactly the 12 changed lines of `a1-m3r2-vs-m3-nohook.compare.txt`: W09's `"status"` goes from PROCESSING to `AMOUNT_REFUSED`, and `posting-failures.json` goes from `[]` to RC2's one W09 row. The old M1 to RC1 runs predate RC2, so they have no row. Old RC3 already has it, which is why the tip shows one line.
- RC2 (`b494c71`) is folded into `d950ff1` and isn't re-picked.
- **No cherry-pick conflicted.** M2's change to `finalizeWaafiPayTransaction` (the receipt number taken inside the transaction) auto-merged after the new status re-check, so a refused finalize uses no receipt number.
- Each re-picked commit keeps its original message, with an r2 paragraph appended that states its golden-master result. The amends were made before each branch was first pushed.
- **One message is incomplete.** `48930d5`'s message says its delta against its parent is M3's reviewed delta. That was checked after the push, and it also includes the one refusal-row `source` fragment described in item 4 below.

### What `d950ff1` is

1. **Everything in `033fe80`, unchanged.** It applied cleanly to `4020846`.
2. **RC2 (`b494c71`), unchanged:**
   - `finalizeWaafiPayTransaction(…, { lateApprovalVerified })`, passed only by the signed HPP webhook after its amount check;
   - `WAAFI_APPROVAL_REFUSED` `PostingFailure` rows (`AMOUNT_MISMATCH`, `LATE_APPROVAL_UNVERIFIED`);
   - the schema comment.
3. **New: the refusal is terminal.**
   - **`AMOUNT_REFUSED`** is added to `enum WaafiPayTransactionStatus` (`prisma/schema.prisma`), as the existing values are, with a `///` comment.
   - **`handleWaafiPayHppWebhook`, amount mismatch.** It used to be one `update` of `rawResponse` and `responseMsg`. It is now one **`updateMany` conditioned on `status ∈ {PENDING, PROCESSING}`** that also sets `status: AMOUNT_REFUSED`. If nothing matched (the transaction is already CANCELLED, FAILED or COMPLETED), the old `update` runs and the status is kept (R5-A1-5). RC2's row is written either way, unchanged. Because the condition is in the write, a transaction that completed in the meantime is never relabelled. `completedAt` is not set (R5-A1-2).
   - **`finalizeWaafiPayTransaction`.** RC2's terminal guard (`FAILED || CANCELLED`) now also covers `AMOUNT_REFUSED`:
     - with no approval in hand, it returns the status unchanged;
     - with an approval from any path, it records nothing and appends a refusal row: `LATE_APPROVAL_UNVERIFIED`, or `AMOUNT_MISMATCH` if the signed webhook sent it (R5-A1-1: not even the signed webhook re-opens it).
   - **Inside the payment transaction, finalize re-reads the status** before it writes anything. A refusal that lands after the first read aborts the transaction on the write conflict, and the re-run sees `AMOUNT_REFUSED`: no payment, no receipt number, and a refusal row (R5-A1-6).

### Every place that switches on the transaction status

| Place | What it does with `AMOUNT_REFUSED` | Changed? |
|---|---|---|
| `schema.prisma` `enum WaafiPayTransactionStatus` | the new value | yes |
| `handleWaafiPayHppWebhook`, amount mismatch | sets it, from PENDING/PROCESSING only | yes |
| `finalizeWaafiPayTransaction`, terminal guard | refuses; appends a refusal row on an approval | yes |
| `finalizeWaafiPayTransaction`, inside the transaction | re-reads it and refuses | yes |
| `handleLegacyCallback` (`WaafiPayWebhookController.ts`) | unchanged; it overwrites `rawResponse`/`responseCode`/`responseMsg` as it does for every status, then calls finalize, which refuses | no |
| `reconcileInFlightWaafiTransactions` (reconcile and the **stale auto-fail**) | `findMany` is `status in [PENDING, PROCESSING]`, so it is never selected, finalized or auto-failed | no |
| `getWaafiPayTransactionStatus` (poll; admin and tenant `waafi-status`) | acts only on PROCESSING/PENDING; otherwise returns the stored row, `status: "AMOUNT_REFUSED"` | no |
| `initiateInvoiceWaafiPayment`, in-flight block | `status in [PENDING, PROCESSING]`: a refused attempt doesn't block a new one, like FAILED/CANCELLED | no |
| `initiateInvoiceWaafiPayment` synchronous answer, `mapWaafiStatus`, `markWaafiTransactionTerminal` | provider codes never map to it; a new transaction is never `AMOUNT_REFUSED` | no |
| `adminPayInvoiceWaafi` / `payTenantInvoiceWaafi` `success` and `message` | judge the initiate result only, which can't be `AMOUNT_REFUSED` | no |
| `cancelWaafiPayTransaction` (admin and tenant cancel) | not PENDING/PROCESSING, so it returns `AMOUNT_REFUSED` unchanged | no |
| `refundWaafiPayPayment`, `resolveWaafiRefundTarget`, `PaymentController` `canRefund` | require COMPLETED (and a payment): not refundable, `canRefund: false` | no |
| `PlatformWaafiPayController` (shares the enum) | never sets it; `nextStatus` starts at the current status, and COMPLETED/FAILED/CANCELLED are explicit, so there is no default branch | no (R5-A1-4) |
| **`sukaan-web`** pay dialog (`WaafiPayPayDialog.tsx`, `lib/waafipay-errors.ts`) | **no label map exists.** The status is turned into an outcome, and `AMOUNT_REFUSED` matches none of the stop conditions, so the dialog polls every 3 s until it is closed. It never shows success. Under old RC2, the poll's stale auto-fail ended the polling after 5 minutes | **not changed: reported** (R5-A1-3) |

No list or filter endpoint exposes WaafiPay transactions by status, and the API has no status-to-label map for them.

### Red and green

`src/services/financial/waafi-amount-refused.m1r2.test.ts`, 12 tests (FakePrisma; the legacy callback goes through the real controller, `waafiPayCallbackWebhook`):
- **Red on the parent `4020846` (M4 + probes): 10 failed, 2 passed** (`golden-master-out/a1-red-parent.txt`). There, the signed webhook already records the 1.00 approval.
- **Red on old M1 + RC2** (`033fe80` + `b494c71`, staged, without the new code): **10 failed, 2 passed** (`golden-master-out/a1-red-old-m1-rc2.txt`). **"THE BYPASS"** fails with `expected [ { … } ] to have a length of +0 but got 1`. **The legacy callback recorded a payment on the transaction the signed webhook had refused.** That is the hole Q4-4 names, reproduced.
- The 2 that passed both times are controls: the legacy callback still finalizes an ordinary PROCESSING transaction, and the signed webhook with the right amount still records.
- **Green on `d950ff1`: 12/12** (`golden-master-out/a1-green.txt`).

Two tests that came in from old M1/RC2 were changed, because they pinned the rejected behaviour:
- `waafi-invoice-payment.m1.test.ts`: a mismatch now expects `AMOUNT_REFUSED`, not PROCESSING;
- `waafi-late-approval.rc2.test.ts` condition 4: the stale auto-fail now leaves the transaction `AMOUNT_REFUSED`, with its "does not match" message. It used to end CANCELLED.

### Golden-master deltas, line by line

**1. The stack tip against a fresh run of the old tip** (`a1-tip-vs-old-tip.compare.txt`: `a1-oldtip` at `ac957a7` against `a1-rc3r2` at `60e6e24`): **30/31 identical, exit 1.** The fresh `a1-oldtip` first reproduced the earlier `rc3` run 31/31 (`a1-oldtip-vs-rc3.compare.txt`). The whole delta is one line:
```
=== 02-payment-allocation/waafipay-m1-probes.json ===
@@ line 115 @@   (W09 after: GET …/waafi-status for INV-00000e66-m8e9j1c0)
-             "status": "PROCESSING",
+             "status": "AMOUNT_REFUSED",
```
- **That line is the fix.** W09 is the signed approval for 1.00 against 100. Its refusal now leaves the transaction terminal.
- **`05-alarms/posting-failures.json` is identical:** both sides hold the one `WAAFI_APPROVAL_REFUSED` / `AMOUNT_MISMATCH` row for `INV-00000e66-m8e9j1c0`, which old RC2 already wrote.
- On W09, `responseMsg`, `responseCode`, `rawResponse`, `completedAt` (null) and `updatedAt` (`t#4`) are identical. The refusal is still one write.
- W10, every money output, every invoice and receipt number, and the manifest (document counts included) are identical.

**2. M1-r2 against old M1** (`a1-m1r2-pre-vs-old-m1.compare.txt`: `m1-nohook` at `033fe80` against `a1-m1r2-pre`): **28/30 identical, exit 1.**
- W09 `"status"` goes from PROCESSING to `AMOUNT_REFUSED`.
- `posting-failures.json` goes from `[]` to the one row, with source `INV-00000e65-m8e9j1c0` (the `e65` fragment from before M3).
- The manifest is identical.

**3. M1-r2 against its own parent** (`a1-m1r2-pre-vs-m1h.compare.txt`: `m1h` at `197a87b`, whose tree equals `4020846`, against `a1-m1r2-pre`): **23/30 identical, exit 1, 7 files.** This is the full M1 delta, as §M1 gives it for `m1.compare.txt`. A `diff` of the two compare files leaves exactly W09's status and the new alarm file:
1. **`waafipay-m1-probes.json` (367 lines, as in §M1):**
   - W09 after: the transaction is **`AMOUNT_REFUSED`**. Under old M1 it was PROCESSING; on the parent it was COMPLETED with a 100 payment. `responseMsg` is "Webhook amount 1 does not match 100; not recorded", and payments are `[]`. INV-25-1993 is OVERDUE, paid 0, balance 400.
   - W10 after: COMPLETED, with one 80 payment, RCP-2025-00113, PARTIAL. INV-25-9411 is PARTIALLY_PAID, paid 80, balance 320. **The same as old M1.**
2. **`owner-fadumo-ledger.json` (24 lines), `journal-lines.json` (10), `trial-balance-2025-03-31.json` (20), `cash-and-bank.json` (8), `books-health-check.json` (12):** byte for byte the old M1 lines. W09's 100 payment becomes W10's 80:
   - EVC Plus −20; Tenant Receivable +20;
   - Owner Funds Payable −18.40; Uncollected Owner Rent +20;
   - Service Fee Income −1.60.

   The grand totals don't move: 111,002.60 on both sides, as the ledger review corrected.
3. **`05-alarms/posting-failures.json` (new for M1, from RC2):** `[]` becomes the one W09 row, `WAAFI_APPROVAL_REFUSED`, `AMOUNT_MISMATCH`, source `INV-00000e65-m8e9j1c0`.
4. **Manifest:** identical, so no document count moves. `PostingFailure` isn't among the counts, as under RC2.

**Provenance of the M1-r2 run.** `a1-m1r2-pre` was taken on the uncommitted tree immediately before `d950ff1` was committed, so its log says "uncommitted changes". Between the run and the commit, only the vitest suites ran, and no file changed. Every later run (M3-r2 onwards) is on a committed tree, and each inherits this code unchanged. The tip run proves the same behaviour on committed code.

**4. Each re-stacked commit against its own parent** (`a1-<step>-vs-parent.compare.txt`). Every one gives, line for line, the delta its section above reviewed. I checked this with `diff` against `m3.compare.txt`, `m2.compare.txt`, `m9-harness.compare.txt` and `m9.compare.txt`; RC1 and RC3 are 31/31 identical, as before. **One addition, under M3-r2:** in `posting-failures.json` (1 line), the row's `source` moves `INV-00000e65-…` → `INV-00000e66-…`. That is M3's documented raw-id fragment shift for W09 (§M3, item 2). It now also shows in the refusal row, because the row carries W09's reference. It is not a new effect, and it is why M3-r2 shows 13 differing files to old M3's 12.

**Nothing else moves.** No amount, receipt number, invoice number, other status or document count differs between the old stack and the new one. **The only delta is the refusal row and W09's terminal status.**

### Not done, or unproven

- **No fault-hook runs** were repeated for the r2 stack: neither M4's `invoice-posting-fault` nor M9's `m9-unposted-probe-invoice`. M9's two commits are the same trees on top of a parent that differs only in W09's status and one alarm row. Unproven.
- **No index-hook run** was made for the r2 stack. The old controls showed that the hook changes no output.
- **The architecture test was not re-run.** No model was added, only an enum value.
- **The legacy-callback refusal isn't in the demo scenario.** It is shown by unit tests only.
- **The in-transaction re-check (R5-A1-6) has no concurrency test.** FakePrisma can't interleave a refusal between finalize's first read and its transaction.
- **`sukaan-web`** isn't changed (R5-A1-3).
- **Branches built on the old tip.** Two branches sit on the old RC3 tip `ac957a7`, which is the stack this section replaces:
  - `spike/tier2-c5-split-once` (`0c68bab` C5, `900d6a8` the reconcile-alarm test);
  - `spike/tier2-release-checks` (`cdd67f0` Q4-3, `5a4507e` Q4-5, `ddfe7d7` Q4-6).

  They need re-stacking onto `60e6e24`. `5a4507e` (the overpayment row) and `900d6a8` touch the same WaafiPay service, so conflicts are possible there. Their golden-master deltas would also gain W09's terminal status. I didn't touch them.

---

## Ledger review: M1 re-cut (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't build this, so I checked it against the code (`git diff 4020846 d950ff1`, and the tip `60e6e24`), the compare files, and my own re-runs, not against the write-up. Nothing was committed, pushed or edited in `sukaan-api`. The worktree `C:\dev\sukaan-wt\tier2` is back on `spike/tier2-rc3-cutoff-not-in-future-r2` (`60e6e24`), clean, with `prisma generate` re-run.

### Verdict: **ACCEPTED WITH NOTES**

The golden-master delta is exactly the one allowed line. Nothing else moves, and I reproduced it on committed code. On every **sequential** path, `AMOUNT_REFUSED` is terminal and records no payment, and the Q4-4 bypass (the unsigned legacy callback finalizing a refused transaction) is closed.

It isn't REJECTED, because the control the owner asked for is there and works. It isn't clean either, for three reasons:
- **Terminality isn't atomic.** Several pre-existing writers read PENDING/PROCESSING and then write a status unconditionally, so a race can still take a transaction out of `AMOUNT_REFUSED`. One of those races puts it back in flight, which re-opens the Q4-4 bypass.
- **Inconsistent rule (R5-A1-5).** A signed amount mismatch is final or not depending on which status the transaction held when the mismatch arrived.
- **The web app can show "paid".** After a refused approval it can show success, not just "waiting" as R5-A1-3 says, and production's web app has the same code.

These are release conditions 1 to 3 below.

### 1. The code: is `AMOUNT_REFUSED` terminal?

**On every sequential path, yes.** I read every writer of `WaafiPayTransaction.status` at `60e6e24`:

| Path | With `AMOUNT_REFUSED` | Verified at |
|---|---|---|
| Signed webhook, mismatch | `updateMany` with `status ∈ {PENDING, PROCESSING}` sets it. A COMPLETED transaction is never relabelled. The RC2 row is written either way | `waafi-invoice-payment.service.ts:1487-1501` |
| Signed webhook, approval for the right amount | the finalize guard refuses (even with `lateApprovalVerified`) and appends an `AMOUNT_MISMATCH` row | `:722-764` |
| Signed webhook, failure status | the guard returns the status unchanged | `:722-735` |
| Legacy `?token=` callback | overwrites `rawResponse`/`responseCode`/`responseMsg` (not `status`). Finalize then refuses and appends `LATE_APPROVAL_UNVERIFIED` | `WaafiPayWebhookController.ts:112-119`, service `:722-764` |
| Poll (`getWaafiPayTransactionStatus`) | acts only on PENDING/PROCESSING | `:1223-1226` |
| Reconcile and the stale auto-fail | `findMany` takes PENDING/PROCESSING only | `:267-274` |
| Synchronous purchase answer | writes only the transaction it just created | `:1105`, `:1154-1171` |
| Cancel | returns the status unchanged | `:663-668` |
| Refund (`refundWaafiPayPayment`, `resolveWaafiRefundTarget`, `canRefund`) | needs COMPLETED with a payment | `:499`, `:611`, `:631` (refund at `:434`) |
| `PlatformWaafiPayController` | a different model. `nextStatus` starts at the current status, and COMPLETED/FAILED/CANCELLED are explicit | `PlatformWaafiPayController.ts:153-197` |

**Is the transition write conditional?** Yes. The status condition is inside the `updateMany`, so a transaction that completed first is never relabelled.

**Does the in-transaction re-check close the refusal-vs-finalize race (R5-A1-6)?** Yes, in both orders:
- *The refusal commits first, or after finalize's transaction has started but before finalize writes the row.* Finalize ends by writing the same `WaafiPayTransaction` document (`:946-949`). A document changed after the transaction's snapshot gives a WriteConflict. `isRetryableWriteConflict` re-runs the transaction, and the re-run reads `AMOUNT_REFUSED` at `:890`. Result: no payment, no receipt number (`generateReceiptNumber` is at `:907`, after the check), and one refusal row.
- *Finalize writes the row first.* The refusal's `updateMany` waits for the commit and then matches nothing (COMPLETED). Result: one payment at `tx.amount`, plus an `AMOUNT_MISMATCH` row for staff.

Neither order can produce a double payment or a lost payment. **No test proves this on real MongoDB:** FakePrisma can't interleave the two writes, so the proof rests on standard MongoDB write-conflict behaviour (recommendation R1).

**Can anything move a transaction out of `AMOUNT_REFUSED`? Yes, through races in code this change didn't touch.** Each writer below reads PENDING/PROCESSING and later writes `update({ where: { id } })` with no status condition. If the refusal lands between that read and the write, the write overwrites `AMOUNT_REFUSED`:

| Writer | Callers | Overwrites `AMOUNT_REFUSED` with | Consequence |
|---|---|---|---|
| `markWaafiTransactionTerminal` (`:228-258`) | reconcile's failure-code and stale branches (`:301-317`), poll's (`:1253`, `:1280`), cancel (`:670`) | CANCELLED or FAILED | The legacy callback is still refused (RC2). But a **later signed approval with the right amount now records the payment** by RC2's late-approval rule, which contradicts R5-A1-1 (a) |
| Finalize's failure branch (`:775-798`) | any finalize with a failure answer that read the transaction before the refusal | CANCELLED or FAILED | as above |
| Synchronous purchase answer (`:1154-1171`) | `initiateInvoiceWaafiPayment`, when the signed webhook arrives while the purchase call is still waiting for its answer | **PENDING/PROCESSING**, or COMPLETED | **PENDING/PROCESSING re-opens the Q4-4 bypass:** the unsigned legacy callback can then finalize at `tx.amount`. With COMPLETED, finalize records `tx.amount` on the synchronous answer, overriding the signed refusal |

The last row is a narrow window driven by the provider's timing, not by an attacker. But the owner's test was "a fix whose central control can be walked around", so it must be closed before release (condition 1). The fix is small: the same compare-and-set the refusal already uses.

**A smaller point (recommendation R2).** When the refusal's `updateMany` matches nothing (`:1494`), the fallback `update` overwrites `rawResponse` and `responseMsg` on a transaction of any status, COMPLETED included. After the second ordering above, a COMPLETED transaction with a real payment says "does not match …; not recorded". Its stored provider answer is also replaced, and `resolveWaafiRefundTarget` reads that answer to match a refund by transaction id (`:622`). This was already in old M1 and isn't a regression, but it edits the evidence on a completed money record. The refusal row is the durable record, so the fallback should leave COMPLETED and REFUNDED transactions alone.

### 2. The golden master

| Check | Result |
|---|---|
| `a1-tip-vs-old-tip.compare.txt` | 30/31, **one line**: `waafipay-m1-probes.json` line 118, W09 `"status": "PROCESSING"` → `"AMOUNT_REFUSED"`. A raw `diff -r a1-oldtip a1-rc3r2`, which doesn't go through the compare tool's masks, shows the same single line. |
| **My re-run of the tip** (`lr-a1-tip`, committed `60e6e24`, from `t2-seed`, own mongod `GM_MONGO_PORT=27132`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger3`, database `gm_ledger3`, no hook) | against the agent's `a1-rc3r2`: **31/31 identical** (`diff -r` empty). Against `a1-oldtip`: the same single line. |
| **My re-run of committed `d950ff1`** (`lr-a1-m1r2`) | against the agent's `a1-m1r2-pre`, which ran on an uncommitted tree: **byte-identical**. That closes the write-up's provenance gap. |
| Agent's M1-r2 against the reviewed M1 delta | Normalising `a1-m1r2-pre-vs-m1h` against `m1.compare.txt` leaves only W09's status and the new `posting-failures.json` row. `diff -r m1-nohook a1-m1r2-pre` is exactly those two. |
| Re-picked commits | `git patch-id --stable` of each r2 commit **equals** its old reviewed commit: `48930d5`=`b2ac1ee`, `9718c7e`=`3d2e887`, `6055d8e`=`1b87dbc`, `faa6241`=`87d2898`, `aea985d`=`b4faa60`, `60e6e24`=`ac957a7`. |
| Per-step compares against the old reviewed compares (hashes normalised) | M2-r2, M9h-r2, M9-r2: identical to `m2`, `m9-harness` and `m9`. RC1-r2 and RC3-r2: 31/31, as before. M3-r2: the old M3 delta plus W09's status (a context line) and the refusal row's `source` `e65`→`e66`, which is M3's documented raw-id shift. **Nothing unexplained.** |
| `d950ff1` scope | `git diff 033fe80 d950ff1` touches the RC2 files plus the new test, the enum and the service. `rent-postings.service.ts` isn't touched. The two inherited test edits only narrow (PROCESSING → `AMOUNT_REFUSED`; the stale auto-fail no longer reaches the transaction). |
| Tests at the tip | `waafi-amount-refused.m1r2`, `waafi-late-approval.rc2`, `waafi-invoice-payment.m1`: **29/29**. |

**A provenance note, harmless.** The agent's r2 run logs name `f71d24f`, `cc88755`, `d1beed2`, `97e1b05`, `149d259` and `a3558db`, not the pushed commits. These are the pre-amend commits (only the messages were amended). I checked each one's tree: **all six equal the pushed commit's tree.**

The mongod was stopped (`local-mongo.ts down`; `status`: not running; no listener on 27132, only TIME_WAIT sockets). My outputs `golden-master-out/lr-a1-tip` and `lr-a1-m1r2`, with their logs, are untracked and left there as evidence.

### 3. The decisions

**R5-A1-1 (fully terminal): accept (a), with conditions 2 and 4.** Two signed messages that disagree about the amount shouldn't be settled by whichever arrives last. In the W09 shape the customer was asked for 100 and the provider reported 1.00:
- Recording 100 could book money that was never received.
- Recording 1.00 automatically would trust the message we already doubt.

**What happens to the customer whose money was really taken?** Under (a), their only route to a receipt is staff:
- Their invoice keeps showing the debt, and reminders and arrears still run.
- The money can't be refunded through the system's WaafiPay refund, because that requires a COMPLETED transaction.

So (a) is right only if the refusal row reliably reaches a person with a written procedure (condition 4), and only if the rule holds whatever status the transaction is in (condition 2). Otherwise it is a dead end.

**R5-A1-2 (`completedAt` left null): accept (a).** The only readers of `completedAt` order COMPLETED rows (`:615`, `:635`), and the refusal time is on the PostingFailure row. The golden-master constraint shouldn't be the reason for a data choice, but here it costs nothing.

**R5-A1-3 (the web app): yes, the release must fix it, and the write-up understates it.**
- **Polling for ever.** I confirmed the case the write-up gives. W09's stored row is `responseCode "2001"` with `rawResponse {webhook, refused}`, which has no state. `resolveWaafiOutcome` returns null for an unknown status, so the dialog polls every 3 s until it is closed. Under old RC2 the stale auto-fail ended it after 5 minutes with "timeout".
- **It can show success. This contradicts "it never shows a success".** After the refusal, any later approval overwrites the stored answer while the status stays `AMOUNT_REFUSED`:
  - a legacy callback writes its body as `rawResponse` and `responseCode` "2001";
  - a signed webhook with the right amount writes `rawResponse.mapped` = `{responseCode "2001", params.state "SUCCESS"}`.

  `isWaafiPaymentSuccessful` (`lib/waafipay-errors.ts:432-447`) returns true for `responseCode === "2001"` with a SUCCESS/APPROVED state **whatever the status**, and it reads `rawResponse.mapped` (`:410-412`). The dialog then sets COMPLETED and calls `onSuccess`. So the very forged legacy callback that Q4-4 is about makes the payer's screen say "paid", while the API records nothing.
- **Production has the same code.** `live-web` (`fr-skyproperty` `79e1274`) has a `waafipay-errors.ts` identical to `sukaan-web`'s.
- **Why it matters:** a payer told "paid" stops paying, and a payer left waiting may start a second attempt (a refused attempt doesn't block a new one).

  This was already true for RC2's refused late approvals on CANCELLED/FAILED. The re-cut adds a new trigger.

**R5-A1-4 (shared enum): accept.** I verified `PlatformWaafiPayController.ts:153-197`. It never sets the value and has no default branch for it to fall into.

**R5-A1-5 (CANCELLED/FAILED plus a mismatch keeps its status): not acceptable as the release rule. Change it to (b) or an equivalent.**
- A signed amount mismatch then binds or not depending only on whether it arrived before or after a cancel or the stale auto-fail. In the "after" case, a later signed approval for the right amount records the payment, which is exactly what R5-A1-1 (a) forbids.
- The race above produces the same state (a refused transaction overwritten to CANCELLED/FAILED).
- One rule covers both: **a transaction that has had a signed amount refusal is never completed automatically, whatever its status.** The mechanism is the builder's choice. One option is widening the `updateMany` to CANCELLED/FAILED. Another is finalize's late-approval branch consulting the append-only `AMOUNT_MISMATCH` row for that reference, which the auto-fail can't overwrite.
- Either way the golden master doesn't move.

**R5-A1-6 (in-transaction re-check): accept.** It is correct in both orders (§1). It is the same rule, evaluated where the money is written.

### 4. Earlier conditions: what the re-cut keeps

| Item from the earlier ledger review | At `60e6e24` |
|---|---|
| W09: no payment, INV-25-1993 OVERDUE, paid 0, balance 400 | kept. Every money output is byte-identical to the old tip, which carried it. |
| W10: COMPLETED, one 80 payment RCP-2025-00113, INV-25-9411 PARTIALLY_PAID 80/320 | kept (same) |
| e380 balanced (Dr 160 = Cr 160); trial-balance totals 111,002.60 both sides; owner rent to 2100, fee to 4100 | kept (same files) |
| Overpay exemption: only the gateway payment being recorded (`allowRentOver: !!payment.gatewayReference`) | kept. `rent-postings.service.ts` is unchanged between `033fe80` and `d950ff1`. |
| Transactional finalize, P2002 resolution, `getOrCreateWaafiPayPaymentMethod` re-read, partial index | kept (`033fe80` applied cleanly; the code is as reviewed, with the re-check and the receipt number now after it) |
| Condition 2 (late approval only on the signed webhook) and condition 4 (durable refusal row) | kept (RC2 is folded in; the tests pass) |
| Conditions 1 and 3 (RC1, RC3) | kept (identical patch-ids) |
| Condition 5 (`WAAFI_RECONCILE_FINALIZE` test, `900d6a8`) and C5 (`0c68bab`) | **not on the r2 stack.** They sit on `spike/tier2-c5-split-once`, on the old tip `ac957a7`. |
| A-3 items (`cdd67f0`, `5a4507e`, `ddfe7d7`) | **not on the r2 stack** (`spike/tier2-release-checks`, on `ac957a7`). `5a4507e` is still REJECTED as submitted, for its missing probe run. |
| Condition 6 (the M1 trial-balance sentence) | the A-1 write-up states the totals correctly, but the original §M1 sentence has had no appended correction. **Still open.** |

### Release conditions from this review (BASELINE-CUTOVER-plan §7)

1. **Every status write that leaves PENDING/PROCESSING is a compare-and-set.** That means `markWaafiTransactionTerminal` (reconcile, poll, cancel), finalize's failure branch, and the synchronous purchase answer's update. Each writes with `status ∈ {PENDING, PROCESSING}` in the filter, and if nothing matched it re-reads and doesn't overwrite. Each gets a test that stubs the first read to return the stale in-flight row while the stored row is `AMOUNT_REFUSED`, and asserts the status stays `AMOUNT_REFUSED`. **The synchronous answer is the one that re-opens the Q4-4 bypass.**
2. **A signed amount refusal binds whatever the status** (R5-A1-5 changed to (b) or an equivalent), with a test: mismatch on CANCELLED, then a signed approval for the right amount, records nothing and appends a row.
3. **A refused approval never reads as paid, and the dialog stops.**
   - (a) **API:** after a refused approval, a transaction that isn't COMPLETED must not be returned with `responseCode "2001"` and a SUCCESS/APPROVED state (top-level, `params` or `mapped`). For example, skip the pre-finalize field update when the transaction is `AMOUNT_REFUSED`, or restore the refusal's fields after the refusal. Test this through the real legacy controller and the status endpoint.
   - (b) **Web:** whichever web app is live at the cutover (today `fr-skyproperty`, and `sukaan-web`) treats `AMOUNT_REFUSED` as terminal, with its own message, and treats only `status === "COMPLETED"` as success.

   (a) alone removes the false success for every client. (b) is still needed to stop the endless polling.
4. **The operator procedure for `WAAFI_APPROVAL_REFUSED` rows is written into the runbook before release.** Steps:
   - query by `sourceId`;
   - confirm with WaafiPay what was taken;
   - record the money taken as a **new** manual payment at the confirmed amount, citing the reference, or refund it outside the system;
   - expect that the in-system WaafiPay refund is unavailable for that money.

   Without this, fully terminal strands the customer whose money was taken.
5. **Re-stack `spike/tier2-c5-split-once` and `spike/tier2-release-checks` onto `60e6e24`** (as `-r2` branches, under ADR-048 condition 4). Each re-picked commit's delta against its new parent must equal its reviewed delta. The only exception is W09's status where an output contains it. They need the ledger agent's re-review, and `5a4507e` still needs its probe run.
6. Carried over: condition 6 (append a correction to the §M1 trial-balance sentence).

**Recommendations (not conditions).**
- **R1:** a real-mongod interleave test for R5-A1-6. Commit the refusal between finalize's first read and its transaction (a hook), and assert no payment, no receipt number and one row.
- **R2:** the refusal fallback (`:1494`) should not overwrite a COMPLETED or REFUNDED transaction's `rawResponse`/`responseMsg`.
- **R3:** correct R5-A1-3's "it never shows a success".

---

## Ledger conditions closed (brief 6)

**Scope:** the ledger review "C5 and A-3", release conditions **1, 3, 4 and 6**, plus the item 3 edge. **Code:** `sukaan-api` `spike/tier2-release-checks`, two new commits on `ddfe7d7`, pushed with a normal push. Nothing was merged, force-pushed or rewritten. **Worktree:** `C:\dev\sukaan-wt\tier2-rel`. Its only untracked file is the probe.
**Runs:** my own mongod, `GM_MONGO_PORT=27130`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rel2`, database `gm_rel2`. It was stopped at the end: `local-mongo.ts status` reports it not running, and nothing listens on 27130. Every run is `--from-seed golden-master-out/t2-seed`, and compares use `GM_DIFF_LINES=100000`. Outputs are in `golden-master-out\` (`q45-probe*`, `rel2-*`), not committed.

| Condition | Commit | Red | Green | Golden master |
|---|---|---|---|---|
| 1. Q4-5 probe run | none (probe uncommitted) | — | — | `q45-probe-parent` (`ac957a7`) → `q45-probe-fix` (`5a4507e`): **31/32, one row added** |
| item 3 edge (D1: T = W) | `066e2fb` | **2 failed, 20 passed** (of 22, mongod) | 22/22 | `rel-q46` (`ddfe7d7`) → `rel2-edge`: **31/31 identical** |
| 4. pre-release survey | `b949406` | none: new script, new tests | 7 unit + 3 mongod | `rel2-edge` → `rel2-survey`: **31/31 identical**; under the probe, `q45-probe-fix` → `q45-probe-tip`: **32/32 identical** |
| 6. `RELEASE_WINDOW_START` in plan §7.1 | docs | — | — | — |
| 3. R5-A2-1's remedy | docs (`## R5-A2-1a`) | — | — | — |

**Full suite and `npm run typecheck`, with the mongod cases on** (`TIER2_INDEX_TEST_URL` at 127.0.0.1:27130):
- `066e2fb`: 74 files, **784 passed**, typecheck clean;
- `b949406`: 76 files, **794 passed**, typecheck clean.

### Condition 1: the Q4-5 overpayment probe

**The probe.** `scripts/golden-master/faults/q45-overpayment-probe.ts` is used as `GM_BEFORE_EXERCISE`. It is **untracked and never committed**. Its shape is the C5 probe's:
- It patches `OwnerFinanceController.getOwnerLedger`, so it runs once, after every other write of the scenario and before the first owner-statement read.
- It patches `runScenario` to capture the network guard and to append its record as `06-probes/q45-overpayment-probe.json`.
- It reads no `PostingFailure` row itself, so the row can show only in `05-alarms/posting-failures.json`.

It drives the production race through the real handlers:
- **Q45a** `POST /invoices/:invoiceId/pay-waafi` for the whole balance of the first open March Invoice that WaafiPay never touched. That is **INV-25-000002**, 565.40 (rent 500, electricity 60.40, waste 5; Nimco's Unit). The simulated provider answers PENDING.
- **Q45b** `POST /payments`: staff record **100 cash** on the same Invoice. This is 201 on both sides.
- **Q45c** the customer approves. The signed authorization webhook carries the transaction's own amount (565.40), and the response is 200 `OK`.
- **The overpayment:** WaafiPay took 565.40 on an Invoice that now owed 465.40. The payment is recorded with rent 500 → 600 paid (excess 100 on rent), and the Invoice is paid 665.40 of 565.40.

Both logs carry the `[WAAFI_OVERPAYMENT] … 565.40 taken for INV-25-000002, which owes 465.40` line, once each.

**The compare (`q45-probe.compare.txt`, `q45-probe-parent` against `q45-probe-fix`): 31/32 identical, exit 1. One file differs.** Below, `+` is `5a4507e`:
```
=== 05-alarms/posting-failures.json ===
      "operation": "WAAFI_APPROVAL_REFUSED",          (W09's existing row, unchanged)
      ...
+   },
+   {
+     "errorMessage": "WaafiPay took 565.40 for INV-25-000002, which owed 465.40. The payment was recorded with the excess 100.00 on rent. Refund the excess to the tenant or settle it.",
+     "errorName": "OVERPAYMENT",
+     "operation": "WAAFI_OVERPAYMENT",
+     "source": "INV-00000d67-m8e9j1c0",
+     "sourceType": "WAAFI_PAY_TRANSACTION"
    }
```
- **Exactly one added `WAAFI_OVERPAYMENT` row, and nothing else in the outputs.** The source is the probe's WaafiPay referenceId, and the message has the amount, the invoice number, the amount owed and the excess.
- `manifest.json` is identical. The manifest's collection counts don't include `PostingFailure`, so the count change shows nowhere else.
- The probe's own record, the owner statements, the journal lines, both trial balances, the health check and Cash & Bank are all identical. The payment's effects are on both sides.

**Outside the outputs, the run logs differ in exactly three ways.** I compared them after stripping colour codes and the timing line:
1. `5a4507e` adds one `[BOOKS_POSTING_FAILED] … operation=WAAFI_OVERPAYMENT source=WAAFI_PAY_TRANSACTION:INV-00000d67-m8e9j1c0 error=OVERPAYMENT: …` line, with its stack. That is `raisePostingFailure`'s own log of the same row.
2. "engine defaults supplied: 774 ids, 1081 audit stamps" becomes **775 ids, 1082 audit stamps**. That is the new row's id and `createdAt`.
3. One stack line number in an existing W09 trace (`waafi-invoice-payment.service.ts:1444` → `:1481`), because the file grew.

Every other log line is the same, apart from paths, pids and timings.

**Context, not the condition (`q45-probe-vs-noprobe.compare.txt`, `rel-base` against `q45-probe-parent`): 25/32.** These are the probe's own effects on the parent:
- the probe file is added;
- `owner-nimco-ledger.json`, `journal-lines.json`, `trial-balance-2025-03-31.json`, `books-health-check.json`, `cash-and-bank.json` and `manifest.json` change.

They are the same on both sides of the condition's compare, which is why it shows only the row.
**Re-run at the tip:** `q45-probe-tip` (`b949406`) against `q45-probe-fix` is **32/32 identical** (`q45-probe-tip.compare.txt`). So the two new commits change nothing under the probe either.

### Item 3 edge: T must equal `RELEASE_WINDOW_START` (`066e2fb`)

**Decision: T must equal the window start exactly**, as instants compared to the millisecond after parsing. `2026-11-06T22:00:00+03:00` equals `2026-11-06T19:00:00Z` and is accepted. A T one millisecond after the start is refused. I did not choose "within the window's start instant" (a tolerance such as the same minute), for three reasons:
- A tolerance re-admits a T after W, which D1 forbids. The ledger's recommendation was "refuse T ≠ W".
- With condition 6, both values are the one instant written in §7.1, so exact equality costs the operator nothing.
- A T after W leaves payments recorded between W and T outside the indexes.

**What changed:**
- `assertCutoffNotAfterReleaseWindowStart` was added in `src/config/uniqueness-cutoff.ts`. It is the one-line comparison.
- `scripts/indexes-up.ts` calls it right after the Q4-6 check, before connecting, also under `--dry-run`. A refusal is exit 2, and nothing changes.
- The wording of the existing "earlier than" refusal now ends "T must be the instant the release window opened … i.e. equal to RELEASE_WINDOW_START". Its tested prefix is unchanged.
- The golden-master hook is left alone, as RC3 and Q4-6 left it.

**Tests** (`src/lib/partial-unique-indexes.mongo.test.ts`):
- **new:** T one hour after W gives exit 2 with the message, with and without `--dry-run`. T one millisecond after W gives exit 2. No collection is created.
- **new:** T = W written as `+03:00` gives exit 0, and both print as the same instant. `--down` still runs without either value.
- **new unit test:** the boundary start − 1 ms is refused ("earlier"), the start is accepted, and start + 1 ms is refused ("later").
- **replaced:** the old case "a T inside the window (after its start) is accepted" asserted exactly the behaviour D1 forbids. Its T (07:00 against a 06:00 window) is now the refusal case.
- **Red at `ddfe7d7`: 2 failed, 20 passed** (`golden-master-out/rel2-edge-red.txt`). The script exited 0, and the new function didn't exist. **Green: 22/22** (`rel2-edge-green.txt`).

**A manual run** (`golden-master-out/rel2-edge-refusal.txt`):
```
UNIQUENESS_CUTOFF=2026-11-06T19:30:00Z RELEASE_WINDOW_START=2026-11-06T19:00:00Z
indexes-up: REFUSED: UNIQUENESS_CUTOFF=2026-11-06T19:30:00.000Z is later than the release window start RELEASE_WINDOW_START=2026-11-06T19:00:00.000Z. T must be the instant the release window opened (BASELINE-CUTOVER-plan.md D1), i.e. equal to RELEASE_WINDOW_START.   exit 2
UNIQUENESS_CUTOFF=2026-11-06T22:00:00+03:00 (same instant), --dry-run: cutoff T = window start = 2026-11-06T19:00:00.000Z, WOULD_CREATE x2   exit 0
databases on 27130: admin, config, gm_rel2, local      (rel2_edge_probe was never created)
```

**Golden master:** `rel-q46` (`ddfe7d7`, the parent's recorded output) against `rel2-edge` (`066e2fb`) is **31/31 identical, exit 0** (`rel2-edge.compare.txt`). This was expected, because the harness never runs `scripts/indexes-up.ts`, and the index hook uses `parseUniquenessCutoff` only.

### Condition 4: the pre-release survey (`b949406`)

**What it is.** The script is `scripts/gateway-overpayment-survey.ts`, with its logic in `src/lib/gateway-overpayment-survey.ts`. Its shape follows `scripts/counter-floor-survey.ts`.
- **Guards:** `DATABASE_URL` must be set explicitly (`.env` is not read), and `--confirm-database` must name its database. A refusal is exit 2, before connecting.
- **Read-only:** it uses `find` only.
- **Exit 0 when it ran.** It is a count for the release record, not a gate.

**The rule** is the split report's own:
- **Selection:** Invoices not deleted and not CANCELLED. Their Payments not deleted and not REFUNDED, ordered by paidAt then createdAt.
- **Arithmetic:** `invoiceChargeAmounts`, then `allocatePaymentsChronologically`, then `overpaidCharges` with **nothing exempted**, as C5 does. The tolerance is 0.02.
- **Gateway-paid:** an Invoice is gateway-paid when one of those Payments has a `gatewayReference`.

For each Company it prints:
- `gatewayInvoices`;
- **`OVER_TOTAL`**: total paid > total billed, with the summed excess;
- **`RENT_OVER_WITHIN_TOTAL`**: otherwise, rent paid > rent billed, with the summed rent excess;
- one line per hit: the invoice number and the amounts, with no tenant data.

An Invoice over its total is counted in `OVER_TOTAL` only, never in both groups.

**Tests:**
- `src/lib/gateway-overpayment-survey.test.ts`, 7 pure tests:
  - a 1300 gateway payment on a 1200 Invoice is `OVER_TOTAL` (excess 100);
  - the pre-C5 correction (manual 600 re-split onto rent a gateway 600 paid) is `RENT_OVER_WITHIN_TOTAL` (600);
  - over-total with rent over counts once;
  - a clean gateway Invoice is surveyed but not a hit; so is +0.02; manual-only Invoices are not surveyed;
  - REFUNDED and deleted Payments, and CANCELLED and deleted Invoices, are left out;
  - Companies are counted apart, and another Company's Payment never counts;
  - legacy rows with no stored split are allocated rent-first.
- `src/lib/gateway-overpayment-survey.mongo.test.ts`, 3 tests, as a process on the local mongod with synthetic data:
  - two Companies with every case gives the exact `COMPANY` and hit lines, and exit 0;
  - an empty database gives 0/0, and nothing is created;
  - refusals exit 2;
  - in each case the database is byte-identical before and after (documents and indexes).

**Evidence on realistic data** (`golden-master-out/rel2-survey-run.txt`). The survey ran on `gm_rel2` after the `q45-probe-tip` run, which is the demo plus the probe's overpayment:
```
COMPANY     67d936100000000000000001  3  1  100.00  0  0.00
OVER_TOTAL  67d936100000000000000001  INV-25-000002  565.40  665.40  500.00  600.00  1  2
1 Company(ies); 3 gateway-paid Invoice(s); OVER_TOTAL 1; RENT_OVER_WITHIN_TOTAL 0.   exit 0
(wrong --confirm-database)  REFUSED …   exit 2
```
The three gateway-paid Invoices are:
- INV-25-000001: W03, 1100, clean;
- INV-25-000034: W10c's recorded 80, partial;
- INV-25-000002: the probe.

W06 (INV-25-000030) is left out because its only gateway payment is REFUNDED. That matches the split report's selection.

**Golden master:** `rel2-edge` against `rel2-survey` (`b949406`) is **31/31 identical**. The script and the library are never loaded by the API or the harness.

### Conditions 6 and 3 (docs)

- **Condition 6:** `BASELINE-CUTOVER-plan.md` §7 item 1 has a "(brief 6)" sub-bullet. It holds a blank for the instant, which is written before the window opens. `indexes-up` uses that recorded value for `RELEASE_WINDOW_START`, and the same instant for `UNIQUENESS_CUTOFF`.
- **Condition 3:** `PHASE-0-questions-round-5.md` has a new **`## R5-A2-1a`** section, inserted directly after R5-A2-1. No other text was edited. It says that until Phase 1, no partial refund is used to clear an over-total gateway Invoice, because known-bugs row 11 (ADR-040 H7) moves the Owner's rent into Company Other Income. Until then the Invoice stays listed.

### Not done, or unproven

- **The probe is uncommitted, by instruction.** Re-creating the condition 1 delta needs that untracked file in `C:\dev\sukaan-wt\tier2-rel`. **The ledger hasn't reviewed it yet.** Condition 1 says "reviewed by the ledger".
- **The probe covers one path only:** the signed HPP webhook after a race with a cash payment. The legacy callback and the reconcile path to the row are proven by `waafi-overpayment.q45.test.ts` only.
- **The survey's parity with the post-C5 report is by construction, not by test.** This branch doesn't carry C5, so its `listSplitProblems` still exempts gateway rent, and a parity test against it would be wrong. The survey calls the same pure functions with nothing exempted.
- **The survey hasn't been run on production.** That is the operator's job before the release.
- **The parent golden master for the edge was not re-run on my mongod.** I compared against the recorded `rel-q46` output of `ddfe7d7`. The plain-run identity (31/31) and the probe re-run at the tip (32/32 against `5a4507e`) both held.
- **The architecture test was not run.** No model was added. The survey library imports `services/financial/charges.ts` (pure, no imports) from `src/lib`.
- **Not touched:**
  - this review's conditions 2 (items 1 and 2 ship with C5) and 5 (floor-survey explanations accepted by the human), which are release-time conditions;
  - re-stacking this branch onto the r2 stack (`60e6e24`; the M1 re-cut review's condition 5);
  - the `invoiceAfter` and "invoice floor > 0" recommendations.

## RC4 web (brief 6)

**Why.** Release condition 3(b) of "Ledger review: M1 re-cut (brief 6)", and R5-A1-3. The web pay dialog could show **"paid"** for a transaction that recorded nothing: `isWaafiPaymentSuccessful` accepted a stored `responseCode "2001"` with a SUCCESS/APPROVED state whatever our status was. The dialog also had no outcome for `AMOUNT_REFUSED`.

**The change (same in both repos).**
- `lib/waafipay-errors.ts`:
  - `isWaafiPaymentSuccessful` is true **only for `status === "COMPLETED"`**. The provider's code and state (top-level, `params` or `rawResponse.mapped`) are ignored. The signature is unchanged, so no caller changed.
  - `resolveWaafiOutcome` returns a new outcome, `"amount_refused"`, for `AMOUNT_REFUSED`, before any response-code check.
  - `isWaafiTerminalStatus` includes `AMOUNT_REFUSED`.
- `app/dashboard/_components/WaafiPayPayDialog.tsx`:
  - The PROCESSING shortcut that returned "success" on a provider APPROVED/SUCCESS state is removed. The status poll no longer promotes the status to COMPLETED on a provider answer; it keeps the API's status.
  - Polling stops on `AMOUNT_REFUSED` (`refetchInterval` lists it with FAILED and CANCELLED; `shouldPoll` was already false for it).
  - `amount_refused` uses the existing red outcome panel (`XCircle`, the same classes as `failed` and `config_error`). Title "Payment not recorded". Staff text: "The amount WaafiPay reported does not match this payment, so nothing was recorded. Contact the office before paying again." The tenant text ends "Contact your property manager before paying again", matching the tenant wording of `config_error` (R5-W-1).
  - Footer: **Close only, no "Try again"** (R5-W-2). The stored provider message is not shown for this outcome, because after a later approval it can read "Payment successful" (R5-W-3).
  - CANCELLED and FAILED keep their outcomes (tested).
- No new component, style, dependency or data-fetching pattern. The panel, the button and the colours are the existing ones.

**What the old dialog did on `AMOUNT_REFUSED`, by reading the code (not run in a browser).** It did not poll for ever. The first poll that returns `AMOUNT_REFUSED` makes `shouldPoll` false, so the query is disabled. The outcome then falls through to the generic **"Payment failed"** panel with "Try again", and it shows the stored message. That is wrong too, and after a later 2001/SUCCESS answer it became "Payment approved". So R5-A1-3's "polls every 3 s until it is closed" is, for this dialog, "a generic failure with a retry button". The fix is the same either way.

### Branches and commits (nothing merged, nothing force-pushed)

| Repo | Branch | Base | Commit |
|---|---|---|---|
| `sukaan-web` | `spike/tier2-rc4-refused-not-paid` | `main` `09a6374` | **`c6d0c04`** |
| `aksitsinc/fr-skyproperty` (live) | `fix/waafipay-refused-not-paid-served` | **`72fd83c`** (served) | **`1848576`** |

Worktrees: `C:\dev\sukaan-wt\rc4-web` and `C:\dev\sukaan-wt\rc4-live-web`, both clean. Their `node_modules` are junctions to `C:\dev\sukaan property\Frontend\node_modules` and `C:\dev\sukaan-wt\live-web\node_modules`. No `npm install` was run.

**No adaptation was needed for the live web.** At `72fd83c`, `lib/waafipay-errors.ts` and `WaafiPayPayDialog.tsx` are byte-identical to `sukaan-web` `main` (`diff` of the committed blobs), and the dialog is the only importer in both. The same patch applied with `git apply --check` clean. On the live web, the `AMOUNT_REFUSED` half does nothing until the API sends that status (R5-W-4).

### Tests

- New `lib/waafipay-errors.test.mjs` in both repos (neither had a test for this file). It uses Node's built-in runner, the way `lib/proxy-image-url.test.mjs` does on the S2 branch: `node --experimental-strip-types --test lib/waafipay-errors.test.mjs`.
  - Five tests: COMPLETED is paid; a 2001 answer in each of the three stored shapes (legacy `params.state APPROVED`, signed `mapped.params.state SUCCESS`, top-level `state SUCCESS`) is **not** paid on AMOUNT_REFUSED, CANCELLED, FAILED, PROCESSING, PENDING, REFUNDED or no status; AMOUNT_REFUSED gives `amount_refused` whatever the code; AMOUNT_REFUSED is terminal; CANCELLED/FAILED/in-flight outcomes are unchanged.
  - **Red, then green.** Against the parent's `waafipay-errors.ts`, 3 of 5 fail (the three new rules). With the fix, 5 of 5 pass, in both repos.
- `npx tsc --noEmit -p .`: clean in both worktrees (exit 0).
- Not covered by a test: the dialog itself. It is a `.tsx` client component and the app has no component test runner. Its decisions go through the three tested functions, plus the one `AMOUNT_REFUSED` line in `refetchInterval`. `npx eslint` could not be run: the repo's ESLint config fails to load, before it reads any file (this was already so).

### Is the live-web change safe against the live API?

**Yes.** I checked against `C:\dev\sukaan-wt\live-api` (`release/tier1-live`). Its WaafiPay files and `prisma/schema.prisma` are identical to the served `aebf690` (`git diff --stat` is empty).
- **The status values:** `enum WaafiPayTransactionStatus { PENDING PROCESSING COMPLETED FAILED CANCELLED REFUNDED }`. `COMPLETED` exists, and the web reads the field `status`.
- **The status endpoint** (`GET …/waafi-status/:referenceId`, admin and tenant) returns the Prisma row as `data`, so `data.status` is the stored status. For a PENDING/PROCESSING row whose stored answer is a success (`isPaymentSuccessful(raw)`), it **calls `finalizeWaafiPayTransaction` first** and returns the re-read row, which is COMPLETED (`waafi-invoice-payment.service.ts:1027-1052`).
- **Every path that records a payment writes `status: COMPLETED`:** finalize's existing-payment branch (`:696`) and its normal end (`:779`). The synchronous pay answer returns `status: COMPLETED` after finalize (`:976-985`); the signed webhook and the legacy callback finalize, and the next poll reads COMPLETED.
- **So a non-COMPLETED row with a 2001 success answer is always one where nothing was recorded.** That happens when finalize threw (the webhook and the callback swallow it and leave the row in flight, and the stale timeout then fails it), or when the row was already CANCELLED or FAILED when a late webhook or callback wrote its body (`:1269`, `WaafiPayWebhookController.ts:112`; finalize returns early at `:644-654`). Each of these showed "paid" on the old web. Now it shows processing, then the API's own terminal status.
- **A delay, not a loss:** a signed webhook's stored shape `{webhook, mapped}` has no top-level `responseCode`, so the API's poll-time finalize doesn't fire on it. But the webhook finalizes itself, so the row is COMPLETED by the next poll.

### Findings for the API (not fixed here, outside the web's scope)

- **F-W1: the synchronous pay answer says COMPLETED whatever finalize decided.** In both live (`:976-985`) and `60e6e24` (`:1172-1181`), `initiateInvoiceWaafiPayment` returns `status: COMPLETED` after `finalizeWaafiPayTransaction`, without reading `finalized.status`. Finalize can return without recording, for example when the row is no longer in flight, or on the r2 stack when it is `AMOUNT_REFUSED`. The web now trusts `status`, so that answer would still read as paid. Suggested fix: return `finalized.status`. This belongs with condition 3(a).
- **F-W2: the synchronous answer writes the mapped status before finalize.** Both `mapWaafiStatus` and the update before finalize (live `:958`, `60e6e24` `:1154`) store COMPLETED for 2001/APPROVED **before** a payment exists. If finalize then throws, the row stays COMPLETED with no `financialPaymentId`, and any reader that trusts `status`, the web included, sees paid. On the r2 stack this is also the unconditional write that condition 1 already names. Its fix should also stop writing COMPLETED here.

Decisions: R5-W-1 to R5-W-4 in `PHASE-0-questions-round-5.md`.

---

## RC4: refusal hardening (brief 6)

**Why.** "Ledger review: M1 re-cut (brief 6)" accepted the re-cut with notes. This section does the API work in its release conditions 1, 2 and 3(a), plus its recommendation R2. The orchestrator added two defects that the RC4 web agent found (§"RC4 web", F-W1 and F-W2). They belong to conditions 1 and 3(a).

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27134`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rc4`, database `gm_rc4`.
- Every run is `--from-seed golden-master-out/t2-seed`, with no hook. The seed was copied read-only from `C:\dev\sukaan-wt\tier2`.
- Every compare uses `GM_DIFF_LINES=100000`.
- Outputs, logs, red/green and compare files are in `C:\dev\sukaan-wt\tier2-rc4\golden-master-out\rc4-*`. They aren't committed.
- The mongod is stopped. `status` reports it not running, and nothing listens on 27134.
- The worktree `C:\dev\sukaan-wt\tier2-rc4` is clean, on the branch tip.

### Branch and commits

`sukaan-api` `spike/tier2-rc4-refusal-hardening-r2`, from `60e6e24`. Pushed with `-u`; nothing merged, nothing force-pushed.

| Commit | What | Red on its parent | Green | Full vitest (tsc and golden-master typecheck clean on every row) | Golden master against its parent's run |
|---|---|---|---|---|---|
| (base) `60e6e24` | the r2 stack tip | | | | `rc4-parent`: **byte-identical** (`diff -r` empty) to the ledger's `lr-a1-tip` |
| **`35c18a7`** RC4-1 | condition 1: compare-and-set on every status write that leaves PENDING/PROCESSING; F-W1; F-W2 | 12 failed / 5 passed (the 5 are controls); the 2 F-W2 tests: 2 failed | 19/19 | 73 files, 775 passed, 13 skipped | `rc4-1-vs-parent`: **31/31 identical**, `diff -r` empty |
| **`132189e`** RC4-2 | condition 2: a signed refusal binds CANCELLED and FAILED too (R5-A1-5a) | 4 failed / 21 passed | 25/25 | 73 files, 781 passed, 13 skipped | `rc4-2-vs-parent`: **31/31 identical**, `diff -r` empty |
| **`7b2dbd0`** RC4-3 (tip) | condition 3(a): never returned as paid; R2 | 6 failed / 4 passed | 10/10 | 74 files, 791 passed, 13 skipped | `rc4-3-vs-parent`: **30/31, one line** (below) |

**Whole stack:** `rc4-tip-vs-parent.compare.txt` (`rc4-parent` against `rc4-3`) is **30/31, the same single line**.

**Provenance.**
- Each candidate run was taken on the working tree just before its commit, so its log says "uncommitted changes in src/". Between the run and the commit, only test files were run, and no source file changed.
- RC4-1 was run twice. The first run, before F-W2 (`rc4-1-prefw2`), was also 31/31. The committed RC4-1 is the second run (`rc4-1`), with F-W2.

### RC4-1: every status write that leaves PENDING/PROCESSING is a compare-and-set

One helper, `writeIfStillInFlight(txId, data)`, does it, with the same shape the refusal's own write already had:
1. It writes with `updateMany({ where: { id, status: { in: [PENDING, PROCESSING] } }, data })` and checks the count.
2. If the count is 0, it re-reads the row and overwrites nothing.
3. It logs a warning and returns the status the row holds.

| Writer | Callers | Before | After |
|---|---|---|---|
| `markWaafiTransactionTerminal` | reconcile (failure-code, stale), poll (failure-code, stale), cancel | `update` by id | `writeIfStillInFlight`. It returns the real status, so poll and cancel answer `AMOUNT_REFUSED` when the refusal won. Cancel used to return CANCELLED hard-coded, and poll overrode the re-read status |
| finalize's failure branch | any finalize with a failure answer | `update` by id | `writeIfStillInFlight`; returns the real status |
| synchronous purchase answer | `initiateInvoiceWaafiPayment` | `update` by id, after the purchase call | `writeIfStillInFlight`. If it isn't written (the row was settled first), an approval goes to finalize, which refuses it and appends `LATE_APPROVAL_UNVERIFIED`. The call then returns the stored row |
| purchase call's `catch` (FAILED) | same | `update` by id | `writeIfStillInFlight`, because the provider may already have answered the webhook |

**F-W1.** The synchronous approval path returned `status: COMPLETED` without reading what finalize decided. It now returns `finalized.status`. In RC4-3, when that isn't COMPLETED, it returns the stored row, presented.

**F-W2.** The synchronous answer wrote COMPLETED **before** the payment existed. Now:
- An approval is written as **PROCESSING**. Only finalize writes COMPLETED, inside the transaction that records the payment.
- So a recording that throws leaves the row in flight, never COMPLETED without a payment. Reconcile and poll retry it, because they finalize a stored success answer.
- This also closes the window the ledger accepted as "finalize writes first". A refusal that lands between the synchronous answer and finalize now moves the row to `AMOUNT_REFUSED`, and finalize's in-transaction re-read refuses it (tested).

**Left as they are:**
- the COMPLETED writes inside finalize's transaction, which its in-transaction re-read and the write conflict guard (R5-A1-6);
- finalize's existing-payment branch and the P2002-winner write. They set COMPLETED only when a payment for the reference exists, so COMPLETED is true there.

**A side effect, from reading the code.** Finalize's failure branch used to overwrite whatever status it had read with FAILED/CANCELLED, including a COMPLETED row with no payment yet, or a REFUNDED one. Now a row that is no longer in flight keeps its status. No test pinned the old behaviour.

**The race tests** are in `src/services/financial/waafi-status-race.rc4.test.ts`. They hook the mocked global client:
- The code under test makes its first `findUnique` or `findMany` of the transaction, and the test returns the in-flight copy.
- Before that code continues, the real signed-webhook refusal (`handleWaafiPayHppWebhook`, 1.00 against 100) commits. The test asserts that the row is `AMOUNT_REFUSED` at that moment.
- This covers reconcile (two branches), poll (two branches), cancel, and finalize's failure branch.
- **The synchronous answer:** the mocked `initiatePurchase` runs the refusal while the call is "waiting". It then answers awaiting, approved or declined, or throws.

**On `60e6e24`, "THE BYPASS" failed.** The synchronous answer put the refused transaction back to PROCESSING, and the unsigned legacy callback then recorded a payment. The approved variant recorded a payment directly.

One more test shows what condition 1 means for RC2: after the race, a later signed approval for the right amount still records nothing.

### RC4-2: a signed amount refusal binds whatever the status

The refusal's `updateMany` filter is widened from `{PENDING, PROCESSING}` to `{PENDING, PROCESSING, CANCELLED, FAILED}`. COMPLETED and REFUNDED are never in it. Finalize's existing guard then refuses every later approval and appends a row. The decision is recorded as **R5-A1-5a**, default (b).

Tests:
- A mismatch on CANCELLED, and on FAILED, moves it to `AMOUNT_REFUSED` with one row.
- A later signed approval for the right amount records nothing and appends a second `AMOUNT_MISMATCH` row.
- Control: a signed approval on CANCELLED with no mismatch is still recorded (RC2).
- A mismatch after COMPLETED keeps COMPLETED and its payment.

On RC4-1, the right-amount approval after a mismatch on CANCELLED **recorded a payment**.

### RC4-3: never "paid" when not paid (API)

**Where stored provider answers are returned.** I searched `src` for every reader of `WaafiPayTransaction`:

| Endpoint | Returns the stored answer? | Changed? |
|---|---|---|
| `GET /api/v1/admin/financial/invoices/:invoiceId/waafi-status/:referenceId` | yes, the whole row (`getWaafiPayTransactionStatus`) | **yes** |
| `GET /api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId` | yes, through the same function | **yes** |
| `POST …/admin/…/pay-waafi`, `POST /api/v1/tenant/invoices/:invoiceId/pay-waafi` | `responseCode`, `responseMsg`, and `userMessage`, which is derived from them | **yes, but only when the transaction did not end as the purchase answer said** |
| `POST …/waafi-cancel/:referenceId` (admin, tenant) | `referenceId` and `status` only | no (RC4-1 made `status` real) |
| `PaymentController` `canRefund` | `status`, `referenceId` and `amount` only | no |
| `POST /api/v1/webhooks/waafipay/callback` | `"OK"` text | no |
| platform `GET` payment by id (`PlatformWaafiPayTransaction`) | yes, but a different model | no: it never gets `AMOUNT_REFUSED` (R5-RC4-1) |

**What changes, exactly.** `presentWaafiTransactionForClient` sits in the service layer. The stored row is untouched, and the keys and types stay the same, so ADR-018's shape holds and only these values change:

| Transaction status | Stored `responseCode "2001"` | Stored approved state in `rawResponse` (top-level `state`, `params.state`, `mapped.…`) |
|---|---|---|
| COMPLETED, REFUNDED | returned as is | returned as is |
| FAILED, CANCELLED, AMOUNT_REFUSED | returned as **`null`**. On the pay call it is `""`, because that field was always a string | `rawResponse` is returned as **`null`**, and `responseMsg` as **"Payment not recorded: …"** (wording below) |
| PENDING, PROCESSING | returned as is: `2001` with a waiting state means "request accepted" | `rawResponse` is returned as `null`, and `responseMsg` as "Payment not recorded yet" |

The "Payment not recorded" wording:
- `AMOUNT_REFUSED`: "WaafiPay reported a different amount for this payment. Staff will check with WaafiPay."
- FAILED/CANCELLED: "the approval arrived after this attempt had ended. Staff will check with WaafiPay."

Why this is (b) and not the brief's literal wording is recorded in **R5-RC4-1**.

**R2 (done, because it was small).** When the refusal's conditional write matches nothing, the fallback `update` by id is now `updateMany` with `status: AMOUNT_REFUSED`:
- A re-delivered refusal refreshes the refused fields, as before.
- A COMPLETED or REFUNDED transaction's stored provider answer and message are left alone.
- The refusal row is written in every case.

**Tests** are in `src/services/financial/waafi-never-paid.rc4.test.ts`. They go through the real `adminGetWaafiPaymentStatus`, `getTenantWaafiPaymentStatus`, `adminPayInvoiceWaafi` and legacy `waafiPayCallbackWebhook`:
- the forged legacy callback after a refusal;
- a right-amount signed approval after a refusal (`mapped` SUCCESS);
- W09's shape;
- a refused late callback on CANCELLED;
- the raced pay call (`success: false`, and no "success" message);
- controls: in-flight `2001/PENDING`, COMPLETED and REFUNDED come back unchanged;
- R2, on COMPLETED and on REFUNDED.

Each test also checks that the stored row keeps the provider's answer.

### Golden-master delta, line by line

`rc4-3-vs-parent.compare.txt` and `rc4-tip-vs-parent.compare.txt` are both **30/31, exit 1**. `diff -r` shows the same single line:
```
=== 02-payment-allocation/waafipay-m1-probes.json ===
@@ line 116 @@   (W09 after: GET …/waafi-status for INV-00000e66-m8e9j1c0, status AMOUNT_REFUSED)
-             "responseCode": "2001",
+             "responseCode": null,
```
- **That line is the fix.** W09's stored `2001` is the purchase answer's "request accepted", from before the refusal. A refused transaction is no longer returned with it. The stored row still holds `2001`; the probe reads the response, not the row.
- **On W09, these are unchanged:**
  - `responseMsg` ("Webhook amount 1 does not match 100; not recorded");
  - `rawResponse` (`{refused: "AMOUNT_MISMATCH", webhook}`, which has no approved state where a client reads one);
  - `status`, `completedAt` (null) and `updatedAt`.
- **Everything else is unchanged:**
  - every money output, and every invoice and receipt number;
  - `posting-failures.json`;
  - the manifest, document counts included;
  - W10 (CANCELLED → signed late approval → COMPLETED);
  - W08 (REFUNDED, still `2001`/`APPROVED`).
- RC4-1 and RC4-2 move nothing. The scenario has no race, no approved synchronous answer whose recording fails, and no mismatch on a cancelled transaction.

### Not done, or unproven

- **No real-mongod interleave test.** The races are proven on FakePrisma, with the refusal committed at the exact point. RC4 adds no transaction: each guard is a single conditional `updateMany` on one document, which MongoDB applies atomically. The ledger's R1, an interleave test for R5-A1-6 on real MongoDB, is still open.
- **The legacy callback still overwrites `rawResponse`, `responseCode` and `responseMsg` on a COMPLETED transaction.** It does this before finalize returns `alreadyCompleted` (`WaafiPayWebhookController.ts`). It is the same evidence-editing as R2, on another path. The brief didn't ask for it, so I'm reporting it and haven't changed it.
- **No fault-hook, index-hook or architecture-test run.** No model, enum value or index changed.
- **The web half (3(b))** is §"RC4 web". After RC4-3, the API no longer sends the fields the old web read as "paid", so on these paths the live web is safe from the API side too.
- **Branches on the old tip.** `spike/tier2-c5-split-once` and `spike/tier2-release-checks` are not re-stacked here (condition 5).

---

## Re-stack of C5 and release checks onto r2 (brief 6)

**Why.** This closes condition 5 of the M1 re-cut ledger review. C5, the reconcile-alarm test and the five release-check commits sat on the old tip `ac957a7`. They are now re-picked onto the r2 stack tip `60e6e24`, as new branches under ADR-048 condition 4. **No existing branch moved.** `spike/tier2-c5-split-once` is still `900d6a8`, `spike/tier2-release-checks` is still `b949406`, and `spike/tier2-rc3-cutoff-not-in-future-r2` is still `60e6e24`, locally and on `origin`. Nothing was merged or force-pushed.

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27118`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-tier2`, database `gm_rs`. The vitest mongod cases also ran on it (`TIER2_INDEX_TEST_URL`), each in its own database.
- Every run is `--from-seed golden-master-out/t2-seed`, with no hook unless one is named. Compares use `GM_DIFF_LINES=100000`.
- Outputs are `C:\dev\sukaan-wt\tier2\golden-master-out\rs-*`, and compares are `restack-*.compare.txt`. None of it is committed.
- The mongod was stopped at the end: `status` reports it not running, and nothing listens on 27118.
- **The parent was reproduced first.** `rs-parent` (`60e6e24`) against A-1's `a1-rc3r2` is **31/31 identical**.
- **The two probes were copied in untracked.** Their sha256 equals the originals: C5 `acc0a292…`, Q4-5 `9d5461e1…`. They are the only untracked files in the worktree.

### Branches and commits (`sukaan-api`, pushed with `-u`)

| Branch | New | From | Pre-amend (named in run logs; same tree) | Conflict | Full vitest (mongod cases on) | Golden master against its parent |
|---|---|---|---|---|---|---|
| `spike/tier2-c5-split-once-r2` | `4c6e1fd` | `0c68bab` | `513143a` | none | 73 files, 776 passed | demo **31/31**; C5 probe **26/32** = the reviewed delta |
| | **`60bf592`** | `900d6a8` | `44289a9` | none | 74 / 779 | demo **31/31**; C5 probe **32/32** |
| `spike/tier2-release-checks-r2` | `7ecd0b2` | `cdd67f0` | `1ac88ff` | none | 76 / 796 | demo **31/31**; Q4-5 probe **32/32** against `60e6e24`'s probe run |
| | `90d164a` | `5a4507e` | `59df16b` | none (auto-merged, checked by hand) | 77 / 800 | demo **31/31**; Q4-5 probe **31/32** = the reviewed delta |
| | `a312c2e` | `ddfe7d7` | `adc2d68` | none | 77 / 804 (index mongo 20/20) | demo **31/31**; index-hook control 31/31 |
| | `e060552` | `066e2fb` | `d805736` | none | 77 / 806 (index mongo 22/22) | demo **31/31**; index-hook control 31/31 |
| | **`fd7d692` (tip)** | `b949406` | `56c2e90` | none | 79 / 816 | demo **31/31** (also 31/31 against `60e6e24`); both probes **32/32** |

- **Typecheck is clean on every commit.** The test-count increments equal the originals': +7, +3, +17, +4, +4, +2, +10. There were no skips, because the mongod cases were on.
- **`git patch-id --stable` of every new commit equals its original.**
- Each message keeps the original text, with an r2 paragraph appended that states the conflicts (none) and the golden-master result. **Only the message was amended,** before each branch's first push. Every pre-amend tree equals its pushed tree.
- **`1ac88ff` is not a pushed commit.** It is the pre-amend Q4-3-r2. The runbook's third-review resolution cites "`tier2` `1ac88ff`'s Cancel payment", which it must have read from this worktree's HEAD mid-run. The pushed commit with the identical tree is `7ecd0b2`.

### Conflicts and their resolution

**No cherry-pick conflicted textually.** A `git merge-tree` preview against `60e6e24` flagged `066e2fb`, but only because `ddfe7d7` wasn't beneath it in the preview. In the real sequence it applied cleanly. The two picks the brief named as risky were checked by hand, not just textually:
- **`5a4507e` (overpayment row) and M1-r2.**
  - `schema.prisma` and `waafi-invoice-payment.service.ts` auto-merged.
  - The PostingFailure comment and the `AMOUNT_REFUSED` enum value are separate places.
  - `recordOverpayment` lands **after** r2's `if (outcome.amountRefused) return` and `if (!outcome.created) return`. So a finalize refused by the terminal guard, or by r2's in-transaction re-check, never writes an overpayment row.
  - **The red check was repeated on r2:** the service files at `7ecd0b2` with the test kept give **3 failed, 1 passed**, as on `cdd67f0`.
  - Green is 4/4, and the WaafiPay suites (M1-r2 12, RC2 6, M1 11, Q4-5 4) pass **33/33**.
  - **One staleness is unchanged:** the `[WAAFI_OVERPAYMENT]` log line is still written before the transaction, as on the original.
- **`900d6a8` (reconcile-alarm test) and M1-r2.**
  - The reconcile catch and its one `WAAFI_RECONCILE_FINALIZE` call site are unchanged.
  - The mocked `recordPaymentInBooks` is still called inside r2's payment transaction.
  - **The mutation check was repeated on r2:** with that `raisePostingFailure` call disabled, **2 failed, 1 passed** (the control). It was reverted with `git checkout` (`restack-c5-reconcile-alarm-mutant.txt`).

### The probe compares against the originals

**C5** (`restack-c5-probe.compare.txt`: `rs-parent-c5probe` at `60e6e24` against `rs-c5-c5probe` at `513143a`): **26/32, the same six files.**
- Against the original `tier2-c5\golden-master-out\c5-probe.compare.txt`, every hunk and every DIFFERS hash is line for line the same. Only two things differ:
  1. the header paths (and the original's npm banner);
  2. **the hash of `02-payment-allocation/waafipay-m1-probes.json`, which is `identical` on both sides of each compare.** It carries W09's `AMOUNT_REFUSED`, which is already in the parent. So W09's status is not an extra line in the delta.
- The four money files under fix plus probe are **byte-identical to the no-probe parent**, with the same hashes as originally: `de1a8d9f`, `bd994caa`, `68272da9`, `7646734c`.
- Context: `rs-parent-c5probe` against the old `c5-parent-probe` (`restack-c5-parent-probe-vs-old.compare.txt`) is 31/32, and the one line is W09's `status` PROCESSING → `AMOUNT_REFUSED`.

**Q4-5** (`restack-q45-probe.compare.txt`: `rs-q43-q45probe` at `1ac88ff` against `rs-q45-q45probe` at `59df16b`): **31/32, exactly one added `WAAFI_OVERPAYMENT` row** in `05-alarms/posting-failures.json`.
- Against the original `tier2-rel\golden-master-out\q45-probe.compare.txt` (54 lines each), only the header paths and the same `identical` `waafipay-m1-probes.json` hash differ. The row is byte-for-byte the original's: 565.40 for INV-25-000002, owed 465.40, excess 100.00, source `INV-00000d67-m8e9j1c0`.
- **The run logs differ in the same three ways as before:**
  1. the row's `[BOOKS_POSTING_FAILED]` line with its stack;
  2. `774 ids, 1081 audit stamps` → `775, 1082`;
  3. one W09 stack line number, +37 lines (`:1498` → `:1535`; originally `:1444` → `:1481`).
- **C5 beneath it changes nothing under this probe.** `rs-parent-q45probe` (`60e6e24`) against `rs-q43-q45probe` is 32/32 (`restack-q43-q45probe-vs-60e6e24.compare.txt`).

**At the tip** (`fd7d692`'s tree), both probes are **32/32** against the commit that introduced their delta (`restack-tip-c5probe`, `restack-tip-q45probe`). The survey, run on the database the tip Q4-5 probe run left, prints the same COMPANY, OVER_TOTAL and summary lines as `rel2-survey-run.txt` (`restack-survey-run.txt`). This time C5 is beneath it, so the post-C5 report rule and the survey are on one tree. Their parity is still by construction, not by a test.

### Architecture test at the tip: one new crossing, from `b949406`

Checked without merging (ADR-048). In a throwaway worktree, `spike/architecture-test` (`dfd3459`) was merged with `--no-commit --no-ff`, then `npx vitest run src/architecture` was run, then `git merge --abort`. The worktree was removed, and nothing was committed.

| Tree | As merged | With the two known register lines (`PostingFailure` books, `DocumentNumberCounter` pm; throwaway only) |
|---|---|---|
| `e060552` (Q4-3 to D1 edge, C5, r2) | 20 failed, 35 passed (the Summary's result) | **55/55** |
| `fd7d692` tip | 21 failed, 34 passed | **54/55** |

**The one extra failure is real:**
```
New cross-area code dependency: src/lib/gateway-overpayment-survey.ts:29 (platform) imports
src/services/financial/charges.ts (pm). platform may not read pm.
```
- `b949406`'s write-up said "the architecture test was not run" and that `charges.ts` is pure. Being pure doesn't matter here: the test maps `src/lib` to platform and `services/financial` to pm.
- `counter-floor-survey.ts` makes no such crossing.
- **I did not change it.** This re-stack picks `b949406` faithfully, and the same import is on the original branch, because the patch-id is identical.
- **To clear it,** the survey library has to move into pm (for example, beside `charges.ts`), or the dependency has to be inverted. Adding an allowlist entry would break ADR-041's non-weakening rule. Evidence: `restack-arch-test*.txt`.

### Not done, or unproven

- **RC4 isn't in this stack.** `spike/tier2-rc4-refusal-hardening-r2` (`7b2dbd0`) is a sibling branch from `60e6e24`. A `git merge-tree` of it with `fd7d692` reports no conflict, but nothing was run on the combination.
- **The ledger hasn't re-reviewed these branches,** which condition 5 requires. The Q4-5 probe is still unreviewed by the ledger.
- **No M4 or M9 fault-hook runs** on this stack, as for A-1.
- **The probes remain uncommitted, by instruction.** They are untracked in `C:\dev\sukaan-wt\tier2`.
- The worktree is left on `spike/tier2-release-checks-r2` (`fd7d692`), clean apart from the two probes, with `prisma generate` run.

---

## Tier 2 release candidate (brief 6)

**Why.** RC4 (§"RC4: refusal hardening") and the re-stack (§"Re-stack of C5 and release checks onto r2") were sibling branches on `60e6e24`. This puts them into one stack and clears the architecture-test crossing the re-stack found.

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27118`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-tier2`, database `gm_rc`. The vitest mongod cases ran on it too (`TIER2_INDEX_TEST_URL`), each in its own database.
- Every run is `--from-seed golden-master-out/t2-seed`, with no hook unless one is named. Compares use `GM_DIFF_LINES=100000`.
- Outputs are `C:\dev\sukaan-wt\tier2\golden-master-out\rc-*`, compares `rc-*.compare.txt`, and test logs `rc-*-vitest.log` / `rc-*-typecheck.log`. None of it is committed.
- The mongod was stopped at the end: `status` reports it not running, and nothing listens on 27118.
- **The parent was reproduced first.** `rc-parent` (`fd7d692`) against the re-stack's `rs-tip` is **31/31 identical**. With the C5 probe and the Q4-5 probe, against `rs-tip-c5probe` and `rs-tip-q45probe`, both are **32/32**.
- The two probes are still untracked in `C:\dev\sukaan-wt\tier2` and unchanged. They are the only untracked files.

### Branch and commits (`sukaan-api`, pushed with `-u`; nothing merged, nothing force-pushed)

`spike/tier2-release-candidate`, from `fd7d692` (`spike/tier2-release-checks-r2`). **Tip `352e869`.** No other branch moved: `spike/tier2-release-checks-r2` is still `fd7d692`, `spike/tier2-rc4-refusal-hardening-r2` still `7b2dbd0` and `spike/architecture-test` still `dfd3459`, locally and on `origin`.

| Commit | What | From | Full vitest (mongod cases on) | Typecheck, golden-master typecheck | Golden master against its parent |
|---|---|---|---|---|---|
| (base) `fd7d692` | the re-stack tip | | 79 / 816 (re-stack) | clean | `rc-parent`: = `rs-tip`, 31/31 |
| `f36e931` | RC4-1 | `35c18a7` | 80 files, 835 passed | clean | `rc-rc4-1-vs-parent`: **31/31** |
| `c9c9f4e` | RC4-2 | `132189e` | 80 / 841 | clean | `rc-rc4-2-vs-parent`: **31/31** |
| `e7e2546` | RC4-3 | `7b2dbd0` | 81 / 851 | clean | `rc-rc4-3-vs-parent`: **30/31, one line** (below) |
| **`352e869` (tip)** | the survey library moves to pm | new | 81 / 851 | clean | `rc-move-vs-parent`: **31/31 identical** |

- **The test-count increments equal RC4's own:** +1 file and +19 tests, +6, then +1 file and +10. There were no skips.
- **`git patch-id --stable` of each RC4 pick equals its original:** `46c13414…`, `ef37a0c7…`, `f4de5fac…`. The RC4 picks keep their original messages. The results are recorded here.
- **`352e869` is `3e3002b` with only its message amended,** to state its results. The tree is identical. The `rc-move` run and its logs name `3e3002b`.

### Conflicts and their resolution

**None.** All three picks applied cleanly. Git auto-merged `waafi-invoice-payment.service.ts` each time, so it was checked by hand:
- **RC4's changed lines are the same on both bases.** The `+`/`-` lines of `git diff fd7d692 e7e2546` and of `git diff 60e6e24 7b2dbd0` on that file are identical.
- **The Q4-5 overpayment row (`90d164a`) and RC4 touch separate regions.** `recordOverpayment` still runs only after finalize's `if (outcome.amountRefused) return` and `if (!outcome.created) return`. RC4 doesn't change that region.
  - RC4-1's F-W2 makes finalize the only writer of COMPLETED. The row is written by the finalize that creates the payment, as before.
  - The Q4-5 probe at the tip confirms it (below).
- `src/services/financial/waafi-status-race.rc4.test.ts` and `waafi-never-paid.rc4.test.ts` are new files.

### The golden master on each RC4 commit: RC4's reviewed delta, exactly

- RC4-1 and RC4-2: **31/31** (`diff -r` empty).
- RC4-3, and the three together (`rc-rc4-stack-vs-parent`): **30/31, the single W09 line**, at the same place as RC4's own compare:
  ```
  === 02-payment-allocation/waafipay-m1-probes.json ===   (line 116, W09 after: GET …/waafi-status, AMOUNT_REFUSED)
  -             "responseCode": "2001",
  +             "responseCode": null,
  ```
- **The file is byte-identical to RC4's own run.** `waafipay-m1-probes.json` here hashes to `d57581da…`, the same as `tier2-rc4\golden-master-out\rc4-3`. The parent's file is `fee1e4b6…`, the same as `rc4-parent`.
- C5 and the release checks beneath RC4 don't change W09's response.

### The architecture-test violation, cleared (`352e869`)

**The move.**
- `src/lib/gateway-overpayment-survey.ts`, with its `.test.ts` and `.mongo.test.ts`, is renamed into `src/services/financial/`, beside `charges.ts`.
- Its rules are pm's: the split report's own selection and arithmetic. The area map makes `src/services/financial/**` pm. pm may read platform, so nothing else needed changing.
- **The diff is 5 lines** (`git diff -M`):
  - the library imports `./charges`;
  - the mongod test resolves the repo root one level further up;
  - the mongod test's comment path;
  - `scripts/gateway-overpayment-survey.ts`'s import and header comment.
- The script stays the composition root, in no area.
- **No allowlist, register, snapshot or map entry was added.**

**Where the sibling stays.** "Matching where its sibling `counter-floor-survey` belongs" has no single answer. `counter-floor-survey.ts` is in `src/lib` (platform) and makes no crossing. So it stays, and the gateway survey goes where the area register makes it pm-owned. Whether the floor survey's rules (pm's `DocumentNumberCounter`) should move to pm as well is a placement question, not a violation. I've left it unasked here.

**The survey still works from its new path.**
- The 7 unit tests and the 3 mongod process tests run from `src/services/financial/` (`rc-move-vitest.log`).
- On the database the tip Q4-5 probe run left, `scripts/gateway-overpayment-survey.ts` exits 0 (`rc-survey-run.txt`). It prints the same COMPANY, OVER_TOTAL and summary lines as the re-stack's `restack-survey-run.txt`: INV-25-000002, 565.40 billed and 665.40 paid, OVER_TOTAL 1, RENT_OVER_WITHIN_TOTAL 0.

**Architecture test, checked without merging (ADR-048).**
- **How.** In a throwaway worktree at the commit, `spike/architecture-test` (`dfd3459`) was merged with `--no-commit --no-ff`, `npx vitest run src/architecture` was run, and the merge was aborted with `git merge --abort`. Nothing was committed.
- **The register lines.** The only edit in that tree was the two known lines, which were never committed:
  ```
  e("PostingFailure", "books", …)
  e("DocumentNumberCounter", "pm", …)
  ```

| Tree | As merged | With the two register lines |
|---|---|---|
| `e7e2546` (RC4 on the re-stack) | n/a | **54/55**: the one failure is `src/lib/gateway-overpayment-survey.ts:29 (platform) imports src/services/financial/charges.ts (pm)` (`rc-arch-test-at-e7e2546-with-register-lines.txt`). RC4 adds no crossing |
| `3e3002b` = `352e869` tree (tip) | 20 failed / 35 passed: the two unregistered models and their cascade, as in the Summary (`rc-arch-test-at-move.txt`) | **55/55** (`rc-arch-test-at-move-with-register-lines.txt`) |

### At the tip

**C5 and Q4-5 probes: parent `fd7d692` against the tip, each with its probe.** Both compares are **31/32**: `rc-tip-c5probe-vs-parent`, `rc-tip-q45probe-vs-parent`.
- The one line in each is RC4-3's W09 `responseCode "2001"` → `null`, and `diff -r` shows nothing else.
- **The brief expected identical.** The probes' own effects are already in the parent, and they are identical: the C5 probe file, the four C5 money files, and the `WAAFI_OVERPAYMENT` row with its 100.00 excess are unchanged. But the parent `fd7d692` doesn't carry RC4, and W09 runs under every hook. So this line is RC4's delta, not a probe effect.

**M4 and M9 fault hooks.** Both are in `scripts/golden-master/faults/` and tracked: `invoice-posting-fault.ts` and `m9-unposted-probe-invoice.ts`.

- **Tip against parent, each with its hook.** Both compares are **30/31**: `rc-tip-m4fault-vs-parent`, `rc-tip-m9fault-vs-parent`. The one line in each is the same W09 line. Both runs exit 0.
- **M9's reviewed delta holds.** Under the hook, the probe file `invoice-delete-m9-probe.json` is **byte-identical (`4796bc78…`) to the reviewed fix run `m9-fault`**:
  - DELETE answers 409 `INVOICE_DELETE_NOT_ALLOWED`;
  - the GET answers 200 PENDING;
  - the cancel answers 200 "Invoice cancelled";
  - the final GET answers 200 CANCELLED.

  No document vanishes: the harness check passes and the run exits 0. The M4 row for the probe invoice resolves to `INV-25-000035`.
- **M4's reviewed delta holds.** There is no pre-fix commit on this stack, so the control is a **throwaway mutant**. At the tip, with only the `raisePostingFailure` call in `syncInvoiceBooksNow` deleted (7 lines, reverted with `git checkout`), it was run under the hook as `rc-tip-m4fault-mutant`.
  - `rc-tip-m4fault-vs-mutant` is **26/31**, and the differences are exactly the reviewed delta's shape:
    1. **`05-alarms/posting-failures.json` gains the row:** INVOICE_SYNC, source `INV-25-000001`, "GM fault injection: the books posting of this Invoice failed". This is the manual Invoice for Waberi Heights 305, which was `INV-25-2433` before M3 numbered it. The tagged `[BOOKS_POSTING_FAILED] … operation=INVOICE_SYNC` line is in the candidate's log, and not in the mutant's (2 tag lines against 1).
    2. **The raw-id fragment.** In `waafipay.json`, `payments.json`, `invoices-after.json`, `waafipay-m1-probes.json` and the alarm file's `WAAFI_APPROVAL_REFUSED` source, every `-`/`+` pair is one of three WaafiPay reference ids, each shifted by one: `…0e5e`→`…0e5f`, `…0e62`→`…0e63`, `…0e6e`→`…0e6f`. There are also the two probe `x-webhook-signature` values, which sign bodies containing those ids. This is the same cause as the reviewed delta: one more document, one more id. There are three references now because the M1 probes exist.
  - **No amount, status, allocation, receipt number, journal line or trial balance differs.**

**The cumulative Tier 2 delta: `t2-base` (`676528b`, pre-Tier 2) against the tip** (`rc-tip-vs-t2-base.compare.txt`): **7/31 identical, 24 differ, 3 of them new files.** Counts are changed lines, `-` baseline / `+` candidate. `diff` and the compare file agree.

| File | Lines | File | Lines |
|---|---|---|---|
| `01-invoice-generation/auto-generate.json` | −8 +8 | `03-owner-statement/owner-abdikarim-ledger.json` | −2 +2 |
| `01-invoice-generation/bulk-generate.json` | −25 +25 | `03-owner-statement/owner-abdirahman-ledger.json` | −3 +3 |
| `01-invoice-generation/bulk-preview.json` | −1 +1 | `03-owner-statement/owner-fadumo-ledger.json` | −5 +73 |
| `01-invoice-generation/invoice-details-2025-03.json` | −33 +33 | `03-owner-statement/owner-khadija-ledger.json` | −4 +4 |
| `01-invoice-generation/invoice-list-2025-03.json` | −33 +33 | `03-owner-statement/owner-mohamed-ledger.json` | −2 +2 |
| `01-invoice-generation/manual-invoice.json` | −4 +4 | `04-trial-balance/books-health-check.json` | −6 +6 |
| `01-invoice-generation/invoice-delete-m9-probe.json` | **new**, 285 lines (M9 probe) | `04-trial-balance/cash-and-bank.json` | −215 +215 |
| `02-payment-allocation/cancellation.json` | −2 +2 | `04-trial-balance/journal-lines.json` | −248 +257 |
| `02-payment-allocation/invoices-after.json` | −39 +39 | `04-trial-balance/trial-balance-2025-03-31.json` | −12 +12 |
| `02-payment-allocation/payments.json` | −193 +193 | `05-alarms/posting-failures.json` | **new**, 9 lines (M4) |
| `02-payment-allocation/transcript.json` | −29 +29 | `manifest.json` | −9 +45 |
| `02-payment-allocation/waafipay.json` | −29 +29 | | |
| `02-payment-allocation/waafipay-m1-probes.json` | **new**, 538 lines (M1 probes) | | |

- **Unchanged (7):**
  - `00-setup/actions.json`
  - `02-payment-allocation/owner-invoice-payment-cancel.json`
  - `02-payment-allocation/owner-invoices-2025-03.json`
  - `03-owner-statement/owner-nimco-ledger.json`
  - `04-trial-balance/trial-balance-2025-02-28.json`
  - both `05-unit-and-owner-screens` files
- **No new review here.** This is the sum of the per-fix deltas reviewed above (M4, M1 and the M1 re-cut, M3, M2, M9, C5, the release checks, RC4), taken from one run. I didn't re-attribute every line here. Each per-commit compare on the way equals its reviewed delta.

### Not done, or unproven

- **An incident, my fault, now repaired.** The throwaway architecture worktree used a junction to `tier2\node_modules`. `git worktree remove` deleted through the junction and emptied `C:\dev\sukaan-wt\tier2\node_modules`. Only installed dependencies were lost, with no tracked file, output or seed.
  - I restored them with `npm ci` from the lockfile, which ran `patch-package` (`whatsapp-web.js` applied), then `prisma generate`.
  - The restore happened between the RC4-3 gate and the move-commit gate. Every run after it is byte-identical where it should be: the move against RC4-3 is 31/31, the tip hook runs equal the pre-restore parent runs except the W09 line, and vitest is 851 against 851.
  - Next time, link `node_modules` some other way, or delete the junction before removing the worktree.
- **The ledger hasn't reviewed this stack,** the move, or the Q4-5 probe.
- The RC4 picks keep their original messages. Their r2-stack results are here, not in the commits.
- **The worktree is left on `spike/tier2-release-candidate` (`352e869`),** clean apart from the two untracked probes, with `prisma generate` run.

---

## Ledger review: release candidate (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't build any of this. I judged it from the code (`git diff 60e6e24 7b2dbd0`, the candidate's three picks and `352e869`), the compare files, and my own re-runs, not from the write-ups. Nothing was committed, pushed or edited in `sukaan-api`, `sukaan-web` or `fr-skyproperty`.
**Runs:** my own mongod, `GM_MONGO_PORT=27136`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger4`, database `gm_ledger4`. `npx prisma generate` was run first, at `352e869`. Every run is `--from-seed golden-master-out/t2-seed`, and compares use `GM_DIFF_LINES=100000`. No throwaway worktree and no junction was used. The mongod is stopped: `local-mongo.ts status` reports it not running, and nothing listens on 27136. The worktree `C:\dev\sukaan-wt\tier2` is on `spike/tier2-release-candidate` `352e869`, clean apart from the two untracked probes. My outputs `golden-master-out/lr-rc-tip*`, with their logs and compares, are gitignored and left there as evidence.

### Verdicts

| Item | Verdict | One-line reason |
|---|---|---|
| RC4-1 (condition 1) | **CLOSED** | Every write that takes a row out of PENDING/PROCESSING after a stale read is now a compare-and-set. The unconditional COMPLETED writes that remain are covered by a committed payment |
| RC4-2 (condition 2) | **CLOSED** | The refusal moves CANCELLED and FAILED too. Finalize's guard then refuses every later approval and appends a row. COMPLETED and REFUNDED are never moved |
| RC4-3 (condition 3(a)) and R2 | **CLOSED** | A non-COMPLETED row is never returned with an approved state. An ended one is never returned with `2001`. The refusal fallback leaves paid rows alone |
| F-W2 ("only finalize writes COMPLETED") | **ACCEPTED WITH A NOTE** | No new loss: the old state, COMPLETED with no payment, was a silent strand. But two exits still end a stored approval without recording it or raising an alarm (N2) |
| R5-RC4-1 (b), "in-flight 2001 kept" | **ACCEPTED** | `2001` with no approved state can't read as paid on either web app, old or new |
| RC4 web (condition 3(b)), both repos | **CLOSED in code; deploying it is AT-RELEASE** | Success only on `status === "COMPLETED"`, and `AMOUNT_REFUSED` is terminal with no retry. It is safe against the live API |
| Q4-5 probe (C5/A-3 condition 1) | **CLOSED** | Both compares show exactly one added `WAAFI_OVERPAYMENT` row and nothing else, by the compare tool and by raw `diff -r`. I reviewed the probe |
| Candidate gates | **REPRODUCED** | My tip run is byte-identical to the builder's. The tip's only delta against `60e6e24` is RC4's one line. The cumulative delta against `t2-base` is the reviewed chain |

### 1. RC4

**Every writer of `WaafiPayTransaction.status` at `352e869`** (`waafi-invoice-payment.service.ts` unless named):

| Writer | Leaves PENDING/PROCESSING? | Conditional? |
|---|---|---|
| `markWaafiTransactionTerminal` (`:379`): reconcile, poll, cancel | yes | **CAS** (`writeIfStillInFlight`, `:272`). It returns the real status, so poll and cancel answer `AMOUNT_REFUSED` when the refusal won |
| finalize's failure branch (`:913`) | yes | **CAS** |
| synchronous purchase answer (`:1296`) and its `catch` (`:1271`) | yes | **CAS**. If the CAS isn't written (`:1314`), an approval goes to finalize, which refuses it and appends `LATE_APPROVAL_UNVERIFIED` |
| the signed refusal (`:1680`) | yes, and now CANCELLED/FAILED too | **CAS**. The fallback (`:1700`) is now `updateMany` on `AMOUNT_REFUSED` only (R2) |
| finalize's two COMPLETED writes inside the payment transaction (`:1030`, `:1077`) | yes | Inside the transaction, after the in-transaction re-read of `AMOUNT_REFUSED`. The write-conflict retry covers the race (R5-A1-6, accepted before) |
| finalize's existing-payment branch (`:942`) and P2002-winner write (`:1091`) | can | Unconditional, but they run only when a payment for the reference exists. Since M1, a payment and COMPLETED are committed in one transaction, so a refusal can't land in between. See R-RC-1 for the REFUNDED case |
| refund (`:538`) | no (COMPLETED → REFUNDED) | n/a |
| legacy callback (`WaafiPayWebhookController.ts:112`) and the signed webhook's pre-finalize write (`:1714`) | no: they write no `status` | n/a. Both still overwrite `rawResponse`/`responseMsg` on any status (R-RC-2) |

I checked the three picks against RC4's own branch. `git diff 60e6e24 7b2dbd0` and `git diff fd7d692 e7e2546` both touch the same three files with the same counts (+877/−56). The builder's identical patch-ids agree.

**Tests at the tip, run by me:** the nine WaafiPay, C5 and survey suites pass, **85/85**:
- `waafi-status-race.rc4` 25;
- `waafi-never-paid.rc4` 10;
- `m1r2` 12, `rc2` 6, `m1` 11, `q45` 4, `reconcile-alarm.m4` 3;
- `payment-split.c5` 7;
- `gateway-overpayment-survey` 7.

The race tests stub the stale in-flight read and commit the real signed refusal before the writer continues, as condition 1 asked. "THE BYPASS" is among them: the synchronous answer, then the unsigned legacy callback. So is condition 2's case, a mismatch on CANCELLED/FAILED followed by a right-amount signed approval, which records nothing and appends a row. R1, a real-mongod interleave test for R5-A1-6, is still not done. It remains a recommendation.

**F-W2: does it create a path where a paid customer's transaction is never completed?** The case is: the provider approves the synchronous call, and finalize throws (a books or database failure). The row is now PROCESSING, holding the approved answer `{responseCode 2001, params.state APPROVED}`. Before, it was COMPLETED with no payment, which reconcile and poll skip, and which the web showed as paid.
- **Retry works where it is reached.** Reconcile finalizes a stored success before it checks for staleness (`:411` before `:441`), raises `WAAFI_RECONCILE_FINALIZE` on each failure, and never stale-fails such a row. Poll finalizes first too (`:1420` before `:1469`). A new pay attempt on the invoice runs reconcile, so it both retries and raises the alarm, then refuses with 409 while the row is in flight. A second charge can't start.
- **If finalize keeps throwing and nobody polls or starts a new attempt, nothing happens.** Reconcile runs only from `initiateInvoiceWaafiPayment` (`:1199`), with no scheduled job. The synchronous path raises no alarm when finalize throws (it returns a 500), and neither does poll. The row waits, in flight and recoverable, and nobody is told. That is no worse than before, when it waited as COMPLETED and was never retried.
- **Two exits end it with nothing recorded and no alarm. That is condition N2 below.**
  - **(i) Cancel.** `cancelWaafiPayTransaction` (`:776`) cancels any PENDING/PROCESSING row without looking at a stored approval. A staff or tenant "cancel" after the 500 turns the paid attempt CANCELLED. This exit is newly reachable, because the old COMPLETED row wasn't cancellable. After that, only a signed webhook can record the money (RC2). A legacy callback would at least leave a `LATE_APPROVAL_UNVERIFIED` row.
  - **(ii) The stale auto-fail after a signed webhook.** If the signed approval arrives and its finalize throws too, the pre-finalize write (`:1714`) replaces the stored answer with `{webhook, mapped}`, which has no top-level `responseCode`. `isPaymentSuccessful(raw)` is then false. Reconcile and poll fall through to the stale branch and mark the row FAILED with 5309 "timed out" after 5 minutes. This shape existed before RC4 for webhook-only payments. F-W2's "reconcile and poll retry it" is true only while the synchronous answer is still the stored one.
- **Neither exit moves money wrongly.** The invoice keeps its debt, and the books are untouched. The harm is a payment taken and known nowhere in the system. Today's live code is worse, so this doesn't block. But the release must be able to find these transactions (N2).

**R5-RC4-1 (b), "in-flight 2001 kept": safe.**
- For PENDING/PROCESSING, the presenter keeps `responseCode "2001"` only with the approved state stripped. `rawResponse` becomes `null` when it carries SUCCESS/APPROVED (top-level, `params` or `mapped`), and `responseMsg` becomes "Payment not recorded yet".
- The old web's success rule needs `2001` **and** an approved state, so it can't fire. The new web ignores the code.
- REFUNDED keeping `2001/APPROVED` is true history. The new web doesn't read it as paid.
- So condition 3(a) holds for every client, the unfixed live web included.

### 2. The RC4 web change

- **Both repos carry the same change.** `fr-skyproperty` `1848576` (on the served `72fd83c`) and `sukaan-web` `c6d0c04` have identical `+`/`−` lines in all three files. `lib/waafipay-errors.ts` and `WaafiPayPayDialog.tsx` are the only importers in both.
- **The success rule.** `isWaafiPaymentSuccessful` is now `status === "COMPLETED"`. The dialog's PROCESSING shortcut is gone, and the poll no longer promotes the status on a provider answer.
- **`AMOUNT_REFUSED`** is resolved first and is terminal. It stops polling (`refetchInterval`), shows "Payment not recorded", offers Close only, and hides the stored provider message.
- **Safe against the live API (`C:\dev\sukaan-wt\live-api`, `dd51458`).** The live enum has no `AMOUNT_REFUSED`, so that half does nothing there. Every live path that records a payment writes `status: COMPLETED`: finalize's normal end, its existing-payment branch, and the synchronous answer. The live status endpoint finalizes a stored success before it returns. So in the normal flow the new rule shows success exactly when a payment exists.
- **One false negative on live, and harmless.** Live finalize isn't transactional. If it throws after creating the payment, and the stored answer is the webhook's `{webhook, mapped}` shape, the stale auto-fail can label a recorded payment FAILED. The new dialog then says "failed" and offers a retry. That retry can take only what the invoice still owes, and a PAID invoice refuses it. So there is no double charge beyond the balance. The old dialog said "paid" there, by luck.
- **What the live web still can't fix.** Live's synchronous answer returns COMPLETED whatever finalize did (F-W1). The web trusts it until this candidate's API ships. That is the API's half, and the candidate fixes it.

### 3. The Q4-5 probe (C5/A-3 condition 1)

- **`tier2-rel\…\q45-probe.compare.txt`** (`ac957a7` against `5a4507e`) and **`restack-q45-probe.compare.txt`** (`1ac88ff` against `59df16b`): both are **31/32**. The only differing file is `05-alarms/posting-failures.json`, with one added row:
  ```
  WAAFI_OVERPAYMENT / OVERPAYMENT / WAAFI_PAY_TRANSACTION / INV-00000d67-m8e9j1c0
  "WaafiPay took 565.40 for INV-25-000002, which owed 465.40. The payment was recorded with the excess 100.00 on rent. …"
  ```
  The raw `diff -r` of each output pair, without the compare tool's masks, is that one 7-line insertion and nothing else. The candidate file's hash, `ff9fa5d2…`, is the same in both. The arithmetic holds: 565.40 − 465.40 = 100.00.
- **The probe** (`9d5461e1…`, the same in `tier2-rel` and `tier2`) drives the real handlers: pay-waafi, then a 100 cash payment, then the signed authorization webhook at the transaction's own amount. It reads no `PostingFailure` and changes no code. Its effects are the same on both sides of each compare. Under the probe, Nimco's owner ledger gains rent 100 − fee 12 and rent 500 − fee 60, so the 100 excess sits in Owner Funds Payable, a liability, as Q4-5 decided. It is not income.
- **My re-run of the tip under the probe** (`lr-rc-tip-q45probe`) is **32/32 identical** to the builder's `rc-tip-q45probe`, by the compare tool and by `diff -r`.

### 4. The candidate's gates

| Re-run (mine) | Compared with | Result |
|---|---|---|
| `lr-rc-tip` (`352e869`, no hook), exit 0 | builder's `rc-move` (tree of `352e869`) and `rc-rc4-3` | **31/31 identical**; `diff -r` empty for both |
| `lr-rc-tip` | builder's `rc-parent` (`fd7d692`) | **30/31**: one line, W09 `responseCode "2001"` → `null`, `waafipay-m1-probes.json:116` |
| `lr-rc-tip` | **my own** `lr-a1-tip` (`60e6e24`, previous review) | **30/31**: the same single line. C5, the release checks, RC4-1, RC4-2 and the move change nothing on the demo |
| `lr-rc-tip-q45probe` | builder's `rc-tip-q45probe` | **32/32 identical** |

**The cumulative delta against `t2-base`.** `diff -rq t2-base lr-rc-tip` lists the same **24 files** as `diff -rq t2-base lr-a1-tip`. Apart from `waafipay-m1-probes.json`, every candidate file is byte-identical to my `60e6e24` run. The previous review traced that run, commit by commit, to the reviewed M4, M1, M1-r2, M3, M2, M9, RC1 and RC3 deltas. So the cumulative delta is that reviewed chain plus RC4's one line. No file is unaccounted for. Spot checks:
- **`owner-fadumo-ledger.json` (+73.60)** is W10's 80 (RCP-2025-00112): rent 80 credited to the Owner, fee 6.40 debited.
- **`trial-balance-2025-03-31.json`**:
  - EVC Plus Dr +80, Tenant Receivable −80;
  - 2110 Uncollected Owner Rent −80, 2100 Owner Funds Payable +73.60, 4100 Service Fee Income +6.40;
  - `balanced: true`, `difference: 0`, grand totals **111,002.60 both sides**.

  Owner rent stays a liability, and only the fee is income.

**The architecture test was not re-run.** That needs a throwaway worktree with its own `node_modules`, and the brief forbids junctions. Instead:
- I read `352e869`. It is a pure rename plus 5 path lines. `src/services/financial/gateway-overpayment-survey.ts` now imports only `mongodb` and `./charges`, and no allowlist, register, snapshot or map file changed.
- The builder's logs show 54/55 at `e7e2546` (the survey crossing) and 55/55 at the move. Both runs used the two known register lines (`PostingFailure`, `DocumentNumberCounter`), which still have to land when the branches meet (Summary).

### 5. The condition ledger

| # | Condition (source) | Status | Evidence or what remains |
|---|---|---|---|
| F1 | M2: a typed receipt number is refused against every receipt, in the transaction, with the 409 tests (first review) | **CLOSED** | RC1 `aea985d` (patch-id = reviewed) on the stack |
| F2 | M1: late approval only off the unsigned callback (first review) | **CLOSED** | RC2, folded into M1-r2; `rc2` 6/6 at the tip |
| F3 | `indexes-up` refuses a cutoff later than now (first review) | **CLOSED** | RC3 `60e6e24`, plus Q4-6 and the T = W edge |
| F4 | M1: a durable record of a refused approval (first review) | **CLOSED** | `WAAFI_APPROVAL_REFUSED` rows; W09's row in the golden master |
| F5 | M4: a unit test for `WAAFI_RECONCILE_FINALIZE` (first review) | **CLOSED** | `60bf592`; 3/3 at the tip; the mutation was repeated on r2 |
| F6 | The M1 trial-balance sentence (first review) | **CLOSED** | Corrected at §M1 (line 204) with the original wording stated; 111,002.60 re-verified on my tip run |
| C1 | Q4-5 probe: exactly one added `WAAFI_OVERPAYMENT` row (C5/A-3) | **CLOSED** | §3 above |
| C2 | Items 1 and 2 ship with C5 (C5/A-3) | **CLOSED** | All three are on the one stack: C5 `4c6e1fd`, Q4-3 `7ecd0b2`, Q4-5 `90d164a`. **The stack ships as a whole.** A partial revert must go top-down past C5 |
| C3 | R5-A2-1's remedy text qualified (C5/A-3) | **CLOSED** | `## R5-A2-1a`. Its operator-facing twin is N1 |
| C4 | R5-A2-2: the read-only count per Company before release (C5/A-3) | **AT-RELEASE** | The tool is `scripts/gateway-overpayment-survey.ts` (now pm). Run it on production; record `OVER_TOTAL` and `RENT_OVER_WITHIN_TOTAL` per Company in the release record |
| C5 | Floor-survey explanations accepted by the human; the sha256 and the explained rows in the release record (C5/A-3) | **AT-RELEASE** | `counter-floor-survey` must exit 0. The human, not the operator, accepts each explanation |
| C6 | `RELEASE_WINDOW_START` written into plan §7.1 before the window opens (C5/A-3) | **AT-RELEASE** | The blank is in `BASELINE-CUTOVER-plan.md` §7 item 1. `indexes-up` enforces T = W (`e060552`) |
| R1 | Every status write leaving PENDING/PROCESSING is a CAS, with the stale-read tests (M1 re-cut) | **CLOSED** | §1 |
| R2 | A signed amount refusal binds whatever the status (M1 re-cut) | **CLOSED** | §1, R5-A1-5a |
| R3a | API: a refused approval is never returned as paid (M1 re-cut) | **CLOSED** | §1, R5-RC4-1 (b) |
| R3b | Web: the live web app treats `AMOUNT_REFUSED` as terminal and only COMPLETED as success (M1 re-cut) | **AT-RELEASE** | The code is closed (`1848576`, `c6d0c04`), and it is safe to deploy ahead of the API. **The web build that is live at the cutover must carry it** |
| R4 | The operator procedure for `WAAFI_APPROVAL_REFUSED` rows in the runbook (M1 re-cut) | **CLOSED** | `DROPLET-RUNBOOK.md` "After the Tier 2 release …: refused WaafiPay approvals" (T2.1–T2.6), written. Running it weekly is post-release |
| R5 | Re-stack C5 and the release checks onto r2, with the ledger's re-review (M1 re-cut) | **CLOSED** | This review: C5 and the Q4-5 probe deltas hold on r2; the stack and the move are reviewed |
| R6 | Condition 6 carried (M1 re-cut) | **CLOSED** | = F6 |
| **N1** | **new:** the `WAAFI_OVERPAYMENT` row tells staff "Refund the excess to the tenant or settle it". The only in-system refund is the partial WaafiPay refund, known-bugs row 11, which moves Owner rent into Company Other Income. That breaks "owner rent is a liability, not income" | **AT-RELEASE** | Before release, the runbook needs a procedure for `WAAFI_OVERPAYMENT` rows: find them, and **never clear them with the in-system partial refund until Phase 1** (R5-A2-1a). Settle outside the system, or leave them listed. No UI reads `PostingFailure`, so the runbook is the only reader. Recommended: correct the message too. Under the probe, that moves only this row's `errorMessage` |
| **N2** | **new:** an approval that is stored and not recorded can be ended with no record and no alarm, by cancel or by the stale auto-fail after a webhook overwrite (§1) | **AT-RELEASE** | Add a read-only query to the weekly T2 procedure: `WaafiPayTransaction` with no `financialPaymentId` whose stored answer is an approval (top-level `responseCode "2001"` with `params.state` SUCCESS/APPROVED, or `rawResponse.mapped.params.state` SUCCESS/APPROVED), whatever the status. Each hit is handled like a refused approval: ask WaafiPay, then record it by hand. Code fix, recommended for the next unit: cancel and the stale branch finalize-or-alarm on a stored approval of either shape, and the synchronous path raises the alarm when finalize throws |

**Recommendations, not conditions:**
- **R1 (carried):** a real-mongod interleave test for R5-A1-6.
- **R-RC-1:** finalize's existing-payment branch (`:942`) finds a REFUNDED payment (refunds keep `isDeleted: false`). It then writes COMPLETED over a REFUNDED transaction, on any approved answer, the unsigned legacy callback included. No money moves: `refundWaafiPayPayment` checks `payment.status` before calling the provider. But the record lies, and the web would show "paid". This is pre-existing and also live. Condition the write on the payment not being REFUNDED, and the transaction not being REFUNDED.
- **R-RC-2:** the signed webhook's pre-finalize write (`:1714`) and the legacy callback (`WaafiPayWebhookController.ts:112`) still overwrite `rawResponse`/`responseMsg` on COMPLETED, REFUNDED and `AMOUNT_REFUSED` rows. That is R2's evidence-editing on two more paths. The append-only rows and the presenter contain the damage. Give them the same status guard.
- **The `[WAAFI_OVERPAYMENT]` log line** is still written before the payment's transaction commits (as the re-stack noted). Only the row counts.

### Overall verdict: **RELEASABLE once the AT-RELEASE steps are done**

**No condition is OPEN.** The candidate `352e869` changes the golden master by exactly its reviewed deltas, and I reproduced that on my own mongod. Every code condition from the three earlier reviews is closed. Nothing in it breaks a non-negotiable:
- Owner rent and the overpayment excess stay liabilities, and only fees are income.
- e380 balances, and the trial balance closes at 111,002.60.
- Nothing is deleted (M9). Refusals and alarms are append-only rows.

**The AT-RELEASE steps, all before the window opens unless stated:**
1. **C4:** run the gateway overpayment survey on production and record it.
2. **C5:** the floor survey exits 0, with the human's acceptance of each explanation recorded.
3. **C6:** write `RELEASE_WINDOW_START` into plan §7.1, and use that same instant for `UNIQUENESS_CUTOFF`.
4. **R3b:** deploy `fix/waafipay-refused-not-paid-served` (`1848576`) to the live web. It is safe before the API.
5. **N1:** add the `WAAFI_OVERPAYMENT` runbook procedure: no in-system partial refund until Phase 1.
6. **N2:** add the stored-but-unrecorded approval query to the weekly T2 procedure.
7. **Ship the stack as a whole** (C2), with the two architecture register lines when the branches meet.

## RC5: unrecorded approvals alarm, overpayment message (brief 6)

**Why.** These are the ledger's two new conditions from "Ledger review: release candidate (brief 6)". **N2:** a stored approval that isn't recorded could be ended by cancel, or by the stale auto-fail after a webhook overwrite, with no record and no alarm (verdict 2, F-W2). **N1:** the `WAAFI_OVERPAYMENT` row told staff to "Refund the excess to the tenant". The in-system partial refund moves the Owner's rent into Company Other Income (known-bugs row 11).

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27137`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rc5`, database `gm_rc5`. The vitest mongod cases ran on it too (`TIER2_INDEX_TEST_URL`).
- Worktree `C:\dev\sukaan-wt\tier2-rc5`, with its own `npm ci` and `prisma generate`. No junction, and no throwaway worktree.
- `t2-seed` was copied from `tier2\golden-master-out`. The Q4-5 probe was copied from `tier2\scripts\golden-master\faults\` (sha256 `9d5461e1…`, the hash the ledger reviewed) and left untracked.
- Every run is `--from-seed golden-master-out/t2-seed`. Compares use `GM_DIFF_LINES=100000`.
- Outputs, compares and logs are in `tier2-rc5\golden-master-out\rc5-*`, gitignored.
- The mongod is stopped: `status` reports it not running, and nothing listens on 27137.
- **The parent was reproduced first.** `rc5-parent` (`352e869`) is byte-identical (`diff -r` empty) to the ledger's `lr-rc-tip`. `rc5-parent-q45probe` is byte-identical to `lr-rc-tip-q45probe`.

### Branch and commits (`sukaan-api`, pushed with `-u`; nothing merged, nothing force-pushed)

`spike/tier2-rc5-unrecorded-approval-alarm`, from `352e869` (the release candidate). **Tip `603dded`.** `spike/tier2-release-candidate` is unmoved at `352e869`.

| Commit | What | Red first | Full vitest (mongod cases on) | Typecheck, golden-master typecheck | Golden master against its parent: no hook / Q4-5 probe |
|---|---|---|---|---|---|
| (base) `352e869` | the release candidate | | 81 / 851 (candidate) | clean | = ledger's `lr-rc-tip` / `lr-rc-tip-q45probe` |
| `41c904e` | RC5-1 (N2) | new `waafi-unrecorded-approval.rc5.test.ts`: **11 failed, 5 passed** (the 5 controls) on `352e869` code | 82 files, 867 passed | clean | **31/31** / **32/32**, `diff -r` empty for both |
| **`603dded`** | RC5-2 (N1) | `waafi-overpayment.q45.test.ts` with the new text: **1 failed, 3 passed** on `41c904e` code | 82 / 867 | clean | **31/31** / **31/32, one line** (below) |

### RC5-1 (N2): a paid approval never ends with nothing recorded and no alarm

**What changed** (`waafi-invoice-payment.service.ts`, `posting-failure.service.ts`, `WaafiPayWebhookController.ts`):
- **A new append-only operation, `WAAFI_APPROVED_NOT_RECORDED`,** written through `raisePostingFailure` like the other alarms. sourceType is `WAAFI_PAY_TRANSACTION`, and sourceId is the referenceId. It has two errorNames:
  - `FINALIZE_FAILED`. `finalizeWaafiApprovalOrAlarm` wraps finalize on the three paths that answer their caller with the error: the synchronous pay call (both of its finalize calls), the signed webhook, and the legacy callback. If finalize throws after an approval, it writes the row and rethrows. Every response, status code and swallow is as before. Reconcile keeps its own M4 row, `WAAFI_RECONCILE_FINALIZE`. Poll doesn't alarm, because the dialog polls every few seconds and the first failure has already raised the row.
  - `CANCEL_REFUSED`. See the next point.
- **Cancel refuses to end a transaction whose stored answer is an approval (R5-RC5-1, option (a)).** It answers 200 `{referenceId, status}` with the in-flight status, the same shape it already returns for a row that is no longer in flight. It writes the `CANCEL_REFUSED` row.
- **Reconcile and poll recognise both stored shapes** (`storedWaafiApproval`):
  - top-level `{responseCode "2001", params.state SUCCESS/APPROVED}`: the purchase answer, or the legacy callback;
  - the signed webhook's `{webhook, mapped}`.

  So they finalize first, and the stale branch never ends an approval. The refusal evidence `{webhook, refused}` is never read as an approval, and it is tested.
- **A correction to the ledger's text.** The stale auto-fail writes code 5309, which `resolveFailedWaafiStatus` maps to **CANCELLED**, not FAILED. A declined webhook (5310) also ends as CANCELLED. The tests assert the real statuses.

**Tests** (`waafi-unrecorded-approval.rc5.test.ts`, 16 tests, through the real admin and tenant controllers and the signed and legacy handlers):
- **The synchronous finalize throws:** the call answers 500, nothing is recorded, the row stays PROCESSING, and one `FINALIZE_FAILED` row names the injected fault.
- **The signed webhook throws, and so does the legacy callback:** one row each, and the signed row keeps its `{webhook, mapped}` shape.
- **Admin and tenant cancel, for each stored shape:** the row stays PROCESSING, one `CANCEL_REFUSED` row is written, and a reconcile then records the payment once.
- **A stale `{webhook, mapped}` row:** reconcile and poll record it. If finalize keeps throwing, the row stays PROCESSING and gets one `WAAFI_RECONCILE_FINALIZE` row per attempt.
- **The ledger's case (ii), end to end:** a signed approval whose finalize throws, a stale reconcile, then the fault clears. The row is never ended, and the payment is recorded once.
- **Controls:** no fault, so no alarm. A row waiting for approval (2001/PENDING) is still cancelled. A stale row with no approval is still ended with 5309. A declined webhook raises no alarm.

**Golden master: 31/31 and 32/32 identical.** The demo has no finalize that throws after an approval, and no cancel or stale row holding one. The Q4-5 probe's signed webhook goes through the new wrapper and succeeds, so it writes nothing new.

**Two side effects, recorded rather than fixed:**
- **The web's "Cancel & try again"** (`WaafiPayPayDialog.tsx` `cancelMutation.onSuccess`) ignores the cancel's returned status and starts a new pay attempt straight away. That attempt runs reconcile first, so it records the stored approval, or it alarms and gets a 409 "already in progress".
- **A pre-existing gap that RC5 makes reachable.** `initiateInvoiceWaafiPayment` reads the Invoice before it calls `reconcileInFlightWaafiTransactions`, then sizes the new charge as `min(amount, invoice.balance)` from that earlier read.
  - If reconcile has just recorded the stored approval, the new attempt still asks for the old balance. The customer is charged again, and that is recorded as an overpayment with its `WAAFI_OVERPAYMENT` row.
  - At `352e869` the same click also charged the old balance, and the first payment was never recorded and never alarmed. So RC5 is strictly better. But the second charge is still possible.
  - **The fix is to re-read the Invoice after reconcile.** It isn't built here, because it is outside this brief and it changes when the pay call refuses. I recommend it as the next unit, for the ledger to judge.

### RC5-2 (N1): the overpayment message

**What changed.**
- The `WAAFI_OVERPAYMENT` row now ends: "Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1."
- The `[WAAFI_OVERPAYMENT]` log line now ends "; settle the excess outside the system", instead of "; refund the excess".
- The comments on `recordOverpayment`, the overpay log, and the operation's doc in `posting-failure.service.ts` say the same.
- There is no logic change.

**Where the message appears in golden-master outputs.** It appears only under the Q4-5 probe, in `05-alarms/posting-failures.json`. The demo never overpays, so the no-hook run is 31/31. The log line is in the run log, `rc5-n1-q45probe.log`, and not in any output file.

**The delta under the probe (`rc5-n1-q45probe-vs-parent`): 31/32. Every changed line:**
```
=== 05-alarms/posting-failures.json ===   (line 10, the WAAFI_OVERPAYMENT row for INV-00000d67-m8e9j1c0)
-     "errorMessage": "WaafiPay took 565.40 for INV-25-000002, which owed 465.40. The payment was recorded with the excess 100.00 on rent. Refund the excess to the tenant or settle it.",
+     "errorMessage": "WaafiPay took 565.40 for INV-25-000002, which owed 465.40. The payment was recorded with the excess 100.00 on rent. Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1.",
```
- **Why this is the fix, and not a regression:** only the instruction after the second sentence moved. The amounts (565.40, 465.40, 100.00), the invoice, the operation, the errorName, the source and the row count are unchanged.
- `diff -r` shows that one line and nothing else.
- **Cumulative, tip against `352e869`:** 31/31 with no hook, and 31/32 with the probe. It is the same single line.

### Not done, or left for the human

- **The runbook still quotes the old text.** `DROPLET-RUNBOOK.md:2009` says "The row's message ends 'Refund the excess to the tenant or settle it'. Don't follow the refund half of it", and the sample output at `:2083` shows the old text.
  - Once RC5 ships, rows carry the new text. Production has no old rows, because Q4-5 hasn't shipped.
  - I didn't edit the runbook (this brief allows appends only). The two lines need the new text.
  - The ledger's N2 weekly query can stay as it is. It also finds `CANCEL_REFUSED` and `FINALIZE_FAILED` cases by their stored approval, and adding `operation: "WAAFI_APPROVED_NOT_RECORDED"` to the T2 alarm query would list them directly.
- **The architecture test was not re-run.** That needs a throwaway worktree with its own `node_modules`. The change adds no import across areas: the controller already imported this service, and the service already imported `posting-failure.service`. The model, `PostingFailure`, is the same, and no allowlist, register or map file changed.
- **The ledger hasn't reviewed RC5.**
- The worktree is left on `603dded`, clean apart from the untracked probe.

## RC6: no second charge after a recorded approval (brief 6)

**Why.** This is "A possible second charge" from RC5. `initiateInvoiceWaafiPayment` read the Invoice before it called `reconcileInFlightWaafiTransactions`, then sized the new charge as `min(amount, invoice.balance)` from that earlier read. Since RC5, a cancel leaves a stored approval in flight. The web's "Cancel & try again" then starts a new attempt straight away, and that attempt's reconcile records the approval. The new charge was still for the old balance, so the customer was asked to pay a second time, and that was recorded as an overpayment.

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27137`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rc5`, database `gm_rc5`. The vitest mongod cases ran on it too (`TIER2_INDEX_TEST_URL`).
- Worktree `C:\dev\sukaan-wt\tier2-rc5`, with its own `node_modules`. No junction, and no throwaway worktree.
- Every run is `--from-seed golden-master-out/t2-seed`. Compares use `GM_DIFF_LINES=100000`.
- Outputs, compares and logs are in `tier2-rc5\golden-master-out\rc6-*`, gitignored.
- **The parent was run first,** on `603dded` code (the service file was checked out at `603dded` for the run). `rc6-base` is byte-identical (`diff -r` empty) to RC5's `rc5-n1`, and `rc6-base-q45probe` is byte-identical to `rc5-n1-q45probe`.
- The mongod is stopped: `status` reports it not running, and nothing listens on 27137.

### Branch and commit (`sukaan-api`, normal push; nothing merged, nothing force-pushed)

`spike/tier2-rc5-unrecorded-approval-alarm`, **tip `eda7092`**, on `603dded`.

| Commit | What | Red first | Full vitest (mongod cases on) | Typecheck, golden-master typecheck | Golden master against `603dded`: no hook / Q4-5 probe |
|---|---|---|---|---|---|
| **`eda7092`** | RC6 | new `waafi-second-charge.rc6.test.ts`: **4 failed, 3 passed** (the 3 controls) on `603dded` code | 83 files, 874 passed | clean | **31/31** / **32/32**, `diff -r` empty for both |

### What changed (`waafi-invoice-payment.service.ts`, `initiateInvoiceWaafiPayment` only)

- **After reconcile, the Invoice is read again,** with the same scope as the first read: id, `companyId`, `tenantId`, not deleted. The charge is sized from this second read, as `min(amount, balance)` or the whole balance.
- **If reconcile paid it in full, no charge is started.** The response is the existing "nothing owed" refusal: `WaafiPayInvoiceError("Invoice has no outstanding balance", "NO_BALANCE")`, so 400 `{success: false, error, code: "NO_BALANCE"}` from both the admin and tenant controllers. No transaction row is created and the provider isn't called.
- After that come the existing `INVOICE_CLOSED` and `INVOICE_NOT_FOUND` refusals, the same as on the first read. No new error code, message or shape.
- **The first read and its refusals are unchanged.** I chose re-reading over moving reconcile ahead of the read. Moving it would run reconcile for an invoice id before the code has checked that the caller's Company and Tenant may pay it.
- **The refusals after reconcile check what is owed first.** A reconcile that pays the Invoice in full usually also sets it to PAID. With this order, the customer gets "no outstanding balance" rather than "cannot accept payments". On the first read, the order is as before.
- No change to the controllers, finalize, reconcile, cancel, poll or the webhooks. No new import.

### Tests (`waafi-second-charge.rc6.test.ts`, 7 tests, through the real admin and tenant controllers)

- **"Cancel & try again" after a full approval (300 of 300):** the admin cancel is refused (RC5), and the retry records the stored approval. It answers 400 `NO_BALANCE` with no provider call, so there is one payment, one transaction (COMPLETED) and a balance of 0. **On `603dded`, the provider was asked for 300 again.**
- **A full approval in the signed webhook's `{webhook, mapped}` shape, retried from the tenant portal:** `NO_BALANCE`, no provider call. On `603dded` the provider was again asked for 300.
- **A partial approval (100 of 300), then a retry for the whole balance:** the charge is 200, not 300. On `603dded` it was 300, which would have overpaid by 100.
- **A partial approval, then a retry asking for 250:** capped at 200. On `603dded` it was 250.
- **Controls, which pass on both versions:** with nothing stored, the charge is 300. A smaller request (50) is charged as asked. An Invoice that owed nothing before reconcile is refused `NO_BALANCE` as before.

### Golden master: 31/31 and 32/32 identical, against `603dded`

There is no changed line to explain. `diff -r` is empty for both pairs:
- **No hook (`rc6-vs-603dded`):** in the demo, no pay call has a stored approval for reconcile to record. The second read therefore returns the same balance as the first, and every charge amount is the same.
- **Q4-5 probe (`rc6-q45probe-vs-603dded`):** the probe's pay call (Q45a) is the first WaafiPay attempt on its Invoice, so its reconcile has nothing to record. Its overpayment comes from the cash recorded *after* that call (Q45b), before the webhook (Q45c). RC6 doesn't touch that path, and its `WAAFI_OVERPAYMENT` row is unchanged.
- A Tier 2 fix normally changes the golden master (ADR-048). This one can't, because neither the seed nor the probe reaches the condition. The new test is the evidence of the fix. A golden-master probe for "Cancel & try again" would need a new uncommitted hook, which wasn't asked for.

### Not done, or left for the human

- **A narrower window remains, and it is the Q4-5 case.** The second read and the provider call aren't one atomic step. A cash payment, or an approval that lands between them, still produces an overpayment. That is recorded with its `WAAFI_OVERPAYMENT` row and handled by runbook T3. RC6 closes the window that our own code opened, where the approval was recorded in the same call.
- **The web.** `WaafiPayPayDialog.tsx` will now get a 400 `NO_BALANCE` after "Cancel & try again" when the earlier approval paid the Invoice in full. I haven't checked what the dialog shows for that code (no web repo in this run). The message is the existing "Invoice has no outstanding balance".
- **The architecture test was not re-run.** That needs a throwaway worktree with its own `node_modules`. The change adds no import, model or file outside the test.
- **The runbook's T3 note on the old overpayment text** (RC5 "Not done") is unchanged by RC6.
- **The ledger hasn't reviewed RC5 or RC6.**
- The worktree is left on `eda7092`, clean apart from the untracked probe.

## Ledger review: RC5 and RC6 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't build any of this. I judged it from the code (`git diff 352e869 eda7092`: three source files, three test files), my own re-runs and my own red-first checks, not from the write-ups. Nothing was committed, pushed or edited in `sukaan-api`.
**Runs:** my own mongod, `GM_MONGO_PORT=27138`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger5`, database `gm_ledger5`. `npx prisma generate` was run first, at `eda7092`. Both runs are `--from-seed golden-master-out/t2-seed`, and the compares use `GM_DIFF_LINES=100000`. The Q4-5 probe in the worktree has sha256 `9d5461e1…`, the same file I reviewed before. No throwaway worktree and no junction was used. The mongod is stopped: `status` reports it not running, and nothing listens on 27138 (one `TIME_WAIT` only). The worktree `C:\dev\sukaan-wt\tier2-rc5` is on `eda7092`, clean apart from the untracked probe. My outputs `golden-master-out/lr5-tip*`, with their logs and compares, are gitignored and left there as evidence.

### Verdicts

| Item | Verdict | One-line reason |
|---|---|---|
| RC5-1 (N2) | **ACCEPTED** | Every path that stores an approval and fails to record it now writes an append-only row. Cancel and the stale branch never end a stored approval of either shape. The rethrow is safe, and the row is written outside the rolled-back transaction |
| RC5-1, cancel refusal (R5-RC5-1 (a)) | **ACCEPTED** | The money stays recoverable by code, and no second charge can start. The customer's UI dead-ends, which is correct: they have paid. There is no permanent strand, because every cause of a repeated finalize failure can be fixed, and fixing it lets reconcile record the payment |
| RC5-2 (N1) | **ACCEPTED** | Exactly one output line changes, and only under the probe. I reproduced it raw |
| RC6 | **ACCEPTED** | The charge is sized from the post-reconcile Invoice on the only sizing line. The scope is identical, the refusal is truthful, and no double-charge or lost-payment path is added |
| Gates at `eda7092` | **REPRODUCED** | No hook: **31/31**, `diff -r` empty against `lr-rc-tip`. Probe: **31/32**, one line against `lr-rc-tip-q45probe`. Both are byte-identical to the builder's `rc6` and `rc6-q45probe` |
| ADR-048 evidence for RC5-1 and RC6 | **INSUFFICIENT: probe P1 needed** | All the evidence for both fixes runs on fake-prisma, and no golden-master scenario reaches the case. M4 (fault hook) and Q4-5 (C1) set the precedent: a probe on the real harness |
| **N1** | **CLOSED** | Code: the message no longer points to the in-system refund. Runbook: T3 reads both texts and forbids every in-system refund path |
| **N2** | **CLOSED** | Code: RC5-1. Runbook: T4's weekly stored-approval query exists, and it sends in-flight rows to A6 ("don't record") |

### 1. RC5-1 (N2)

**Can a paid approval still end with nothing recorded and no alarm?** Each way an approval gets stored, at `eda7092`:

| Where the approval is stored | If finalize throws | Later exits |
|---|---|---|
| Synchronous answer (`:1436`, PROCESSING) | `FINALIZE_FAILED` row, 500 as before | Cancel: refused, plus a `CANCEL_REFUSED` row. Stale: reconcile and poll finalize first, so the stale branch never ends it. Reconcile raises `WAAFI_RECONCILE_FINALIZE` on each failure |
| Signed webhook (`:1857`, `{webhook, mapped}`) | `FINALIZE_FAILED` row | The same. `storedWaafiApproval` reads `mapped`, which closes the ledger's case (ii) |
| Legacy callback (`WaafiPayWebhookController.ts:112`) | `FINALIZE_FAILED` row | The same |
| A synchronous answer that lost the CAS (`:1454`) | `FINALIZE_FAILED` if finalize throws. Usually finalize *refuses* instead, and the `LATE_APPROVAL_UNVERIFIED` row is written | Already ended. T4 lists it by its stored shape |

What remains is narrower than N2. A trace exists in each case, but in one case nobody reads it:
- **A process crash between storing the approval and finalize finishing.** There is no row. But the transaction stays in flight with its approval, so cancel, reconcile and poll treat it correctly, and T4 lists it (A5, then A6). **Covered.**
- **A later non-approval answer overwrites the stored approval on an in-flight row.** The unsigned legacy callback with a failure code is the one that matters. `:112` replaces `rawResponse`, and finalize's failure branch then CAS-ends the row. The `FINALIZE_FAILED` row from the first failure survives, but **no runbook query reads `WAAFI_APPROVED_NOT_RECORDED`** (the runbook reads only `WAAFI_APPROVAL_REFUSED` and `WAAFI_OVERPAYMENT`). T4 says plainly that it can miss this case. This is pre-existing, and it is R-RC-2's evidence-editing reaching in-flight rows. See N3 and R-RC5-1.

**Can the cancel refusal strand a customer?** No money is stranded. The UI dead-ends, and that is the right outcome:
- **The web flow** (`WaafiPayPayDialog.tsx`, the same in `c6d0c04` and `1848576`). "Cancel & try again" gets 200 PROCESSING, ignores the status, and calls pay-waafi again. Reconcile then either records the approval (RC6 then answers 400 `NO_BALANCE`, or charges only what is still owed), or fails and answers 409. On a 409 the dialog shows the same Close / Cancel & try again / Wait for approval choice, and "Wait for approval" polls a status endpoint that answers 500 while finalize keeps failing. The customer can't pay twice, which is correct, because they have paid.
- **In flight for ever?** Only while finalize fails *every* time. For an in-flight row, finalize never refuses; it records or it throws. The repeatable throws come from causes that can be fixed:
  - `INVOICE_NOT_FOUND` (soft-deleted): restore it from the recycle bin;
  - `resolveWaafiPayAccountId` (the WaafiPay account isn't configured): configure it;
  - a books or database fault: fix the fault.

  Fixing the cause lets the next reconcile or poll record the payment exactly once, because the unique `gatewayReference` index and the in-transaction re-check stop a second. Under option (b), the row would have left PENDING/PROCESSING, and only a signed webhook could have recorded it. (a) is the safer choice.
- **What the block costs.** Only WaafiPay attempts on that one Invoice are blocked (409). Cash can still be recorded. If it is, the later finalize records the approval as an overpayment and writes its `WAAFI_OVERPAYMENT` row (T3). That is alarmed, not silent.
- **The alarm's own text** says "Check it is recorded, or record it by hand". For an in-flight row, recording by hand creates a second payment when reconcile later succeeds. T4's A6 says exactly that ("don't record"), but nothing ties this row's text to A6. See N3.
- **Alarm volume.** Each "Cancel & try again" click writes a `CANCEL_REFUSED` row, plus one `WAAFI_RECONCILE_FINALIZE` row while the fault lasts. The rows are append-only and repeat; they aren't wrong.

**Is `finalizeWaafiApprovalOrAlarm`'s rethrow safe?** Yes.
- It rethrows the same error object, after `await`ing the row, so every caller's catch and answer is unchanged. The legacy and signed handlers still swallow non-`NOT_FOUND` `WaafiPayInvoiceError`s, and the synchronous call still answers 500.
- `raisePostingFailure` never throws (`posting-failure.service.ts:94-109`), so it can't mask the original error.
- **Outside the failed transaction.** No `db` is passed, so the row goes through the global `prisma` client. The wrapper's catch runs only after `withCashAndBankTransaction` has aborted. No caller of finalize is inside an outer transaction.
- **Can the alarm be false (a payment recorded, but the row says not)?** Only from code after commit that can throw:
  - `afterPaymentCommitted` and `recordOverpayment` never throw;
  - the P2002-winner `update` (`:1202`) can throw after a payment exists. Then the row says "could not be recorded" while it was. T4 shows `payment recorded by the system (by reference): YES` (A0), and the text says "if it is still unrecorded". This is harmless.
- It alarms only when `isPaymentSuccessful(waafiResponse)`. A declined or failure answer that throws raises nothing new, which is correct, because no money was taken.

**Do reconcile and poll recognise both shapes without misreading the refusal?** Yes.
- `storedWaafiApproval` returns null for `{webhook, refused}` before anything else (`r.refused`). That shape is written only together with `AMOUNT_REFUSED` (`:1823`, `:1843`), which is never in flight, so this is belt and braces.
- The top-level shape uses `isPaymentSuccessful` (`responseCode "2001"` and a completed state). The webhook shape checks `mapped` the same way. This is the same test as T4's `shape()`.
- Finalize then gets `mapped`, not the wrapper, which is what the normal signed path already passes it. So the COMPLETED row's stored evidence is the same as on the normal path. `waafiRequestId` keeps the webhook's `transaction_id`, from the pre-finalize write.
- **The builder's correction is right.** `resolveFailedWaafiStatus("5309")` is CANCELLED (`waafipay.service.ts:424`), not FAILED as I wrote in N2. A decline (5310) also ends CANCELLED.

**Red first, by me.** I put `352e869`'s three source files under the RC5 test: **11 failed, 5 passed**. I put `603dded`'s service under the RC6 test: **4 failed, 3 passed**. Both were restored with `git checkout -- src`, and the worktree is clean. At the tip, the 12 WaafiPay, C5 and survey suites pass **110/110** (the survey's 3 mongod cases were skipped, because no URL was set).

### 2. RC5-2 (N1)

- **The text.** The row now ends "Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1." Nothing else in the row moves. The amounts, invoice, operation, errorName, source and row count are as before. The log tag line changed too, but it is in no output file.
- **Only that line changes.** No hook: **31/31**, `diff -r` empty. Probe: **31/32**. The only differing file is `05-alarms/posting-failures.json`, line 10, the `WAAFI_OVERPAYMENT` row for `INV-00000d67-m8e9j1c0`. I confirmed that by the compare tool and by raw `diff -r` against my own `352e869` run.
- **"Hold it as credit" is the one weak phrase.** The system has no tenant credit. Applying the excess to a later invoice by manual payment would record the same cash twice. The only reader is T3, which says so in bold (`DROPLET-RUNBOOK.md:2013-2019`). So it is contained. The wording should lose that phrase when Phase 1 touches it (recommendation).
- **The builder's "runbook still quotes the old text" is stale.** T3 now quotes both endings (`:2009-2011`, `:2100`), and its regex is anchored on the shared sentence.

### 3. RC6

- **Sized from the post-reconcile balance in every path?** Yes. `payAmount` (`:1363`) is the only line that sizes the charge, and it reads `current.balance`. The remaining uses of the first read are `invoice.invoiceNumber` (the description, which never changes) and `allowWaafiPay`, which was checked before reconcile and moves no money. Reconcile commits each finalize before it returns, and Prisma reads from the primary, so the second read sees what reconcile recorded.
- **Is 400 `NO_BALANCE` right when it is fully paid?** Yes.
  - It is truthful: the error is the existing one, with the same code, message, status (`statusCode = 400` default) and shape (ADR-018).
  - No row is created and the provider isn't called, so no money can move.
  - Checking the balance before `INVOICE_CLOSED` gives "no outstanding balance" for an Invoice that reconcile has just set to PAID. That is the better message.
  - **Web, not money:** the dialog's `onError` shows "Invoice has no outstanding balance" and doesn't invalidate queries, so the invoice list stays stale until a refresh. A later web change could treat `NO_BALANCE` after a retry as "already paid" and refresh (recommendation).
- **Same scope?** Yes. The `where` is identical to the first read: `id`, `companyId`, `tenantId`, `isDeleted: false`. Reconcile still runs only after the first read has authorised the caller.
- **A new double-charge or lost-payment path?** No.
  - The refusals after reconcile come after a payment may have been recorded. The payment is kept, and only the *new* attempt is refused.
  - The `blocking` check still follows the second read, so a reconcile that failed answers 409.
  - The window between the second read and the provider call can only be hit by cash recorded meanwhile, or by a signed late approval on an ended row. That is the Q4-5 class, alarmed by `WAAFI_OVERPAYMENT`.
  - Two concurrent initiates can both pass the `blocking` check. That is pre-existing and unchanged (concurrency goes with M2, H5).

### 4. Gates (mine)

| Re-run (mine, `eda7092`) | Compared with | Result |
|---|---|---|
| `lr5-tip`, no hook, exit 0 | my `lr-rc-tip` (`352e869`) | **31/31 identical**; `diff -r` empty |
| `lr5-tip-q45probe`, exit 0 | my `lr-rc-tip-q45probe` (`352e869`) | **31/32**; `diff -r` shows only `posting-failures.json:10`, N1's line |
| `lr5-tip` / `lr5-tip-q45probe` | builder's `rc6` / `rc6-q45probe` | `diff -r` empty for both |

Simulated provider calls: 6 with no hook and 7 with the probe, the same as at `352e869`. The trial balance and the owner ledgers are byte-identical, so owner rent stays a liability and only fees are income. The architecture test was not re-run, because it needs a throwaway worktree with `node_modules`. The diff adds no import across areas: the controller already imported this service, and the service already imported `posting-failure.service`.

### 5. The ADR-048 rule

**The tests are good evidence of the logic, but not enough under ADR-048 as this review has applied it.**
- Both RC5-1 and RC6 (not only RC6) are 31/31 and 32/32 identical. The reason is the same: no scenario has a finalize that throws after an approval.
- Both new test files run on **fake-prisma** (`waafi-unrecorded-approval.rc5.test.ts:29`, `waafi-second-charge.rc6.test.ts:21`). ADR-013 rejected fake-prisma as the gate. The claim that matters most rests on transaction rollback on a real replica set: a finalize that throws leaves no Payment, no receipt number, no cash and no journal, and the row stays PROCESSING with its approval.
- **The precedent.** When the seed couldn't reach a fix, this review required a harness probe. M4 had `invoice-posting-fault.ts`, and Q4-5 had the probe that became condition C1.

**Condition P1 (OPEN): an uncommitted RC5/RC6 probe**, as a `GM_BEFORE_EXERCISE` hook in the style of `invoice-posting-fault.ts` and `q45-overpayment-probe.ts`, run on `352e869` and on `eda7092` with the delta reviewed by the ledger. After every other write:
1. **(a)** pay-waafi on an Invoice with a balance B. The simulated provider answers approved, and the payment's books posting throws once.
2. **(b)** The admin cancels that referenceId.
3. **(c)** pay-waafi again with no amount ("Cancel & try again").

**Predicted at `352e869`:**
- (a) 500, and the row is PROCESSING with no alarm;
- (b) CANCELLED;
- (c) a second provider call for B, with no payment recorded;
- `posting-failures.json` is unchanged.

**Predicted at `eda7092`:**
- (a) 500, plus one `FINALIZE_FAILED` row;
- (b) 200 PROCESSING, plus one `CANCEL_REFUSED` row;
- (c) reconcile records B once (one receipt; EVC Dr B; rent less the fee to Owner Funds Payable and the fee to Service Fee Income, as on any WaafiPay rent payment), then 400 `NO_BALANCE`, with **one fewer** provider call;
- `balanced: true`.

Every changed file and line must be explained against this. A variant with a partial approval, which then charges only what is still owed, is welcome but not required.

### 6. The condition ledger, updated

| # | Condition (source) | Status | Evidence or what remains |
|---|---|---|---|
| **N1** | The `WAAFI_OVERPAYMENT` text sends staff to the in-system refund (release candidate) | **CLOSED** | Code: `603dded`, one line, reproduced (§2). Runbook: T3 reads both texts and forbids Refund WaafiPay, a merchant-side refund and Cancel payment (`DROPLET-RUNBOOK.md:2009-2019`) |
| **N2** | A stored, unrecorded approval can be ended with no record and no alarm (release candidate) | **CLOSED** | Code: `41c904e` (§1). Runbook: T4 `approved-check.js` lists both shapes at any status, and in-flight rows go to A6 ("don't record") (`:2160-2317`). The residual overwrite case is N3 |
| **N3** | **new:** the `WAAFI_APPROVED_NOT_RECORDED` rows have no reader, and their text says "record it by hand" | **AT-RELEASE** | Add to T4 a read-only list of `PostingFailure` rows with `operation: "WAAFI_APPROVED_NOT_RECORDED"`, each joined to its transaction. A row whose transaction is in flight goes to A6, and is **never recorded by hand** while it is in flight. A row whose transaction ended with no stored approval (the overwrite case) goes to "send me this block". Also update T4's "Why this exists" (`:2166`): from RC5, cancel and the time-out no longer end a stored approval, and earlier rows may still have been ended that way. Runbook only, no code |
| **P1** | **new:** the RC5/RC6 probe on the real harness (ADR-048, §5) | **OPEN** | Builder: write the hook and run both commits. Ledger: review the delta. **This blocks shipping `41c904e`..`eda7092`, not `352e869`** |
| C4, C5, C6, R3b | carried | **AT-RELEASE** | Unchanged from the release-candidate review |
| C2 | Ship the stack as a whole | **AT-RELEASE** | It now runs to `eda7092`. A partial revert goes top-down: RC6, then RC5-2, then RC5-1. RC6 without RC5-1 is harmless. RC5-1 without RC6 reopens the second-charge window that RC5-1 makes reachable, so **don't ship RC5-1 without RC6** |

**Recommendations, not conditions:**
- **R-RC5-1** (extends R-RC-2): the legacy callback must not overwrite `rawResponse` on, or end, an in-flight transaction whose stored answer is an approval. Signed answers only. This closes the overwrite case at its source.
- **R-RC5-2:** make the `CANCEL_REFUSED` and `FINALIZE_FAILED` text say "don't record by hand while it is in flight; reconcile records it once the cause is fixed".
- **R-RC5-3:** drop "or hold it as credit" from the overpayment text in Phase 1 (§2).
- **R-RC6-1 (web):** treat `NO_BALANCE` after "Cancel & try again" as "already paid", and refresh the invoice.
- R1, R-RC-1 and R-RC-2 are carried.

### Overall verdict

- **`352e869` alone** stays **RELEASABLE once the AT-RELEASE steps are done**. Its N1 and N2 AT-RELEASE steps are now met by T3 and T4.
- **`352e869` + RC5/RC6 (`eda7092`)** is **RELEASABLE once P1 is closed and N3 and the carried AT-RELEASE steps are done.** P1 is the only OPEN item.

Nothing in RC5 or RC6 breaks a non-negotiable:
- No money moves on a refusal.
- Owner rent and the overpayment excess stay liabilities, and only fees are income.
- The trial balance is byte-identical, and it closes.
- Alarms and refusals are append-only, and nothing is deleted or edited. Cancel now *declines* to edit a paid row, rather than ending it.

## P1 probe and alarm text (brief 6)

**Why.** These are the ledger's condition **P1** (OPEN) and recommendation **R-RC5-2** from "Ledger review: RC5 and RC6 (brief 6)". P1 asks for an uncommitted probe on the real harness for RC5-1 and RC6. R-RC5-2 asks that the `WAAFI_APPROVED_NOT_RECORDED` text stop saying "record it by hand".

**Runs.**
- My own `mongod`: `GM_MONGO_PORT=27137`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-rc5`, database `gm_rc5`. The vitest mongod cases ran on it too (`TIER2_INDEX_TEST_URL`). It is stopped: `status` reports it not running, and nothing listens on 27137 (`TIME_WAIT` only).
- Worktree `C:\dev\sukaan-wt\tier2-rc5`, with its own `node_modules`. No junction, and no throwaway worktree. `352e869` was checked out detached, with `npx prisma generate`, and the untracked probe stayed in place. The branch was then checked out again at its tip, with `prisma generate` again.
- Every run is `--from-seed golden-master-out/t2-seed`. Compares use `GM_DIFF_LINES=100000`. Outputs, logs and compares are in `tier2-rc5\golden-master-out\p1-*`, which is gitignored.
- The probe is `scripts/golden-master/faults/p1-unrecorded-approval-probe.ts`, left **untracked**, final sha256 `27d01555…`. The Q4-5 probe (`9d5461e1…`) is untouched.
- **The baselines were reproduced.** The no-hook runs I compare against are the builder's `rc5-parent` (`352e869`) and `rc6` (`eda7092`), and `rc6` is byte-identical to the ledger's `lr5-tip`.

### The probe

It is shaped like `q45-overpayment-probe.ts`: it is installed on the first owner-statement read, so it runs after every other write, it calls the real controllers, and it appends `06-probes/p1-unrecorded-approval-probe.json`. Its fault is shaped like M4's `invoice-posting-fault.ts`: one in-process export is replaced and fires once. The invoice is the first open March Invoice that WaafiPay has never touched: **INV-25-000002**, Bakara Plaza G01, 565.40 (rent 500, electricity 60.40, waste 5). It belongs to Owner Nimco, whose Service Fee is 60.
- **P1a.** `adminPayInvoiceWaafi` for B = 565.40. The simulated provider approves at once, and `rent-posting-plans.planPaymentJournal` throws **once**. It is armed just before P1a, so it fires inside finalize's `recordPaymentInBooks`, in the Payment's transaction.
- **P1b.** `adminCancelWaafiPayment` on that referenceId.
- **P1c.** `adminPayInvoiceWaafi` with **no amount** ("Cancel & try again"). The probe scripts the provider's reply from inside `initiatePurchase`, which still goes through the C5 network guard, and only if the app actually calls the provider. The reply is "waiting for the customer to approve". A run that makes no call therefore leaves no unused scripted reply. P1c's provider requests are recorded.
- The probe reads no `PostingFailure` row itself.

### v1 result (the probe as written), against the prediction

| Step | Predicted at `352e869` | **Observed at `352e869`** | Predicted at `eda7092` | **Observed at `eda7092`** |
|---|---|---|---|---|
| P1a | 500; row PROCESSING; no alarm | **500** "Failed to initiate payment"; fault fired 1; the row stays PROCESSING with no payment; **no alarm row** | 500 + one `FINALIZE_FAILED` | **500**, the same; fault fired 1; **one `FINALIZE_FAILED` row** |
| P1b | CANCELLED | **200 `CANCELLED`**, and the row is CANCELLED | 200 PROCESSING + one `CANCEL_REFUSED` | **200 `PROCESSING`**, the row stays PROCESSING; **one `CANCEL_REFUSED` row** |
| P1c | a second provider call for B; no payment | **DIFFERS: 500 "Failed to initiate payment", and no provider call.** `prisma.waafiPayTransaction.create` failed on `waafipay_transactions_referenceId_key` | reconcile records B once, then 400 `NO_BALANCE` | **400 `NO_BALANCE`** "Invoice has no outstanding balance"; reconcile recorded **one** payment, RCP-2025-00113 for 565.40; **no provider call** |
| Provider calls | | 7 (6 + P1a) | one fewer | 7 (6 + P1a). **"One fewer" isn't observable in v1**, because `352e869` made no second call either |
| Alarms | unchanged | **unchanged** against no-hook `352e869` (`p1-352e869-probe-vs-352e869-nohook`: only the probe file and the manifest's `waafipay_transactions 4 -> 5` differ) | `FINALIZE_FAILED`, `CANCEL_REFUSED` | **exactly those two rows** |
| Trial balance | | `balanced: true` | `balanced: true` | **`balanced: true`, `difference: 0`**, totals 111002.60 / 111002.60 (unchanged) |

**Why P1c differs at `352e869`: a harness artifact, not product behaviour.** `generateWaafiReferenceId` is `INV-<invoiceId last 8>-<Date.now() base 36>`. Under the frozen clock (C2), P1c's `Date.now()` equals P1a's, so the reference repeats (`INV-00000d67-m8e9j1c0`), and the unique index refuses the new row before any provider call. A real retry never falls in the same millisecond. At `eda7092`, RC6 refuses on `NO_BALANCE` *before* a reference is generated, so it doesn't hit the artifact. I report v1 as it ran, and I didn't change it. A re-run with the final probe file is byte-identical (`diff -r` empty) at both commits.

**What v1 proves on the real replica set at `352e869`:** WaafiPay took 565.40, and the books show nothing. The invoice still owes 565.40 and is OVERDUE. Cash, the owner ledger and the trial balance are byte-identical to a run with no probe at all, and **no alarm row exists**. The status endpoint shows the row as CANCELLED, with the presenter's text "Payment not recorded: the approval arrived after this attempt had ended. Staff will check with WaafiPay.", but nothing tells staff to check. That is N2, reproduced on the real harness.

### v2 (opt-in variant, `GM_P1_RETRY_TICK_MS=1`): the artifact removed

For P1c only, the variant moves `Date.now()` on by 1 ms, so the retry gets its own referenceId. The default (0) is v1, with byte-identical output: the `retryTickMs` field is written only when the variant is on. I added it **after** v1's result was recorded. It changes no step, reply or fault, only the clock of P1c.

| | `352e869` | `eda7092` |
|---|---|---|
| P1c | **200** "Payment initiated — tenant must approve on their phone"; **a second provider purchase request for 565.40** (`…m8e9j1c1`); a second transaction, PROCESSING; no payment; **no alarm** | **400 `NO_BALANCE`**; no provider request; byte-identical to v1 apart from the `retryTickMs` line |
| Provider calls | **8** (`providerCallsByThisProbe` 2) | **7** (1): **one fewer** |

**v2 matches both predictions in full.** At `352e869`, the row ends CANCELLED, the customer is charged a second time, and there is no alarm. At `eda7092`, there is a `FINALIZE_FAILED` row and a `CANCEL_REFUSED` row, the payment is recorded once, the retry gets `NO_BALANCE`, there is one fewer provider call, and the trial balance balances. The money files at `352e869` are identical in v1 and v2: the second charge is only awaiting approval, so it records nothing. So the money-file deltas in the two compares are line-for-line the same, and only the probe file and the manifest differ.

### The compare, every line (`p1-eda7092-probe-vs-352e869.compare.txt`, v1: 24/32 identical, 8 differ)

Every one of these changes is the single 565.40 payment that reconcile records at `eda7092` during P1c, plus the two alarm rows. Nothing else moves.
- **NOTE, document counts:** AccountTransaction 198→199, FinancialPayment 113→114, JournalEntry 382→383, OwnerLedgerTransaction 226→228. That is one Payment, its Cash & Bank movement, its journal entry and its two owner-ledger rows (rent and fee). `waafipay_transactions` is 5 on both sides, because in v1 P1c creates no row on either. `PostingFailure` isn't an R1-labelled collection in the outputs.
- **`03-owner-statement/owner-nimco-ledger.json` (72 lines):** balance 2200→**2640** (+440). Two new rows, both on `FinancialPayment#114` for Unit G01: `RENT_INCOME` 500 ("Rent payment RCP-2025-00113", running 2700) and `SERVICE_FEE` 60 ("Service fee $60.00", running 2640). `totalItems` 10→12. Rent less the fee is the Owner's, 440.
- **`04-trial-balance/journal-lines.json` (7 lines):** one new entry, e383, PAYMENT RCP-2025-00113 (`FinancialPayment#114`):
  - EVC Plus Dr 565.40, Tenant Receivable Cr 565.40;
  - Uncollected Owner Rent Dr 500, Owner Funds Payable Cr 440, Service Fee Income Cr 60;
  - Uncollected Supplier Utility Dr 45.30, Owed to Suppliers Cr 45.30 (BECO's share of the 60.40 electricity).

  These are the lines of any WaafiPay rent payment, as predicted. The prediction didn't mention the supplier pair, because it didn't know this invoice carries a supplier utility. The other 20.10 (the company's 15.10 share of electricity, plus waste 5) has no line on payment, the same as on every other payment of a mixed invoice.
- **`04-trial-balance/trial-balance-2025-03-31.json` (28 lines):** the same seven movements in account balances. EVC Plus debit 25124.59→25689.99 (+565.40), Tenant Receivable 14994.70→14429.30 (−565.40), Owner Funds Payable credit +440, Uncollected Owner Rent credit −500, Owed to Suppliers +45.30, Uncollected Supplier Utility −45.30, Service Fee Income +60, with the matching `totalDebit`/`totalCredit` lines. The debit side nets 0 and the credit side nets 0, so `balanced: true`, `difference: 0` and the totals (111002.60) are unchanged lines. Owner rent stays a liability, and only the fee is income.
- **`04-trial-balance/books-health-check.json` (20 lines):** five checks move their `actual` and `expected` together: EVC Plus, Owner Funds Payable, Owed to Suppliers, Uncollected Supplier Utility and Tenant Receivable. Every `difference` is unchanged. The Tenant Receivable check's pre-existing **−0.01** (14994.70 against 14994.71) is −0.01 on both sides (14429.30 against 14429.31). It was not introduced here.
- **`04-trial-balance/cash-and-bank.json` (390 lines):**
  - EVC Plus's balance is 25124.59→25689.99000000001, twice (the list and the detail). The trailing digits are PM's Float money (ADR-010); the baseline already holds values such as 17325.00999999999.
  - One new movement at the top of the latest-50 window: `AccountTransaction#199`, "WaafiPay payment RCP-2025-00113", 565.40.
  - The oldest movement drops off the window: `AccountTransaction#12`, "Payment RCP-2025-00008", 840.
  - The other **364** lines are R2 stamp ranks (`createdAt`/`updatedAt` `t#n`, ranked within the file). They shift down by one because one harness stamp left the window and one joined. The values aren't changed.
- **`05-alarms/posting-failures.json` (14 lines):** two new rows, both `WAAFI_APPROVED_NOT_RECORDED` with source `INV-00000d67-m8e9j1c0`:
  - `FINALIZE_FAILED`, "WaafiPay approved 565.4 USD (the synchronous pay call), but the payment could not be recorded: GM fault injection (P1): …";
  - `CANCEL_REFUSED`, "Cancel refused: WaafiPay approved 565.4 USD …".

  No `WAAFI_RECONCILE_FINALIZE` row was written, because P1c's reconcile succeeded.
- **`06-probes/p1-unrecorded-approval-probe.json` (213 lines):**
  - P1b: `CANCELLED`→`PROCESSING`, in both the response and `transactionStatus`.
  - P1c: 500 "Failed to initiate payment"→400 `NO_BALANCE`.
  - `after.invoice`: balance 565.40→0; `collected` 0→rent 500, electricity 60.40, waste 5; `paidAmount` 0→565.40; `payments` []→[`FinancialPayment#114`, RCP-2025-00113, EVC Plus, `gatewayReference` `INV-00000d67-m8e9j1c0`, PAID]; status OVERDUE→**PAID**; `updatedAt` rank t#2→t#4.
  - `after.payments`: []→the same payment's detail (`ownerAccount` credited 500, fees 60, net 440; `waafiRefund.waafiStatus` COMPLETED).
  - `after.transactions[0]` (the P1a row, read through the status endpoint):
    - CANCELLED/5306→**COMPLETED**/2001;
    - `financialPaymentId` null→`FinancialPayment#114`;
    - `rawResponse` null→the stored approval (`WP-SIM-P1A`), and `waafiRequestId` null→`WP-SIM-P1A`;
    - its invoice summary as above;
    - `createdAt`/`updatedAt` ranks t#3→t#2 and t#4→t#5.

    At `352e869`, `responseMsg` was the presenter's "Payment not recorded: the approval arrived after this attempt had ended. Staff will check with WaafiPay."
  - P1a, `postingFaultFired: 1`, P1c `providerPurchaseRequests: []` and `providerCallsByThisProbe: 1` are identical on both sides.
- **`manifest.json` (18 lines):** the per-file `idLabels`/`auditStamps` counts for the owner ledger (25→28, 10→12), the journal lines (372→373) and the probe file (8→12, 4→5), plus the four document counts above.

**The v2 compare** (`p1-eda7092-probe-tick1-vs-352e869.compare.txt`, 24/32, 8 differ) has the same seven money and alarm files, line for line (checked by `diff` of their changed lines). Two files differ from v1:
- **Probe file (259 lines):** additionally, `352e869`'s P1c 200 response and its provider request (565.40, `…m8e9j1c1`) give way to `NO_BALANCE` and `[]`. The second, PROCESSING transaction disappears from `after.transactions` (2 entries→1), and `providerCallsByThisProbe` goes 2→1.
- **Manifest (20 lines):** additionally, `waafipay_transactions` 6→5.

### R-RC5-2: the alarm text (`a083872`)

`spike/tier2-rc5-unrecorded-approval-alarm`, **tip `a083872`** on `eda7092`, normal push. Nothing merged, nothing force-pushed.

| Commit | What | Red first | Full vitest (mongod cases on) | Typecheck, golden-master typecheck | Golden master against `eda7092`: no hook / P1 probe (v1) |
|---|---|---|---|---|---|
| **`a083872`** | R-RC5-2 | 3 new tests in `waafi-unrecorded-approval.rc5.test.ts`: **3 failed, 16 passed** on `eda7092` code (re-checked with the final test) | 83 files, **877** passed | clean | **31/31**, `diff -r` empty (also against the ledger's `lr5-tip`) / **31/32, two lines** |

**What changed.** One shared sentence, `APPROVED_NOT_RECORDED_INSTRUCTION` (module-private), ends both rows:
> Do not record it by hand. While the transaction is in flight, the system retries it (reconcile and poll) and records it once the cause is fixed; a manual payment would be a second one. Follow the runbook's T4 procedure (WaafiPay approvals stored but never recorded).
- `FINALIZE_FAILED` keeps "WaafiPay approved X (via), but the payment could not be recorded: <cause>." and adds "T4 also covers a transaction that has already ended, which the system does not retry." This keeps the old text's true point (an ended row isn't retried) without telling anyone to record by hand. The ended case goes through T4's ladder, as the runbook already says.
- `CANCEL_REFUSED` keeps "Cancel refused: WaafiPay approved X for this transaction, and no payment is recorded yet. It is left in flight."
- The doc comment on the operation in `posting-failure.service.ts` says the same.
- No logic change: the operation, errorName, source, amounts, the cause and every response are as before. The T4 script selects these rows by `operation`/`errorName`, never by text, so nothing in it depends on the old wording.

**The delta under the P1 probe (`p1-rrc52-probe-vs-eda7092`): 31/32, exactly two lines,** both in `05-alarms/posting-failures.json`:
```
line 10 (FINALIZE_FAILED)
-  "... GM fault injection (P1): the books posting of this WaafiPay Payment failed. An in-flight transaction is retried by reconcile and poll; an ended one is not. Check with WaafiPay and record it by hand if it is still unrecorded.",
+  "... GM fault injection (P1): the books posting of this WaafiPay Payment failed. Do not record it by hand. While the transaction is in flight, the system retries it (reconcile and poll) and records it once the cause is fixed; a manual payment would be a second one. Follow the runbook's T4 procedure (WaafiPay approvals stored but never recorded). T4 also covers a transaction that has already ended, which the system does not retry.",
line 17 (CANCEL_REFUSED)
-  "Cancel refused: WaafiPay approved 565.4 USD for this transaction, and no payment is recorded yet. It is left in flight for reconcile to record. Check it is recorded, or record it by hand.",
+  "Cancel refused: WaafiPay approved 565.4 USD for this transaction, and no payment is recorded yet. It is left in flight. Do not record it by hand. While the transaction is in flight, the system retries it (reconcile and poll) and records it once the cause is fixed; a manual payment would be a second one. Follow the runbook's T4 procedure (WaafiPay approvals stored but never recorded).",
```
`diff -r` shows those two lines and nothing else. The amount, the cause, the errorName, the operation, the source and the row count are unchanged. With no hook, nothing can change, because the demo writes neither row.

### Saved compares (`tier2-rc5\golden-master-out\`)

- `p1-eda7092-probe-vs-352e869.compare.txt`: v1, the P1 delta.
- `p1-eda7092-probe-tick1-vs-352e869.compare.txt`: v2.
- `p1-352e869-probe-vs-352e869-nohook.compare.txt`: what the probe does at `352e869` (30/32; no money or alarm file moves).
- `p1-eda7092-probe-vs-eda7092-nohook.compare.txt`: what it does at `eda7092`.
- `p1-rrc52-vs-eda7092.compare.txt`: R-RC5-2, no hook, 31/31.
- `p1-rrc52-probe-vs-eda7092.compare.txt`: R-RC5-2 under the probe, the two lines.

### Not done, or left for the human

- **The ledger hasn't reviewed P1's delta or `a083872`.** P1 stays OPEN until it does.
- **The runbook quotes the old text.** `DROPLET-RUNBOOK.md:2171` says "Their text says 'record it by hand'". From `a083872`, rows say "Do not record it by hand". T4's A6 rule ("whatever the row's text says") already covers both. I didn't edit the runbook (append only).
- **The harness's frozen clock repeats WaafiPay references within one run.** It is harmless to every committed scenario, but any future probe that pays the same Invoice twice needs the v2 tick, or it tests the unique index rather than the code.
- **`352e869`'s status text for an ended, unrecorded approval** ("Staff will check with WaafiPay") promises a check that, at `352e869`, nothing triggers. RC5 adds the alarm row and RC5-1 stops the cancel. I note this only; it isn't changed.
- **The architecture test was not re-run.** That needs a throwaway worktree with its own `node_modules`. The commit adds no import, model or file outside the test.
- The worktree is on `a083872`, clean apart from the two untracked probes.

## Ledger review: P1, a083872, N3 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't build any of this. I judged it from the probe source, the code (`git diff eda7092 a083872`), the saved outputs read raw with `diff -r` rather than through the compare tool, and my own re-runs. Nothing was committed, pushed or edited in `sukaan-api`.
**Runs:** my own mongod, `GM_MONGO_PORT=27139`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-ledger6`. I ran `npx prisma generate` before each checkout's runs. Every run is `--from-seed golden-master-out/t2-seed`. The probe's sha256 is `27d01555…` and the Q4-5 probe's is `9d5461e1…`, both untouched. I used no junction and no throwaway worktree. `352e869` was checked out detached for two runs, then the branch was checked out again with `prisma generate`.
- **Stopped:** `local-mongo down` reports "mongod stopped", `status` reports "not running", and nothing listens on 27139.
- **Worktree:** `C:\dev\sukaan-wt\tier2-rc5` is on `a083872` (`spike/tier2-rc5-unrecorded-approval-alarm`), clean apart from the two untracked probes.
- **Outputs:** `golden-master-out/lr6-*` with their logs, gitignored.
- **Runbook:** nothing from it was executed. The only check on it was `node --check` on a copy of the T4.2 script extracted to the session scratchpad.

### Verdicts

| Item | Verdict | One-line reason |
|---|---|---|
| P1 at `eda7092` against the prediction | **MATCHES** | One `FINALIZE_FAILED` row; cancel 200 PROCESSING with one `CANCEL_REFUSED` row; reconcile records 565.40 once; retry 400 `NO_BALANCE`; `balanced: true` |
| P1 v1 divergence at `352e869` | **CONFIRMED HARNESS ARTIFACT** | `generateWaafiReferenceId` = `INV-<id last 8>-<Date.now() base 36>`. C2 makes `Date.now` a constant, `Date.parse("2025-03-18T09:00:00.000Z").toString(36)` = `m8e9j1c0`, so P1c's reference equals P1a's and the unique index refuses it before the provider call |
| P1 v2 tick variant | **LEGITIMATE, NOT FITTED** | It moves only `Date.now` (not `new Date()`), only for P1c, by 1 ms. It is opt-in, and the default is v1 byte for byte. It was added after v1 was recorded, and v1 is reported as it ran. The outcome doesn't depend on the tick's size |
| P1 compare lines (journal entry with the BECO pair, trial balance, Nimco, Cash & Bank, health check, alarms, probe, manifest) | **ALL EXPLAINED** | Every changed money line is the single 565.40 payment, posted exactly as an ordinary WaafiPay payment on a mixed invoice. Read raw, and reproduced by my own runs |
| **P1** | **CLOSED** | ADR-048 evidence on the real replica set, at both commits, with the delta reviewed |
| `a083872` text | **RIGHT** (1 NIT) | Neither row tells anyone to record by hand. An in-flight row is said to be retried. The ended case is sent to T4 |
| `a083872` delta | **ONLY THE TWO MESSAGE LINES** | My probe run: `diff -r` against the builder's `eda7092` probe run shows `posting-failures.json:10` and `:17` only. No hook: `diff -r` empty against `p1-rrc52` and my own `lr5-tip` |
| N3 (runbook T4) | **CLOSED** | Names match `eda7092`. Read-only, 93 lines, `node --check` OK. In flight → A6 before any other rung |
| A9 or A8 for ended alarm rows | **A9, as built** | See §3. N3's "send me this block" is withdrawn |
| New money blocker | **NONE** | |

### 1. P1

**The prediction at `eda7092`, step by step** (`p1-eda7092-probe`, and my `lr6-a083872-p1probe`, identical apart from the two text lines):
- **P1a:** 500 "Failed to initiate payment". The fault fired once. The row is PROCESSING with `responseCode 2001`, no `financialPaymentId` and no gateway payment, and **one `FINALIZE_FAILED` row** exists.
- **P1b:** 200 `{status: PROCESSING}`. The row stays PROCESSING, and **one `CANCEL_REFUSED` row** exists.
- **P1c:** 400 `NO_BALANCE` "Invoice has no outstanding balance", with no provider request. Reconcile recorded **one** payment, RCP-2025-00113 for 565.40. The transaction is COMPLETED, with `financialPaymentId` = `FinancialPayment#114`.
- **Trial balance:** `balanced: true`, `difference: 0`, 111002.60 / 111002.60.
- **Provider calls:** 7 at `eda7092` and **8** at `352e869` v2 (my runs: `lr6-a083872-p1tick1` 7, `lr6-352e869-p1tick1` 8). That is the predicted **one fewer**.
- **No `WAAFI_RECONCILE_FINALIZE` row,** correctly, because the fault fires once and P1c's reconcile succeeded.

**The `352e869` v1 divergence is an artifact, checked at the source.**
- `generateWaafiReferenceId` (`352e869` `:156-157`, `eda7092` `:258-259`) builds the suffix from `Date.now().toString(36)`.
- `installClock` (`controls.ts:44-61`) defines `Date.now` as `() => fixed`, so every call in the run returns `2025-03-18T09:00:00.000Z` = `m8e9j1c0`.
- The `352e869` log shows `Unique constraint failed on the constraint: waafipay_transactions_referenceId_key`.
- **P1c runs into it only at `352e869`.** There, the P1a row is already CANCELLED (no longer in flight), so reconcile has nothing to do, and the code goes straight to generating a reference. At `eda7092`, RC6 refuses on `NO_BALANCE` before a reference is generated.
- In production, a retry is never in the same millisecond. The v1 result is still true as far as it goes: 565.40 was taken, nothing was recorded, and there was no alarm.

**The v2 tick is legitimate.**
- It overrides `Date.now` for the P1c call only, and restores it in a `finally`. `new Date()`, the audit stamps and the leak check are untouched. The default (0) writes no `retryTickMs` field, and my v1 re-runs at both commits are byte-identical to the builder's.
- **It isn't fitted to the result.**
  - At `352e869`, the outcome needs only a distinct reference, and any tick gives one. The only other `Date.now` reader on the path is the stale test (`:495`), which can't matter there because the P1a row is ended.
  - At `eda7092`, `reconcileInFlightWaafiTransactions` (`:509-533`) finalizes a stored approval *before* it reaches the failure-code or stale branches. So a realistic delay of seconds or minutes gives the same result as 1 ms.
- My `lr6-352e869-p1tick1` is byte-identical to the builder's `p1-352e869-probe-tick1`: P1c 200, a second provider request for 565.40 (`…m8e9j1c1`), a second PROCESSING transaction, no payment and no alarm. That is N2 plus the second charge, reproduced on the real harness.

**Every compare line, read raw** (`p1-352e869-probe` against `p1-eda7092-probe`):
- **The journal entry, e383 PAYMENT RCP-2025-00113** (`FinancialPayment#114`), 7 lines:
  - EVC Plus Dr 565.40 / 1100 Tenant Receivable Cr 565.40;
  - 2110 Uncollected Owner Rent Dr 500 / 2100 Owner Funds Payable Cr 440 / 4100 Service Fee Income Cr 60;
  - 2210 Uncollected Supplier Utility Dr 45.30 / 2200 Owed to Suppliers Cr 45.30, `supplier=BECO`.
  - Debits 1110.70 = credits 1110.70.
- **The BECO pair is right.**
  - The issuing entry e310 (INV-25-000002) credited 2110 by 500, 2210 by 45.30 (BECO) and **4300 Utility Income by 20.10**. The 20.10 is the company's 15.10 share of the electricity, plus waste of 5, recognised when the invoice was issued.
  - So the payment correctly clears the receivable and the two holding accounts in full. The 20.10 needs no line on payment.
  - The same shape is already in the baseline: e113 (Hodan 101, BECO 44.10) and e119 (Bakara G02, BECO 71.10).
  - The supplier's 45.30 stays a liability, Owed to Suppliers. It is never income.
- **Trial balance 2025-03-31:** seven account lines move: EVC +565.40, 1100 −565.40, 2100 +440, 2110 −500, 2200 +45.30, 2210 −45.30, 4100 +60. The only income movement is the 60 fee. Owner rent goes from one liability to another (2110 → 2100). `balanced: true`, `difference: 0`, and the totals are unchanged.
- **Owner Nimco's ledger:** the balance goes 2200 → 2640. There are two new rows on `FinancialPayment#114`: `RENT_INCOME` 500 (running 2700), then `SERVICE_FEE` 60 (running 2640), and `totalItems` goes 10 → 12. The 440 net equals the 2100 credit to the cent. Owner and books agree.
- **Cash & Bank:** 390 changed lines. **364** are R2 stamp ranks, and 26 are real:
  - EVC's balance goes 25124.59 → 25689.99000000001, in the list and in the detail. PM Float (ADR-010), and the file already holds 26 such tails.
  - `AccountTransaction#199`, "WaafiPay payment RCP-2025-00113", 565.40, joins the latest-50 window.
  - `#12` (RCP-2025-00008, 840) leaves it.
  - The account balance matches the trial balance's EVC debit.
- **Books health check:** five checks move `actual` and `expected` together. The Tenant Receivable −0.01 was already there on both sides (14994.70/.71 → 14429.30/.31).
- **Alarms:** two rows, `FINALIZE_FAILED` and `CANCEL_REFUSED`, both `WAAFI_APPROVED_NOT_RECORDED`, with source `INV-00000d67-m8e9j1c0`.
- **The probe file and the manifest** are as written up. The manifest's document counts are AccountTransaction +1, FinancialPayment +1, JournalEntry +1 and OwnerLedgerTransaction +2.
- **v2:** the deltas in the owner ledger, journal, trial balance, health check and Cash & Bank are byte-identical to v1's. I compared the `diff` outputs with `cmp`, on my own runs against the builder's v1.

**P1 is CLOSED.** The fault rolls the Payment's transaction back on a real replica set: no Payment, receipt, cash or journal survives P1a. The cancel declines to end a paid row. The retry records the money once and charges nothing more. The books close.

### 2. `a083872`

- **The delta is only the message text.** The source diff is one module-private constant, the two `errorMessage` template strings, and a doc comment. The operation, `errorName`, source, amounts, cause, status codes, response shapes and control flow are unchanged. Under the probe, `diff -r` shows exactly `posting-failures.json:10` and `:17`. With no hook it is empty.
- **The text is right.**
  - "Do not record it by hand … a manual payment would be a second one" is true for an in-flight row, because reconcile and poll finalize a stored approval of either shape, and the unique `gatewayReference` index stops a second recording.
  - `CANCEL_REFUSED` is in flight by construction, so it rightly carries no ended-case sentence.
  - `FINALIZE_FAILED` can be written against an ended row: the lost-CAS path, or a later overwrite. "T4 also covers a transaction that has already ended, which the system does not retry" sends that case to T4.
  - T4's A6 already says "whatever the row's text says", so both versions of the text are safe.
- **NIT (AN1):** "Do not record it by hand" is unconditional. For an ended row, T4's A9 can end in a governed manual payment by T2.6, once WaafiPay confirms what was taken. The text points to T4, which is the only reader, so this doesn't block. Wording for Phase 1: "Do not record it by hand outside T4".
- The amount prints as `565.4 USD` (a JS number). That is old behaviour and unchanged.
- **The runbook's stale-text note is stale.** `DROPLET-RUNBOOK.md:2171` already quotes both texts.

### 3. N3, and the A9 or A8 decision

**Names, checked against `eda7092`:**
- `PostingFailure` has no `@@map`, so the collection is `PostingFailure`.
- `companyId` is a *required* ObjectId, so `ObjectId(hx(a.companyId))` can't be handed `"null"`.
- `operation` is `WAAFI_APPROVED_NOT_RECORDED`, and `errorName` is `FINALIZE_FAILED` or `CANCEL_REFUSED`. Both show raw in P1's output.
- `sourceId` is `tx.referenceId`, which is `@unique` on `waafipay_transactions`.
- The join `{referenceId, companyId}` is therefore exact.

**The script's routing for the alarm list:** not found → A8; system payment by reference → A0; in flight → A6; then A1, A3, A4, A5 (24 h), A7, A8, A9.
- Putting **in flight first, ahead of everything but A0,** is right. For an in-flight row, any action can only make a second record.
- A referenceId that is in both lists is handled once, by the first list.
- The script is read-only: 21 find, findOne and countDocuments calls, and no write calls. It is 93 lines and matches its `Expected:`, and `node --check` is OK.
- The "Why this exists" block states the RC5 behaviour correctly.

**The decision: A9, as built.** I withdraw N3's "send me this block" for ended rows. The reasons:
- **What decides the case is outside our data.** An ended alarm row with no stored approval left is the overwrite case: an unsigned failure answer replaced the approval. Our row can't say whether money was taken. Only WaafiPay can. A9 is exactly that question (T2.4), followed by the pre-made table (T2.5). "Send me" would add a hop and come back to T2.4.
- **Every guard of the approved first-list A9 applies unchanged.**
  - A5 waits 24 h, so a late signed webhook can still record it.
  - A7 stops on any other payment on the invoice.
  - A3 and A4 catch earlier handling.
  - A8 catches a missing invoice or WaafiPay settings.
  - `RECORDED TWICE` → A2 catches a manual payment that the system later records too.
  - None of these depends on the stored approval still being there.
- **One ladder in both lists** means the operator learns one rule. Sending ended rows to A8 would make the same `status: CANCELLED` block route differently, depending on which list it appears in.
- **What A9 doesn't settle is security, not money.** An approval overwritten by an unsigned callback is R-RC-2 / R-RC5-1 evidence. The `stored approval: none now (a later answer replaced it)` line, and the monthly Record lines, carry it to me. **Recommendation (R-N3-1):** T4.5's monthly send should flag any Record line whose block said `none now`.

**No new money blocker.** The new list only reads. The only actions it can lead to are A2, A3 and A9, the same governed rows as before, under the same guards.

### 4. Release verdict

| # | Condition | Status |
|---|---|---|
| P1 | RC5/RC6 probe on the real harness | **CLOSED** (§1) |
| N1, N2 | Overpayment text; stored, unrecorded approvals | **CLOSED** (previous review) |
| N3 | T4 reads the `WAAFI_APPROVED_NOT_RECORDED` rows | **CLOSED** (§3, A9 kept) |
| C4 | Gateway overpayment survey on production, `OVER_TOTAL` and `RENT_OVER_WITHIN_TOTAL` per Company in the release record | **AT-RELEASE** |
| C5 | `counter-floor-survey` exits 0, the human accepts each explanation, and the sha256 is in the release record | **AT-RELEASE** |
| C6 | `RELEASE_WINDOW_START` in `BASELINE-CUTOVER-plan.md` §7.1, and the same instant used for `UNIQUENESS_CUTOFF` | **AT-RELEASE** |
| R3b | The live web carries `1848576` (only COMPLETED is success; `AMOUNT_REFUSED` is terminal) | **AT-RELEASE** |
| C2 | Ship the stack whole, now to `a083872` | **AT-RELEASE** |
| AT-1 | The architecture test, checked without merging (ADR-048), on `a083872` | **AT-RELEASE** (process) |

**On C2:**
- The stack is `352e869` → `41c904e` → `603dded` → `eda7092` → `a083872`.
- A partial revert goes from the top down: `a083872`, RC6, RC5-2, RC5-1.
- **Don't ship RC5-1 without RC6.**
- `a083872` alone may be reverted, because A6 governs both texts.

**On AT-1:** the architecture test hasn't been run since `352e869`. No import line changed in `src` outside the tests, and the model, registers and maps are unchanged. So I expect it to pass, but expecting isn't evidence.

**Verdict:** **`352e869` + RC5 (`41c904e`, `603dded`) + RC6 (`eda7092`) + `a083872` is RELEASABLE once the AT-RELEASE steps above are done.** No item is OPEN. `352e869` alone stays releasable on the same steps, minus the RC5-to-`a083872` part of C2. The recommended release is the full stack, because at `352e869` P1 reproduces a paid approval that is lost silently, and then a second charge.

**Non-negotiables:**
- **Owner rent stays a liability.** It moves 2110 → 2100, and only the 60 fee is income.
- **The supplier's share stays a liability.** It moves 2210 → 2200.
- **Every entry balances,** and the trial balance closes.
- **Nothing is deleted or edited.** Alarms are append-only, and a cancel now declines to end a paid row.

**Recommendations, not conditions:**
- AN1 (the text's "outside T4").
- R-N3-1 (flag `none now` blocks).
- Carried: R-RC5-1, R-RC5-3, R-RC6-1, R1, R-RC-1 and R-RC-2.
- **The harness note:** any future probe that pays the same Invoice twice needs the v2 tick.

## AT-1: architecture test on a083872 (brief 6)

**Result: 55/55 passed** at `a083872` (`spike/tier2-rc5-unrecorded-approval-alarm`), with `spike/architecture-test` (`dfd3459`) merged in with `--no-commit --no-ff` and the two known register lines added. This closes AT-1 in the release verdict (§"Ledger review: P1, a083872, N3", table row AT-1). Nothing was committed or pushed, and no database was used.

**How (ADR-048, check without merging).**
- I made a new throwaway worktree, `C:\dev\sukaan-wt\tmp-at1`, with `git worktree add --detach … a083872`. It got its own real `node_modules` from `npm ci`, with no junction, and then I ran `npx prisma generate`.
- I ran `git merge --no-commit --no-ff origin/spike/architecture-test`. The result was "Automatic merge went well; stopped before committing as requested". The merge added 13 files, all in `src/architecture/`. No file outside that directory changed.
- **As merged, before the register lines: 20 failed, 35 passed (55).** The root cause is the same as in the Summary: `Model DocumentNumberCounter is in schema.prisma but not in the area register. Add it to area-register.ts with exactly one area.`, and the same message for `PostingFailure`. The other failures cascade from those two, because the negative tests assert on today's schema.
- **The only edit** was these two lines in `area-register.ts`, which were never committed:
  ```
  e("DocumentNumberCounter", "pm", "Tier 2 M3/M2: per-Company document number counter (TIER-2-deltas.md); AT-1 throwaway only"),
  e("PostingFailure", "books", "Tier 2 M4: append-only books posting-failure alarm (TIER-2-deltas.md); AT-1 throwaway only"),
  ```
  I placed them in the pm block (after `FinancialPayment`) and the books block (after `JournalEntry`). The basis text is mine, since the earlier record elides it as `…`. No allowlist, snapshot, opaque-reference, ruled-edge or map file was touched.
- **`npx vitest run src/architecture`, exit 0, verbatim:**
  ```
   ✓ src/architecture/architecture-negative.test.ts (42 tests) 518ms
  [architecture] files: 465, mapped: 318 {"platform":102,"books":35,"core":16,"pm":83,"hr":9,"stock":18,"shop":8,"utility":30,"billing":17}, unmapped: 147 (composition roots: 80, not yet mapped: 67)
   ✓ src/architecture/architecture.test.ts (13 tests) 22ms
   Test Files  2 passed (2)
        Tests  55 passed (55)
  ```
- The logs are `at1-as-merged.txt` and `at1-with-register-lines.txt` in the agent's session scratchpad. They aren't in the repo.

**One deviation from the method.** `git merge --abort` **failed**, with: `error: Entry 'src/architecture/area-register.ts' not uptodate. Cannot merge.` / `fatal: Could not reset index file to revision 'HEAD'.` The unstaged register edit sat on a file that the merge had added. I should have reverted the edit before aborting. Next time, run `git checkout -- src/architecture/area-register.ts` first. `git worktree remove --force` then deleted the tree together with its merge state, and I ran `git worktree prune`. I checked afterwards:
- `.git/worktrees/tmp-at1` and `C:\dev\sukaan-wt\tmp-at1` are both gone;
- no branch was created;
- `Backend` is still clean on `bb33179`;
- `origin/spike/architecture-test` is still `dfd3459` and `origin/spike/tier2-rc5-unrecorded-approval-alarm` is still `a083872`;
- `C:\dev\sukaan-wt\tier2-rc5` was not touched. It is still on `a083872`, and its only untracked files are the two probes.

So the abort failing had no lasting effect. It is recorded here because the method asked for the abort.

**What this does and doesn't show.** It shows that the stack tip makes no cross-area crossing that the test can see, once the two Tier 2 models are registered. It doesn't land those two lines. They still have to be added when the branches meet (Summary). Routes, reports and exports stay unchecked in Phase 0 (ADR-041 (k)).
