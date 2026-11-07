# Brief 9 AS: association money

**Branch:** sukaan-api `spike/b9-as-assoc-money`, from `spike/three-lines-integration` @ `9fad621`. Web: sukaan-web `spike/b9-as-assoc-web` @ `9349fe3`, from `spike/b8-e-assoc-statement-pdf` @ `d7ff2dd`.
**Worktrees:** `C:\dev\sukaan-wt\b9-as` (API), `C:\dev\sukaan-wt\b9-as-web` (web), `C:\dev\sukaan-wt\b9-as-parent` (detached at `9fad621`: the red runs and the ADR-048 check-without-merge; nothing committed on it, nothing pushed from it).
**Mongod:** my own, 127.0.0.1:27171, dbpath `C:\dev\sukaan-wt\.mongo-b9-as`; shut down at the end (no slot held). The golden-master database is `gm_b9_as`; the mongo-backed tests use their own (`b8d_levy_payments_test`, `b8e_assoc_statements_test`).
**Scripts:** only in `C:\dev\sukaan-wt\.as-scripts\` (`gm.sh` refuses any port but 27171; `red-on-parent.sh`; `arch-check.sh`; the one-shot editors `wire.py`, `r6e1.py`, `e7.py`). Run outputs in `.as-scripts\runs\`.
**Two agents built this.** The first built most of it and stopped at the API limit with nothing committed; the second (this report's author) took over the uncommitted tree, finished it and committed it in gated pieces. Nothing of the first agent's work was discarded.

## Commits

| Commit | What | Golden master | Architecture (check-without-merge vs `spike/b9-gu-guards` @ `b246a02`) | vitest | Mongo (27171) |
|---|---|---|---|---|---|
| `c352c41` | every A1 and A2 defect but C-6; the period-rule collapse; R6-B-1; the reopened marker; the printables (API); the four terms; R6-E-1; layer 4 | 31/31 identical (slot 2, 14:20-14:29, run exit 0, compare exit 0; `runs/../golden-master-out/as-c1.compare.txt`) | 102/102, merge clean (`runs/arch-c1.txt`) | tsc clean; 1302 passed, 70 skipped (`runs/full-c1.txt`; `ownership-single-writer` timed out at 5 s under load, alone 4/4) | 20/20: levy-run.mongo 7, levy-payments.mongo 2, assoc-statements-fund.mongo 11 (`runs/mongo-c1.txt`) |
| `ef2b01d` | C-6: the Fund as a dimension on every association line | 31/31 identical (slot 1, 14:43-14:53, run exit 0, compare exit 0; `golden-master-out/as-c2.compare.txt`) | 102/102, merge clean (`runs/arch-c2.txt`) | tsc clean; 1308 passed, 70 skipped (`runs/full-c2.txt`) | 20/20: levy-run.mongo 7, levy-payments.mongo 2, assoc-statements-fund.mongo 11 (`runs/mongo-c2.txt`) |

Web `9349fe3`: web vitest 5/5 (`lib/association-levy-documents.test.tsx`).

Every golden-master run: hook `scripts/phase0-through-step7.ts`, `--from-seed golden-master-out/t2-seed` (the copy from `three-base`), compared with `three-base/golden-master-out/base-steps`, in a `.gm-slot-N`, released after. Every architecture check: `arch-check.sh` lays the working tree on a dangling temp commit in `b9-as-parent`, `merge --no-commit --no-ff b246a02`, `vitest run src/architecture`, `merge --abort`, back to `9fad621`.

---

## 1. The defects, each with its test

Every test below **fails on the parent** (`red-on-parent.sh` copies the test file into `b9-as-parent` at `9fad621`, runs it there under the TZ named, and removes it; outputs `runs/red-levy-utc.txt`, `runs/red-recon-utc.txt`, `runs/red-c6.txt`) and **passes on the branch** (`runs/green-*.txt`, `runs/full-*.txt`). The parent line quoted is vitest's first assertion line for that test.

### A1 (C's levy postings and levy run)

| # | Fix | Test (file > name) | On the parent `9fad621` | After |
|---|---|---|---|---|
| **C-1** (= E-4) | `books-start-change.service.ts`: `entriesBefore` takes `...COMPANY_BOOK`, so a Company Books Start Date move never counts or reverses an association's entries. A LATER move with any active association entry dated before the new date is **refused by name** (count and date), since books has no per-association start date yet (R6-C-3). Not on the preview: its response is a frozen PM response (ADR-018). | `association-book-guards.test.ts` > C-1 / E-4 > "the preview counts only the Company's own entries (never the association's)" | `AssertionError: expected 4 to be 1` (the preview counted the 3 association levies) | pass |
| | | > "moving the date past association entries is refused by name, and reverses nothing" | `promise resolved "{ from: 2026-01-01T00:00:00.000Z, …(3) }" instead of rejecting` (it reversed them) | pass |
| | | > "a move that leaves every association entry on or after the new date reverses Company entries only" | passes on both (the control) | pass |
| **C-2** | `levy-run.service.ts` `loadUnitsAndOwners` reads **every** Ownership row of the Units (with `isActive`, `isDeleted`, `ownerShare`) and calls core `ownersForPeriod` (ADR-046 as amended: core applies the rule, assoc resolves the setting from `Association.periodApportionment`). `SHARES_NOT_WHOLE` and `NO_PERSON` are refused by name (`LevyPlanError` with the Units and issues). `UNOWNED` is refused unless a recorded exclusion covers the Unit (R6-B-1). **C's stub `period-apportionment.ts` is deleted.** | `levy-run.b9.test.ts` > A1 C-2 > "(a) two overlapping active 100% Ownerships are refused, not billed 50/50" | `promise resolved "{ status: 'CREATED', …(2) }" instead of rejecting` | pass |
| | | > "(b) an inactive Ownership with no end date covers nothing: only the live Owner is billed" | `expected { gone: 5000, now: 5000 } to deeply equal { now: 10000 }` | pass |
| | | > "(c) a joint Ownership entered incompletely (5000 bp only) is refused, not billed 100.00 to one owner" | `promise resolved "{ status: 'CREATED', …(2) }" instead of rejecting` | pass |
| | | > "(d) PRO_RATA, a sale timestamped 2026-03-16 13:00 UTC: the buyer owns the 16th (UTC days), 51.61 / 48.39" | `expected { buyer: 4839, seller: 5161 } to deeply equal { buyer: 5161, seller: 4839 }` | pass |
| | | `levy-apportionment.test.ts` > "period apportionment is core's ownersForPeriod" (3 tests, replacing the two that exercised the stub) | the stub's tests passed on the parent; the replacement imports core and the stub is gone | 3 pass |
| **C-3** | `createAssocBudget` refuses a period overlapping any budget of the association, and claims each calendar month it covers in `AssocBudgetMonth` (unique on `(associationId, month)`) in the budget's transaction, so two overlapping budgets created at the same moment cannot both commit. `runLevyRun` refuses a period overlapping another LevyRun's (the second line). | `levy-run.b9.test.ts` > A1 C-3 > "a quarterly budget from January and a monthly budget for February: the second is refused" | `promise resolved "{ periodMonths: 1, …(10) }" instead of rejecting` | pass |
| | | > "the run refuses a period overlapping another run's (the second line, for a budget written past the first)" | `promise resolved "{ status: 'CREATED', …(2) }" instead of rejecting` | pass |
| **C-4** | `issueLevy`'s catch re-reads the Levy for `(levyRunId, unitId, personId)` and rethrows if absent (only that index means "another caller issued it"). `completeRun` runs `assertRunComplete` before ISSUED: every planned Levy exists, Σ Levies + `excludedMinor` = `totalMinor`, and each Levy has its active `ASSOC_LEVY` entry (by `activePostingKey`); otherwise it stays ISSUING, throws `LevyRunIncompleteError` (409) and raises `PostingFailure` `ASSOC_LEVY_RUN_INCOMPLETE`. | `levy-run.b9.test.ts` > A1 C-4 and C-9 > "a Levy number held where isTaken cannot see it: the run stays ISSUING, throws, and raises ASSOC_LEVY_RUN_INCOMPLETE" | `promise resolved "{ status: 'CREATED', …(2) }" instead of rejecting` (ISSUED with 0 Levies) | pass |
| **C-5** (= E-8) | `writeEntry`: if the caller names a `bookRef` (an association's, or `null` for the Company's) and it differs from the lines' Book, `JournalRuleError("The entry's Book does not match its lines' Book")`. The entry's `bookRef` is now written from the lines only; the caller's override write is removed. | `association-book-guards.test.ts` > C-5 / E-8 > "refuses Company-Book lines posted with an association's bookRef" | `promise resolved "{ status: 'POSTED', …(2) }" instead of rejecting` | pass |
| | | > "refuses an association's lines posted with an explicit Company bookRef (null)" | `promise resolved "{ status: 'POSTED', …(2) }" instead of rejecting` | pass |
| **C-6** | `JournalLine.fundRef String?` (at the end of the model, hidden in `FROZEN_RESPONSE_OMIT`). `JournalLineInput` and the resolved line carry `fundRef`; `writeEntry` writes it only when set (a Company-Book line never carries it, so the golden master's rows are untouched) and **refuses**: a Company-Book line with a fund; an association entry with a fund on some lines and not others; an association entry whose debits and credits do not balance within a fund (`assertFundsBalance`, in cents). A reversal copies each line's `fundRef`. `associationFundRef(id)` = `assoc:<id>:fund` (one fund per association; a reserve fund later gets its own suffix), returned by `ensureAssociationAccounts` and `findAssociationAccounts`; `planLevyJournal` and `planLevyPaymentJournal` stamp it on every line, and the two writers pass it. | `association-book-guards.test.ts` > C-6 > "a levy posted through the levy plan carries the association's fund on both lines" | `expected undefined to be 'assoc:assoc1:fund'` (no `fundRef` on the accounts or the lines) | pass |
| | | > "a levy payment plan carries the fund on every line, and the reversal of such an entry keeps it" | `expected [ undefined, undefined, undefined ] to deeply equal [ 'assoc:assoc1:fund', …(2) ]` | pass |
| | | > "refuses an association entry whose debits and credits do not balance within a fund" | `promise resolved "{ status: 'POSTED', …(2) }" instead of rejecting` (Dr in one fund, Cr in another: POSTED) | pass |
| | | > "refuses an association entry with a fund on some lines and not others, and a Company-Book line that carries a fund" | `promise resolved "{ status: 'POSTED', …(2) }" instead of rejecting` | pass |
| | | > "a Company entry carries no fund on any line (the control)" | passes on both | pass |
| **C-7** | `PlannedLevy` and `Levy` carry `unitAmountMinor`, `unitResidualMinor` and `ownerWeightTotal` (the Unit's stage-1 amount and residual cent, and the stage-2 weight total), written at issue. A plan stored before brief 9 is read back from the run's `unitAllocations`. | `levy-run.b9.test.ts` > A1 C-7 > "quotas 3333/3333/3334 on 1.00: Unit 3's sole owner shows the stage-1 cent its Unit took" | `expected { …(16) } to match object { amountMinor: 34, …(4) }` (no such fields) | pass |
| **C-8** | `utc-period.ts`: periods, due dates and the number year in UTC days. It runs PM's own `calendarPeriodContainingMonths` and `periodDueDate` on the calendar date in a local frame and reads the answer back at UTC midnight, so no period arithmetic is re-implemented. `LevyController.parseDay` parses `YYYY-MM-DD` to UTC midnight; `runLevyRun`, `listLevies`, the exclusions and the receipt year use `getUTCFullYear`. | `levy-run.b9.test.ts` > A1 C-8 > "at UTC+3, March's run is held from 2026-03-01T00:00Z, due 2026-03-10T00:00Z, numbered in 2026" (run with `PARENT_TZ=Etc/GMT-3`) | `expected '2026-02-28T21:00:00.000Z' to be '2026-03-01T00:00:00.000Z'` | pass |
| | | > "at UTC-5, a January budget is accepted and numbered in 2026 (not refused as 'not the first day')" | `Error: periodStart must be the first day of a billing period` | pass |
| **C-9** | `runLevyRun` returns `IN_PROGRESS` (HTTP 202) for a run another caller holds that is not ISSUED, never `EXISTS`. `completeRun`'s failure raises `ASSOC_LEVY_RUN_INCOMPLETE` (above). | `levy-run.b9.test.ts` > A1 C-4 and C-9 > "the loser of the claim race is told IN_PROGRESS, not EXISTS, while the winner is still issuing" | `expected 'EXISTS' to be 'IN_PROGRESS'` | pass |

### A2 (E's reconciliation and the association Book)

| # | Fix | Test | On the parent | After |
|---|---|---|---|---|
| **E-1** | `owner-balances.ts`: a payment and its allocations count from `paymentCountsFrom` (below) until `cancelledAt`, exclusive. The register, the reconciliation sides and the owner statement select `cancelledAt` and `replacesLevyPaymentId`. The statement shows a cancellation in the period as its own debit line (`PAYMENT_CANCELLED`, dated `cancelledAt`), and a cancelled payment's allocations as they stood when it counted. | `reconciliation.b9.test.ts` > A2 E-1 > "A pays 200.00 on 02-10 and it is cancelled on 03-05: as at 03-31 the reconciliation MATCHES (owners owe 200.00 again)" | `expected [ 'THREE_WAY', 'RECEIVABLE' ] to deeply equal []` | pass |
| | | > "the owner's statement shows the cancellation as its own line, and closes at what the owner owes" | `expected [ [ 'LEVY', 10000, +0 ], …(2) ] to deeply equal [ …(3) ]` (no cancellation line) | pass |
| **E-2** | Two ties, `CASH` and `FOREIGN_CASH`: Σ bank lines of the Book (every date, now) = Σ `AccountTransaction` on every money Account of the Book (CREDIT − DEBIT, in cents, now); and no `AccountTransaction` on those Accounts has a `referenceType` other than `LEVY_PAYMENT` / `LEVY_PAYMENT_CANCEL`. Both stored on the row (`cashRecordMinor`, `booksBankNowMinor`, `foreignCashCount`). | `reconciliation.b9.test.ts` > A2 E-2 > "750.00 of rent in the association's Account with no journal: MISMATCH on CASH and FOREIGN_CASH" | `expected 'MATCHED' to be 'MISMATCH'` | pass |
| **E-3** | Three ties: `FUND_LEVIED` (books fund = Σ Levies counted by periodEnd), `BANK_RECEIVED` (books bank = Σ payments counted by periodEnd, cancelled ones excluded), `RUN_TOTAL` (each LevyRun with `periodStart ≤ periodEnd` is ISSUED, its Levies number `levyCount`, and Σ Levies + `excludedMinor` = `totalMinor`). What none can catch is stated in `reconciliation-rules.ts`: a payment recorded twice or keyed as 20,000 for 2,000 writes document, cash and journal from one input (R6-E-4, a bank-statement import, is the only cure). | `reconciliation.b9.test.ts` > A2 E-3 > "a journal Dr bank 500.00 / Cr fund 500.00 in the association's Book: MISMATCH on FUND_LEVIED and BANK_RECEIVED" | `expected [] to deeply equal ArrayContaining{…}` | pass |
| | | > "a Levy deleted together with its Journal Entry and lines: MISMATCH on RUN_TOTAL" | `expected [] to deeply equal [ 'RUN_TOTAL' ]` | pass |
| **E-4** | = C-1 above. | | | |
| **E-5** | The bank term is Σ over **every** Ledger Account of the Book with `cashAndBankAccountId` set (`findAssociationAccounts.bankLedgerAccountIds`), so a change of `moneyAccountId` keeps the old bank's lines. | `reconciliation.b9.test.ts` > A2 E-5 > "the old bank's lines still count: no false MISMATCH after moneyAccountId changes" | `expected { bankMinor: +0, …(11) } to match object { status: 'MATCHED', bankMinor: 20000 }` | pass |
| **E-6** | Two halves. **D's side:** `recordLevyPayment` takes `notBefore`; `correctLevyPayment` passes the cancellation's instant, so a back-dated replacement's journal entry is dated `max(paidAt, cancelledAt)` (the receipt keeps its own `paidAt`). **E's side:** `paymentCountsFrom` = max(`paidAt`, the replaced payment's `cancelledAt`), so the two never count at once; and `OVER_APPLIED` (Σ counted allocations ≤ `Levy.amountMinor`, per levy, as at periodEnd) is a MISMATCH whatever the books say (`overAppliedMinor` on the row). | `reconciliation.b9.test.ts` > A2 E-6 > "between the original date and the correction, only one of the two payments counts, and no receivable goes negative" | `expected { bankMinor: 35000, …(11) } to match object { status: 'MATCHED', …(3) }` | pass |
| | | > "an over-applied levy is a MISMATCH (OVER_APPLIED), whatever the books say" | `expected [ 'NOT_INTEGER' ] to deeply equal [ 'OVER_APPLIED' ]` | pass |
| **E-7** | `assoc-statements-fund.mongo.test.ts` and `levy-payments.mongo.test.ts` seed through C's `createAssocBudget` / `runLevyRun` (with Participation Quotas and Ownerships) and D's services against the real schema, in UTC days (`e7.py` is the one-shot editor). `levy-run.mongo.test.ts` is brought to UTC periods and the new refusals. | the two files, on a live mongod (`TIER2_INDEX_TEST_URL` at 27171) | `runs/red-e7-parent-own-mongo.txt`, the parent's own files at `9fad621`: `levy-payments.mongo` 2 failed, `assoc-statements-fund.mongo` 11 skipped after `Argument \`basisPoints\` is missing.` in the fixture (2 files failed, 13 tests run 0) | 2/2 and 11/11 (`runs/mongo-c1.txt`) |
| **E-8** | = C-5 above. | | | |
| **E-9** | `reconciliationSides` calls `findAssociationAccounts` (new, in `association-accounts.ts`): a read-only lookup by `uniqueKey` and `bookRef`; a missing account has a balance of 0 and is never created, and no Company bank mirror is moved. Postings keep `ensureAssociationAccounts`. | `reconciliation.b9.test.ts` > A2 E-9 > "creates no Ledger Account, and moves no bank into the Book" | `expected 37 to be 34` (3 accounts created by the control) | pass |
| **E-10** | `AssocReconciliationResolution` (append-only, unique per mismatch): who, why, the correcting document, and the later MATCHED reconciliation (later `createdAt`, `periodEnd` ≥ the mismatch's) that shows it resolved. `GET …/reconciliations/unresolved` lists MISMATCH rows with no resolution; `POST …/reconciliations/:id/resolve` records one. | `reconciliation.b9.test.ts` > A2 E-10 > "lists the unresolved MISMATCH, refuses a resolution without a later MATCHED run, and records one with it" | `expected 'MATCHED' to be 'MISMATCH'` (no list) | pass |
| **E-11** (= R6-E-1) | see §5. | | | |

### Round 6 and layer 4

| Item | Built | Test | On the parent | After |
|---|---|---|---|---|
| **R6-B-1** | `AssocLevyExclusion` (association, period, Unit, reason ≥ 10 characters, `excludedById` required, before the run, append-only). `POST/GET …/levy-exclusions`. Only a Unit with `UNOWNED` as its **only** issue may be excluded, and only its unowned days: `planLevies` takes `excludedWeight` and apportions that part of the Unit's amount to the key `EXCLUDED`, which is levied on nobody. The run's record carries `exclusions` (id, Unit, reason, who, when, the days, the amount) and `excludedMinor`; Σ Levies + `excludedMinor` = `totalMinor`. The default stays the refusal, naming the Unit and days. | `levy-run.b9.test.ts` > R6-B-1 (5 tests): default refusal by name; with an exclusion the others are billed and the record shows it; PRO_RATA excludes only the unowned days; reason, attribution, unowned, before-the-run; SHARES_NOT_WHOLE cannot be excluded | `expected [Function] to throw error matching /u3 UNOWNED 2026-03-01\.\.2026-03-31/ but got 'Some Units have no Owner…'`; the other four: `TypeError: recordLevyExclusion is not a function` | 5 pass |
| **Reopened marker** | `LevyReopening`, written in the cancel's transaction, one row per allocation of the cancelled payment (levy, receipt number, amount, `reopenedAt`, reason). `listLevies`, the owner statement's arrears and the levy notice carry `reopened` and `reopenedOn` (the latest), and the web statement prints "reopened <date>". It stays marked after the levy is paid again (history). | `reconciliation.b9.test.ts` > R6-D-1 addition > "cancelling A's payment marks both levies it had paid reopened on 03-05, in the list and on the statement" | `expected [ [ 'LVY-2026-00001', …(2) ], …(1) ] to deeply equal [ …(2) ]` | pass |
| **Association name on receipts and notices** | `levy-printables.ts` defines **the levy notice** (one owner, one Levy, one Unit, one period: number, period, due date, amount, paid, outstanding, the reopened mark) and **the receipt** (one LevyPayment: number, date, amount, the levies it paid in order, unapplied credit, cancellation). Each carries the association in its own field, in its title (`"<association>: Levy notice LVY-…"`) and in its issuer line, and a nameless association is refused. `GET …/levies/:levyId/notice`, `GET …/levy-payments/:id/receipt`. Web: `AssocLevyNoticePdfTemplate`, `AssocLevyReceiptPdfTemplate`. | API `levy-printables.test.ts` (3): the notice names it three ways; the receipt names it three ways; a nameless association is refused. Web `lib/association-levy-documents.test.tsx` (5): each template renders the name in its field, title and issuer; a nameless association throws; the reopened mark prints. | API (`runs/red-c6-printables.txt`): `Error: Cannot find module './levy-printables'`: no printable existed at `9fad621`. Web: the templates do not exist on `d7ff2dd`. | 3 + 5 pass |
| **The four terms** | `reconcile` returns `identity` (`bank X = fund Y - arrears Z + owner credit W (= …); difference D`, with `!=` on a mismatch) and `checks` (every check, passed or failed, with its line). The row stores `checks` (with an `IDENTITY` line first); `POST …/reconciliations` returns `identity`. The alarm message prints it too. | `reconciliation.b9.test.ts` > R6-C-2 > "a MATCHED row carries the identity with bank, fund, arrears and owner credit" | `expected undefined to be 'bank 250.00 = fund 400.00 - arrears 1…'` | pass |
| **R6-E-1** (= E-11) | `COMPANY_BOOK` on every PM Cash & Bank read that picks an Account: `AccountController.listAccounts` (the picker), `PaymentController.createPayment` and `createBulkPayments`, `BankDepositController` (both sides of a Transfer), `ExpenseController` (create and update), `AdvanceController`, `owner-invoice.service.recordOwnerInvoicePayment`. The second line, under all of them: `postCashAndBank` refuses any `referenceType` but `LEVY_PAYMENT` / `LEVY_PAYMENT_CANCEL` into an Account with a `bookRef`, which runs even before the Books Start Date (where the books' mixed-Book refusal never does, because nothing is journalled). | `association-account-pickers.test.ts` > R6-E-1 (3): the list leaves it out; a Transfer into or out of it is refused as not found; `postCashAndBank` refuses a PM movement and takes a levy payment | `expected [ 'assoc-bank', 'company-bank' ] to deeply equal [ 'company-bank' ]`; `expected 201 to be 400`; `promise resolved "[ { accountId: 'assoc-bank', …(4) } ]" instead of rejecting` | 3 pass |
| **Layer 4 (record scope)** | `record-scope.ts`: `RecordScopeRefusal` (404, code `RECORD_OUT_OF_SCOPE`, `layer: 4`) and `assertInAssociationScope(record, { companyId, associationId }, what)`. **The refusal type and code are a marked STUB of SW's** (`RECORD_SCOPE_STUB`): integration replaces that block with platform's type and code; the calls keep their shape. Checked in the services, not the controllers: `cancelLevyPayment` / `correctLevyPayment` (the payment must be in the association named), `recordLevyPayment` (the payer is a Person of this Company), `getLevyNotice`, `getLevyReceipt`, `resolveMismatch`. The controllers map it to its status and code. | `reconciliation.b9.test.ts` > Layer 4 (2): a payment of one association cannot be cancelled through another's, even in the same Company; a payment for a Person of another Company is refused | `promise resolved "{ cancelled: { …(22) }, …(1) }" instead of rejecting`; `expected LevyPaymentError: Payment exceeds what th… to match object { code: 'RECORD_OUT_OF_SCOPE' }` | 2 pass |

---

## 2. The period-rule collapse: the difference table

**What was collapsed.** C's `src/areas/assoc/period-apportionment.ts` (`apportionPeriodOwners`) is deleted. The levy run calls core `ownersForPeriod` (`src/areas/core/ownership-period.ts`, B1's) with every Ownership row of the Unit and the period's two UTC days; the setting (`Association.periodApportionment`) is resolved in assoc and passed in (ADR-046 as amended: core applies, the Module resolves). No signature change to B1's function was needed.

**"Identical" is not claimed.** The table was produced by running both implementations on the same inputs (the first agent's probe, `runs/difftable.md`, extended by row 14). A 100.00 Unit levy, March 2026 (31 days), 100% shares unless stated.

| # | Case | Setting | C's stub (what `9fad621` bills) | Core `ownersForPeriod` (what the branch bills) | Same? |
|---|---|---|---|---|---|
| 1 | two overlapping active 100% Ownerships | WHOLE_PERIOD | new 50.00, old 50.00 | refused: `SHARES_NOT_WHOLE 2026-03-01..2026-03-31` | **no** |
| 2 | an inactive Ownership with no end date, beside the live one | WHOLE_PERIOD | gone 50.00, now 50.00 | now 100.00 | **no** |
| 3 | an inactive Ownership with no end date, alone | WHOLE_PERIOD | gone 100.00 | refused unless excluded: `UNOWNED 2026-03-01..2026-03-31` | **no** |
| 4 | a joint Ownership entered incompletely (5000 bp only) | WHOLE_PERIOD | half 100.00 | refused: `SHARES_NOT_WHOLE` | **no** |
| 5 | joint shares summing to 10001 | WHOLE_PERIOD | a 50.00, b 50.00 | refused: `SHARES_NOT_WHOLE` | **no** |
| 6 | PRO_RATA, a sale timestamped 2026-03-16 13:00 UTC | PRO_RATA | buyer 48.39, seller 51.61 | buyer 51.61, seller 48.39 (the buyer owns the 16th: UTC days) | **no** |
| 7 | WHOLE_PERIOD, an Ownership starting 2026-03-01 13:00 UTC | WHOLE_PERIOD | nobody (the Unit is unbilled) | new 100.00 | **no** |
| 8 | WHOLE_PERIOD, a sale at 2026-03-01 10:00 UTC (seller ends, buyer starts) | WHOLE_PERIOD | seller 100.00 | buyer 100.00 | **no** |
| 9 | PRO_RATA, a gap: seller ends 03-10, buyer starts 03-20 (midnights) | PRO_RATA | buyer 57.14, seller 42.86 (the gap is split between them) | refused unless excluded: `UNOWNED 2026-03-10..2026-03-19`; with the exclusion, buyer 12 days, seller 9 days, 10 days' worth levied on nobody | **no** |
| 10 | PRO_RATA, a sale at midnight 2026-03-16 (the control) | PRO_RATA | buyer 51.61, seller 48.39 | buyer 51.61, seller 48.39 | yes |
| 11 | the same Person on two 5000 bp rows | WHOLE_PERIOD | p 100.00 | p 100.00 | yes |
| 12 | `ownerShare` never written (before step 6's backfill) | WHOLE_PERIOD | p 100.00 | p 100.00 | yes |
| 13 | C-8: a period held at UTC+3 local midnight (stored 2026-02-28 21:00Z..2026-03-30 21:00Z), sale 03-16 midnight UTC | PRO_RATA | buyer 51.61, seller 48.39 | buyer 48.39, seller 51.61 (the stored period is a day early; fixed by C-8 so the period is a UTC day and this case becomes row 10) | **no** |
| 14 | the weight's scale under WHOLE_PERIOD | WHOLE_PERIOD | the bare share (10000) | share × days (310000) | levies identical; `ownerWeightTotal` stored on the Levy (C-7) is on core's scale |

Rows 1, 4, 5: shares that aren't whole. Rows 2, 3: inactive Ownerships with no end date. Rows 6, 7, 8, 13: times that aren't midnight. Row 9: a gap. **Eleven of fourteen differ**, and in every one the stub billed someone PM's own data says does not hold the Unit, or billed the wrong day. The three that agree are the clean cases.

**Wired as the contract asks:** `UNOWNED` → the R6-B-1 exclusion (refused by default; levied on nobody under a recorded exclusion); `SHARES_NOT_WHOLE` and `NO_PERSON` → a refusal with the Units and days, before the run claims its period.

---

## 3. Every posting added or changed (for the ledger reviewer)

| Posting | Before (`9fad621`) | After | Where |
|---|---|---|---|
| **Levy issued** | Dr `LEVIES_RECEIVABLE` / Cr `FUND`, dated `Levy.periodStart`, `strict`, `bookRef = assoc:<id>`, two lines, Dr = Cr. | **Unchanged lines and date.** Both lines now carry `fundRef = assoc:<id>:fund` (C-6). The Levy itself now carries `unitAmountMinor`, `unitResidualMinor`, `ownerWeightTotal` (C-7; not a posting). | `levy-run.service.ts` `issueLevy`; `levy-posting-plans.ts` |
| **An excluded (unowned) part of a Unit's amount** (R6-B-1) | n/a (the run was refused) | **Posted nowhere.** It is levied on nobody: no Levy, no entry. The run records it (`exclusions[].amountMinor`, `excludedMinor`), and Σ Levies + `excludedMinor` = `totalMinor`. The Fund is credited Σ Levies only, so the association's fund is short of its budget by exactly the excluded amount. **This is R7-AS-1.** | `levy-run.service.ts` `runLevyRun`; `levy-apportionment.ts` `EXCLUDED` key |
| **Levy payment** | Dr bank / Cr `LEVIES_RECEIVABLE` (applied) / Cr `OWNER_CREDIT` (excess), dated `paidAt`. | **Lines unchanged. The date is `max(paidAt, notBefore)`**, where `notBefore` is set only by a correction (= the replaced payment's `cancelledAt`), so a back-dated replacement is never booked before the reversal of the payment it replaces (E-6). A plain payment is still dated `paidAt`. The receipt (`LevyPayment.paidAt`) keeps the owner's date. Every line carries `fundRef` (C-6). | `levy-payments.service.ts` `recordLevyPayment` |
| **Levy payment cancelled** | Reversal of the payment's entry at the cancel instant; Cash & Bank reversed; allocations kept ("no longer count"). | **Unchanged.** Adds `LevyReopening` rows in the same transaction (not a posting). The reversal's lines copy the original's `fundRef` (C-6); a payment posted before brief 9 has none, and its reversal has none, which the all-or-none rule allows. | `levy-payments.service.ts` `cancelLevyPayment` |
| **Company Books Start Date move** | `entriesBefore` reversed every automatic entry of the Company dated before the new date, association entries included; catch-up never re-posted them. | Reverses **Company-Book entries only**. A LATER move with any active association entry dated before the new date is refused by name, reversing nothing. | `books-start-change.service.ts` |
| **`writeEntry` (every posting)** | The entry's `bookRef` was the caller's, the lines' the derived one. | The caller's `bookRef`, if given, must equal the lines' Book, else `JournalRuleError`; one value is written on the entry and the lines. Then `assertFundsBalance` (C-6): no fund on a Company-Book line; an association entry all-or-none; Dr = Cr within each fund, in cents. | `books.service.ts` |
| **`postCashAndBank` (every Cash & Bank movement)** | Any `referenceType` into any Account of the Company. | An Account with a `bookRef` takes only `LEVY_PAYMENT` and `LEVY_PAYMENT_CANCEL`; anything else is `CashAndBankRuleError` (R6-E-1's second line). | `cash-and-bank-posting.service.ts` |
| **"Credit applied"** (Dr `OWNER_CREDIT` / Cr `LEVIES_RECEIVABLE`) | No writer. | **Still no writer.** Not added; noted for the ledger (A2 Q1). | |

No stored row is edited or deleted by any of this. The new models (`AssocLevyExclusion`, `AssocBudgetMonth`, `LevyReopening`, `AssocReconciliationResolution`) and the new fields are append-only; `LevyRun` is still updated only ISSUING → ISSUED.

---

## 4. Schema and shared files

- `prisma/schema.prisma`: fields at the end of `LevyRun` (`exclusions`, `excludedMinor`), `Levy` (`unitAmountMinor`, `unitResidualMinor`, `ownerWeightTotal`), `AssocReconciliation` (`leviedMinor`, `receivedMinor`, `cashRecordMinor`, `booksBankNowMinor`, `foreignCashCount`, `overAppliedMinor`, `checks`), each with a `// brief 9 AS` comment; the four new models in the `// ----- brief 9 AS -----` block. These are brief 8 models, so they are **not** in `FROZEN_RESPONSE_OMIT` (contract §4: hiding them would hide the exclusions and the reopened marker). `JournalLine.fundRef` (C-6) at the end of that pre-brief-8 model, with its comment.
- `src/architecture/area-register.ts`: the four new models, in the AS block.
- `src/lib/prisma-client-options.ts`: the existing `journalLine` key edited in place to `{ bookRef: true, fundRef: true }` (one key, as the contract says for B1's `ownership`), so `fundRef` is hidden from frozen responses.
- `code-area-map.ts`: no line added. Every new file is under `src/areas/assoc/**` or `src/services/books/**`, except `src/services/financial/association-account-pickers.test.ts`, which GU's folder rule `src/services/financial/**` (`b246a02`) maps; the check-without-merge confirms it (102/102, no unmapped file).
- Routes: AS's own `Levy.Routes.ts`, `LevyPayment.Routes.ts`, `AssociationStatement.Routes.ts` only wire controller functions. `src/routes/admin/index.ts` untouched.
- `module-switch.ts`, `digitalocean-spaces.ts`, `ownership-period.ts`, `apportion.ts`: untouched.

## 5. R6-E-1: where the filter sits

The picker is `GET /accounts` (`AccountController.listAccounts`). The Transfer is `BankDepositController.createBankDeposit` (both Accounts). PM payment validation is `PaymentController.createPayment` and `createBulkPayments`. Also filtered, because each picks a Cash & Bank Account for a PM movement: `ExpenseController` (create, update), `AdvanceController.createAdvance`, `owner-invoice.service.recordOwnerInvoicePayment`. Each is a one-line `...COMPANY_BOOK` with the `// brief 9 AS (R6-E-1)` mark (`r6e1.py`). The untraced paths are caught by `postCashAndBank`'s refusal, which is under every Cash & Bank movement in the system. The books' mixed-Book refusal stays as the third line (after the Books Start Date).

## 6. The mongo-backed tests, separately

Run with `TIER2_INDEX_TEST_URL="mongodb://127.0.0.1:27171/?replicaSet=rs0&directConnection=true"` and `TZ=UTC` (they gate on that variable, not `DATABASE_URL`; see "What in the brief is wrong", 4). Each file takes its own database on the mongod and drops its rows.

| File | On the parent `9fad621` (its own file) | `c352c41` | `ef2b01d` |
|---|---|---|---|
| `levy-run.mongo.test.ts` (C's: 42 Levies × 12 periods, concurrency, resume, strict gate; brought to UTC periods and the new refusals) | not run: C's fixtures predate the brief 9 refusals | 7/7 (298 s) | 7/7 (109 s) |
| `levy-payments.mongo.test.ts` (D's: a part payment across three periods then a correction; two concurrent payments for the last 100.00) | **2 failed**: `Argument \`basisPoints\` is missing.` | 2/2 (23 s) | 2/2 (22 s) |
| `assoc-statements-fund.mongo.test.ts` (E's: the Book, the statements, the reconciliation, the three one-cent injections) | **11 skipped** after the fixture failed the same way | 11/11 (133 s) | 11/11 (54 s) |

E-7's condition is met: all three seed through C's run and D's services against the real schema, and all three run green on a live mongod. They are not part of the default `vitest run` (skipped without the variable), so integration must set it.

---

## RUN-DECISIONS

1. **The exclusion's smallest reason is 10 characters** (`EXCLUSION_REASON_MIN`); sales' hold note asks for 20. A reason, not an essay.
2. **The excluded amount is levied on nobody** and posted nowhere (R6-B-1 says "exclude"; nothing says who pays). Shown on the run's record. The alternative, spreading it over the other owners, bills them for a flat they do not own. R7-AS-1 asks the owner.
3. **`IN_PROGRESS` answers HTTP 202**, with "being issued by another request; nothing was changed". The alternative, 200 "already issued", is C-9's defect.
4. **The Books Start Date refusal is not on the preview.** `previewStartDateChange`'s response is a frozen PM response (ADR-018); the refusal names the count and date when the change is attempted.
5. **E-6 is fixed by dating the replacement's posting no earlier than the reversal**, not by dating the reversal at the original `paidAt`: a reversal dated in the past would move every closed balance in between. The receipt keeps `paidAt`.
6. **The CASH tie sums `AccountTransaction` rows**, not `Account.balance` (a float running balance updated in place). Both are "the Cash & Bank record"; the rows are the one that cannot drift.
7. **A resolution needs a later MATCHED run** (`createdAt` later, `periodEnd` ≥ the mismatch's). A MISMATCH resolved by assertion alone would be the silent clear E-10 forbids.
8. **`utc-period.ts` wraps PM's period helpers** rather than re-implementing them, so the billing window and due-date rules keep one implementation.
9. **`findAssociationAccounts` is new beside `ensureAssociationAccounts`**, not a flag on it: a control reads, a posting ensures.
10. **The record-scope refusal is a marked stub of SW's** (404, `RECORD_OUT_OF_SCOPE`), named `RECORD_SCOPE_STUB` so integration finds it. 404 rather than 403 so a refusal reveals nothing about another association's record.
11. **The stub's two tests were rewritten on core**, with a third for what the stub never saw, rather than deleted with it.
12. **Web: vitest added as a dev dependency**, with a `vitest.config.mts` scoped to `lib/**` and `components/**`; the lockfile was regenerated by npm 11.2.0 (the diff is large because npm re-sorted it).
13. **C-6's all-or-none rule rather than "every association line must carry a fund".** A payment posted before brief 9 has no `fundRef`; its reversal (a cancellation after this lands) copies none, and must still post. So an association entry may carry a fund on every line or on none, never on some; the two production writers always stamp it. A direct caller that omits it is not refused: the gap is R7-AS-8.
14. **The fund ref is `assoc:<associationId>:fund`**, an opaque string like `bookRef`, not a Ledger Account id: the Fund is a dimension, not an account (C-6's point), and the Fund account stays an account.

## Round 7 candidates

- **R7-AS-1 (money, user-visible).** Under a recorded exclusion the excluded days' share of the budget is levied on nobody, so the association's fund receives budget − excluded. Who bears it: the association (as built), the other owners (a re-levy), or the Company that left the Unit unowned? Nothing in round 6 says.
- **R7-AS-2 (against an ADR, user-visible).** A Company Books Start Date move LATER than any association entry is refused until R6-C-3's per-association start date exists. A Company that opened its books after its associations were already levying cannot move its date past those levies. Is the refusal acceptable until step 8, or does the association's start date come forward?
- **R7-AS-3 (money, user-visible).** A correction's replacement is booked at `max(paidAt, cancelledAt)` while its receipt says `paidAt`. The owner statement prints "Payment received <paidAt> (recorded as a correction)" on the booked date. Confirm that reading with the owner.
- **R7-AS-4 (real data).** `FOREIGN_CASH` flags any Cash & Bank movement on an association's Account that no levy wrote. There is no document for association money that is not a levy (bank interest, a refund, a transfer in), so any such movement is a MISMATCH with no way to record it. Does association income other than levies exist in Phase 0?
- **R7-AS-5 (user-visible).** The levy notice as AS defined it (one owner, one Levy, one period). PM's rent Invoice print is the analogue; the owner may want one notice per owner per period across Units.
- **R7-AS-6 (irreversible).** `AssocBudgetMonth` claims are never released: a budget cannot be deleted (no path exists), so a mis-keyed budget blocks its months for good. A budget cancellation (a recorded, attributed record, like the deposit correction) is the fix if it is wanted.
- **R7-AS-7 (money).** Layer 3 (role) is SW's: who may record an exclusion, resolve a mismatch, or cancel a payment is not decided here. The exclusion and the resolution each require an attributed user; nothing yet says which users.
- **R7-AS-8 (money).** `fundRef` is stamped by the two production writers, and `writeEntry` balances per fund, but an association entry with no fund on any line is still accepted (RUN-DECISION 13: pre-brief-9 reversals need it). A reconciliation check `FUND_DIMENSION` (count association lines with no fund) would make the gap visible; it was not added because the existing mongo tests and probes post bare association lines and would all MISMATCH. Add it once every writer stamps the fund, or backfill `fundRef` on the existing association lines (a one-shot script, written but not run) and then require it.

## What in the brief is wrong

1. **Brief 9 B says "prove the levies are identical before and after."** They are not, and the contract's amendment already says not to claim it. Eleven of fourteen cases differ (§2), and the differences are the defect (C-2), not noise.
2. **Contract §0 says the architecture test is 82/82.** On GU's tip it is 102 (GU's report, line 41). Every AS check says 102/102.
3. **A1 C-2's minimal fix names `periodOwnersForAssociation` (`association.service.ts:318`).** That helper reads Ownerships held on the first day only (`ownershipsHeldOn`), which is the WHOLE_PERIOD reading; the run must see every row of the Unit for PRO_RATA and for the inactive-with-no-end-date case. The run calls `ownersForPeriod` directly, as the review's alternative says.
4. **The contract (change 18) says to run the `*.mongo.test.ts` files "against a live mongod" at integration.** They do not read `DATABASE_URL`: they gate on `TIER2_INDEX_TEST_URL` (`mongodb://127.0.0.1:<port>/?replicaSet=rs0&directConnection=true`) and pick their own database name. With `DATABASE_URL` alone every one is skipped and the run is green. The integration runbook should name the variable.
5. **A2 E-2's minimal fix says "the association Account's balance (or Σ its AccountTransactions)".** `Account.balance` is a float updated in place; the two are not equivalent after a crash between the two writes. The tie uses the rows (RUN-DECISION 6).
6. **The contract lists `src/services/books/levy-posting-plans.ts` under AS and the receipt/notice template under a web branch "from `spike/b8-e-assoc-statement-pdf`".** That web branch's tip is `d7ff2dd`, which has no levy documents at all; "the template" had to be defined, not amended. Done; the definition is R7-AS-5.
7. **Brief 9 D says the reconciliation "prints all four terms … rather than only passing or failing".** At `9fad621` the MISMATCH message already printed them (A2 Q5); what was missing was the MATCHED case and the row. Built for both.

---

## Summary

1. Every A1 (C-1 to C-9) and A2 (E-1 to E-11) defect is closed on `spike/b9-as-assoc-money`, each with a test that fails on `9fad621` (output quoted above) and passes after; C-1/E-4 and C-5/E-8 are one fix each.
2. C's period-rule stub is deleted; the run uses core `ownersForPeriod`; the difference table has 14 rows, 11 differ, `UNOWNED` is wired to the R6-B-1 exclusion and `SHARES_NOT_WHOLE` to a refusal.
3. R6-B-1: a recorded, attributed, per-period exclusion of unowned Units, on the run's record; the default stays a refusal; the excluded amount is levied on nobody (R7-AS-1).
4. A levy reopened by a cancellation is marked with its date in the list, the statement, the notice and the web statement.
5. The levy notice and receipt are defined, name their association in field, title and issuer, and are tested in the API (3) and the web template (5).
6. The reconciliation prints the identity with all four terms on every row, matched or not, plus six new ties (CASH, FOREIGN_CASH, FUND_LEVIED, BANK_RECEIVED, OVER_APPLIED, RUN_TOTAL), and mismatches stay listed until an attributed resolution points at a later MATCHED run.
7. R6-E-1: the association's Account is out of every PM picker, Transfer and payment path on `bookRef`, with `postCashAndBank`'s refusal under them and the books' refusal under that.
8. Layer 4 is in assoc's services with a marked stub of SW's refusal type.
9. Gates on every commit: golden master 31/31 identical, architecture 102/102 against GU @ `b246a02` without merging, tsc clean; the mongo-backed tests run on a live mongod and are reported separately (§6).
10. Open for the orchestrator: R7-AS-1 to R7-AS-8, RUN-DECISIONS 1 to 14; `RECORD_SCOPE_STUB` is replaced by SW's type at integration.

---

## Reopened after re-checks

**Re-checks:** `RECHECK-A1-levy.md` (8/9 fixed, C-6 partly: N-1) and `RECHECK-A2-reconciliation.md` (11/11 fixed; NEW-1, NEW-2), both against `ef2b01d`. The fixes are in commit `272f835` on `spike/b9-as-assoc-money`. The scripts are still only in `C:\dev\sukaan-wt\.as-scripts\` (new: `red-on-ef2b01d.sh`, which detaches `b9-as-parent` at `ef2b01d`, copies the test files in, runs them, removes them and puts it back at `9fad621`; `recheck-fixtures.py`, the one-shot editor of the fixtures). My mongod is 27171 again (`.mongo-b9-as`), stopped at the end.

Every test below **fails on `ef2b01d`** (`runs/red-recheck.txt`, the reviewers' tip) and **passes after** (`runs/full-c3.txt`). The parent line quoted is vitest's first assertion line for that test.

| # | Fix | Test (file > name) | On `ef2b01d` | After |
|---|---|---|---|---|
| **A1 N-1** (medium) | `books.service.ts` `assertFundsBalance` now takes `reversalOfId`. In an association's Book **every line must carry a `fundRef` starting with `<bookRef>:`** (the shape of `associationFundRef`); a missing one is refused ("An association entry carries a Fund on every line"), and one from outside the Book is refused by name ("Fund assoc:...bad:fund is not a Fund of the entry's Book assoc:..."). **None is allowed in one case only:** a reversal (`reversalOfId` set) whose lines all carry none, which is the reversal of a row posted before brief 9 (its lines are copied from the original, so "all none" is exactly "the original had none"). A Company-Book line still never carries one. The per-fund Dr = Cr check is unchanged. RUN-DECISION 13 and R7-AS-8 are superseded (below). | `association-book-guards.test.ts` > N-1 > "P13 (a): an association entry with no Fund on any line is refused" | `promise resolved "{ status: 'POSTED', ...(2) }" instead of rejecting` | pass |
| | | > "P13 (b): another association's Fund is refused by name" (`assoc:000000000000000000000bad:fund`) | `promise resolved "{ status: 'POSTED', ...(2) }" instead of rejecting` | pass |
| | | > "P13 (c): free text ('x') is refused; the association's own Fund posts" | `promise resolved "{ status: 'POSTED', ...(2) }" instead of rejecting` | pass |
| | | > "the one exception: the reversal of an entry posted before the Fund dimension (no Fund on any line) still posts, and carries none" (the control: pre-brief-9 rows seeded without `fundRef`, then `reverseJournalEntryById`) | passes on both | pass |
| **A2 NEW-1** (medium) | `reconciliation.service.ts` RUN_TOTAL now ties both ways: after the per-run sums, **every Levy with `periodStart` on or before `periodEnd` must name one of the counted runs**; otherwise the line `levy <number> (<period>, <amount> minor units) stands on no issued levy run` is a RUN_TOTAL problem. | `reconciliation.b9.test.ts` > NEW-1 and NEW-2 > "P5c: a levy with its journal that no run issued is a MISMATCH on RUN_TOTAL, named (fund = levied, so FUND_LEVIED alone agrees)" (an extra 77.00 Levy on pA with its Dr LR / Cr Fund entry; fund 477.00 = levied 477.00) | `expected [] to deeply equal [ 'RUN_TOTAL' ]` | pass |
| | | > "P5c with a counter-format number: RUN_TOTAL names it, and LEVY_NUMBERS sees it beyond the counter" | `expected [] to deeply equal [ 'RUN_TOTAL', 'LEVY_NUMBERS' ]` | pass |
| **A2 NEW-2** (low) | A new tie **`LEVY_NUMBERS`**, against an independent record: the association's levy-number counters (`DocumentNumberCounter` kind `ASSOC_LEVY`, period `<associationId>:<year>`), whose `lastNumber` moves only inside a Levy's own transaction and is never decremented. For each counter, the Levies numbered `LVY-<year>-...` must be **exactly the sequences 1..lastNumber, each held once**; the line names the counter, the count, the missing numbers, those beyond the counter, and duplicates. It is a tie of now with now (every date), like CASH. Stored on the row's `checks` and printed on every run. | `reconciliation.b9.test.ts` > NEW-1 and NEW-2 > "P5b: February's run deleted with its Levies, Journal Entries and lines is a MISMATCH on LEVY_NUMBERS (the counter stays at 4)" (every other tie agrees: fund 200.00 = levied 200.00, RUN_TOTAL clean; the line is `2026: counter at 4, 2 Levies; missing 2 (LVY-2026-00003, LVY-2026-00004)`) | `expected [] to deeply equal [ 'LEVY_NUMBERS' ]` | pass |
| | | > "the control: both runs intact, the counter at 4 and the Levies 1..4, LEVY_NUMBERS passes and is printed" | `expected undefined to deeply equal { check: 'LEVY_NUMBERS', ...(2) }` | pass |
| | | A2 E-3 > "a Levy deleted together with its Journal Entry and lines: MISMATCH on RUN_TOTAL" now expects `["RUN_TOTAL", "LEVY_NUMBERS"]` (the deletion is seen twice) | `expected [ 'RUN_TOTAL' ] to deeply equal [ 'RUN_TOTAL', 'LEVY_NUMBERS' ]` | pass |

**What LEVY_NUMBERS cannot catch is stated in `reconciliation-rules.ts`** (as P6 was): a deletion that also removes or rewinds the counter row, and a year in which no Levy was ever issued. A run deleted with its budget, its Levies, its journals and its counter can only be caught by a record outside this database (R6-E-4's bank statement, or the owners' own notices).

**Fixtures touched by N-1** (each posted bare association lines through `postJournalEntry`; each now stamps `accounts.fundRef`, and asserts the same amounts): `association-book-guards.test.ts` (`seedBooks`, the C-5 cases), `reconciliation.b9.test.ts` (the E-3 mis-post), `levy-payments.service.test.ts`, `levy-payments.mongo.test.ts`, `assoc-statements-fund.mongo.test.ts` (levies, payments, the credit application). The C-6 mixed-lines test now expects "on every line". **One fixture touched by NEW-1:** `assoc-statements-fund.mongo.test.ts` seeded Levies naming two run ids that had no `LevyRun` row; on the first live run RUN_TOTAL named all six as orphans (`runs/mongo-c3.txt`, 5 failed), which is the control working. The fixture now creates its two ISSUED runs (1000.00 over 3 Levies, nothing excluded), and "a levy document one cent high" now also fails RUN_TOTAL (its run no longer adds up), as it should.

**Item 4 (the Start Date race) was not built.** RUN-DECISION 16 says why.

### Gates for the re-check commit

| Commit | Golden master | Architecture (check-without-merge vs `b246a02`) | vitest | tsc | Mongo (27171) |
|---|---|---|---|---|---|
| `272f835` | 31/31 identical (slot 1, 15:30-15:32, run exit 0, compare exit 0; `golden-master-out/as-c3.compare.txt`) | 102/102, merge clean (`runs/arch-c3.txt`) | tsc clean; 1315 passed, 70 skipped, 1 timed out under load (`ownership-single-writer` at 5 s, as in c1; alone 4/4) (`runs/full-c3.txt`) | clean | 20/20: levy-run.mongo 7, levy-payments.mongo 2, assoc-statements-fund.mongo 11 (`runs/mongo-c3-final.txt`) |

### The mongo-backed tests, separately (re-check)

Run with `TIER2_INDEX_TEST_URL="mongodb://127.0.0.1:27171/?replicaSet=rs0&directConnection=true"` and `TZ=UTC`, on my own mongod (started with the harness's `local-mongo.ts up`, stopped after). 

| File | At `ef2b01d` (this tree's first live run, `runs/mongo-c3.txt`) | `272f835` (`runs/mongo-c3-final.txt`) |
|---|---|---|
| `levy-run.mongo.test.ts` (C's run, 12 periods, concurrency, resume, the refusals) | 7/7 | 7/7 (93 s) |
| `levy-payments.mongo.test.ts` (D's part payment and correction; two concurrent payments) | 2/2 | 2/2 (10 s) |
| `assoc-statements-fund.mongo.test.ts` (E's Book, statements, reconciliation, the one-cent injections) | **5 failed**: RUN_TOTAL named the seed's six Levies as orphans (their run ids had no `LevyRun` row), the control doing its job | 11/11 (36 s), with the fixture's two ISSUED runs |

Not part of the default `vitest run` (skipped without the variable): integration must set `TIER2_INDEX_TEST_URL`, as before.

### RUN-DECISIONS (continued)

15. **NEW-2 is tied to the levy-number counter, not to `AssocBudget`.** The re-check's suggestion ("each budget with `periodStart` on or before `periodEnd` must have an ISSUED run") would make a budget whose run has simply not been run yet a MISMATCH (a March budget keyed on 20 February, reconciled on 1 March), which is a normal state. The counter is advanced only inside the Levy's own transaction and never decremented, so "the Levies are exactly 1..lastNumber" is true of every legitimate state, including an interrupted and resumed run (P3 to P6 in A1).
16. **The Start Date race (A1's residual) is left as stated, not narrowed.** The levy run and the settings update write different rows, so on MongoDB's snapshot isolation a re-check of `associationEntriesBefore` inside the settings-update transaction does not conflict with a levy committing beside it: it narrows the window to that one transaction, it does not close it. And the reversals of step 2 would already have run in their own transactions, so a refusal there would leave the Company's entries reversed with the date unmoved and no catch-up, a worse state than the residual (one association entry dated before the Company's date, which nothing reverses or miscounts). Closing it needs a shared write (the run touching the `BooksSettings` row) or the per-association start date (R6-C-3), both round 7.
17. **RUN-DECISION 13 is superseded** by N-1: an association entry carries a Fund on every line, of its own Book, and "none" is accepted only on the reversal of a row that had none. **R7-AS-8 is closed** by the same fix: no backfill is needed, because every writer stamps the Fund and the pre-brief-9 rows reverse as they are. A `FUND_DIMENSION` reconciliation check is still not added (the pre-brief-9 rows would MISMATCH forever); it belongs with a backfill, if one is ever wanted.

### Summary of the reopening

1. N-1 closed: every association-Book line must carry a Fund of its own Book; the reviewer's P13 (no fund, another association's fund, "x") is refused, and only the reversal of a pre-brief-9 row posts without one.
2. NEW-1 closed: a Levy that no counted run issued fails RUN_TOTAL by name (P5c), so the tie now runs from runs to Levies and from Levies to runs.
3. NEW-2 closed: LEVY_NUMBERS ties the levy-number counter to the Levies 1..lastNumber (P5b); what it cannot see (the counter deleted or rewound with the run) is stated in the rules file.
4. Each fix has tests that fail on ef2b01d and pass on 272f835; gates: golden master 31/31 identical, architecture 102/102 without merging, tsc clean, vitest 1315 passed, mongo 20/20 live on 27171.
5. Not built: the Start Date race (RUN-DECISION 16); open for the orchestrator: RUN-DECISIONS 15 to 17, R7-AS-8 closed, RUN-DECISION 13 superseded.
