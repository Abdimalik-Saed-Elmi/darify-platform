# Review A2: section E's three-way reconciliation and the association Book

**Reviewer:** ledger reviewer (Brief 9). I did not write any of this code.
**Code reviewed:** sukaan-api `spike/three-lines-integration` @ `9fad621`. E's own branch is `spike/b8-e-assoc-statements-fund` @ `b05c6b1`. The lift in `91249f7` is unchanged at the tip (`git diff --stat 91249f7 9fad621` on the three files is empty).
**Worktree:** `C:\dev\sukaan-wt\b9-rev-e` (detached at `9fad621`, `npm ci`, `npx prisma generate`). No tracked file was edited.
**mongod:** 127.0.0.1:27161, dbpath `C:\dev\sukaan-wt\.mongo-b9-rev-e`. Stopped at the end.
**Read first:** CONTEXT.md, every ADR in `docs/decisions/` (ADR-001, 009, 010, 045, 046, 048 in full), E's report, and round 6 R6-E-1 and R6-C-2.

**Probes.** I wrote one untracked vitest file, `src/areas/assoc/zz-review-e-probe.mongo.test.ts`, ran it on my mongod, and deleted it before the golden-master run. `git status --porcelain` was empty afterwards. A copy is kept at `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\zz-review-e-probe.mongo.test.ts`.
- Every probe goes through the real services: D's `recordLevyPaymentNow` and `correctLevyPaymentNow`, books' `postJournalEntry`, `postCashAndBank` and `changeBooksStartDate`, and E's `associationAccounts` and `runAssocReconciliation`.
- The levies are posted with exactly C's posting (`levy-run.service.ts:254-271`: Dr Levies Receivable / Cr Fund, dated `periodStart`, `strict`, `bookRef`).
- The fixture is one association whose bank is its own Cash & Bank Account, two owners, and four 100.00 levies (January and February).
- Results are given in minor units unless a line says otherwise.

| Probe | What happens | bank | fund | arrears | credit | books LR | books OC | Cash & Bank Account balance | Result |
|---|---|---|---|---|---|---|---|---|---|
| P1 | A pays 200.00 in full; B part-pays 50.00, then pays 200.00 by gateway (50.00 over) | 45000 | 40000 | 0 | 5000 | 0 | 5000 | 45000 | MATCHED (right). Company `getLedgerTotals` byte-equal before and after: `true` |
| P2 | A pays 200.00, then cancels it (reversal dated today, after the period end) | 20000 | 40000 | 20000 | 0 | 20000 | 0 | **0** | MATCHED as at 03-31 (right for that date). D's own `levyArrears` now says 400.00 is owed, while E's register says 200.00 |
| P3 | B pays 200.00, then a correction with a 150.00 replacement dated the original `paidAt` | 55000 | 40000 | **−15000** | 0 | **−15000** | 0 | 15000 | **MATCHED, with a negative receivable** (E-6) |
| P4 | A pays 200.00; then 750.00 of rent lands in the association's Account with no journal (the PM path before the Books Start Date) | 20000 | 40000 | 20000 | 0 | 20000 | 0 | **95000** | **MATCHED** (E-2) |
| P5 | A levy hard-deleted together with its Journal Entry and lines | 5000 | 30000 | 25000 | 0 | 25000 | 0 | 5000 | **MATCHED** (E-3) |
| P6 | One cheque recorded twice, and a 2,000 payment keyed as 20,000 | 40000 | 40000 | 0 | 0 | 0 | 0 | 40000 | **MATCHED** (E-3; inherent without a bank statement) |
| P7 | The Company moves its Books Start Date from 2026-01-01 to 2026-02-15 | 0 | 0 | 20000 | 0 | 0 | 0 | 20000 | MISMATCH. **5 association entries were reversed by a Company action** (E-4) |
| P8 | The association's `moneyAccountId` changed to a new Account (`amendAssociationDetails`) | **0** | 40000 | 20000 | 0 | 20000 | 0 | 20000 (old) | **False MISMATCH** (E-5) |
| P9 | A pays 200.00 on 02-10 and cancels it on 03-05; run as at 02-28, then as at 03-31 | 20000, then 0 | 40000 | 20000 | 0 | 20000, then 40000 | 0 | 0 | 02-28 MATCHED; **03-31 false MISMATCH**: THREE_WAY −200.00 and RECEIVABLE +200.00 (E-1) |
| P10 | A pays 200.00; then a journal Dr bank 500.00 / Cr fund 500.00 in the association's Book | 70000 | 90000 | 20000 | 0 | 20000 | 0 | 20000 | **MATCHED** (E-3) |
| P10b | The same, then `moneyAccountId` cleared | 0 | 90000 | … | | | | | MISMATCH, and a PostingFailure row `ASSOC_RECONCILIATION_MISMATCH` with `sourceId` = the row (the alarm works) |

---

## Question 1: is the identity right?

**Verdict: REJECT.**

**The algebra.** E checks THREE_WAY `bank = fund − arrears + ownerCredit`, plus RECEIVABLE (books LR = arrears), OWNER_CREDIT (books OC = credit) and BOOK_BALANCE (`reconciliation-rules.ts:218-258`).
- The association's Book has exactly four accounts: bank, Levies Receivable, Fund and Owner Credit (`association-accounts.ts:53-57` plus the bank).
- So BOOK_BALANCE says `bank + LR − fund − OC = 0`, which is `bank = fund − LR + OC`.
- Put RECEIVABLE and OWNER_CREDIT into that, and you get THREE_WAY.

So **THREE_WAY can only fail when another check also fails.** It adds no information while the Book has four accounts. The control is really two ties between the documents and the journal (LR and OC) and a balance check. `writeEntry` already enforces that balance per entry, in cents.

As an accrual reading of ADR-045 ("bank = Σ fund = Σ owner balances and liabilities"), the identity is right. R6-C-2 approves it. As a control, it is incomplete.

**Legitimate states:**
- **Levies, part payments, overpayment credit:** they hold (P1).
- **A cancel or a correction:** they **do not hold.** E's document side counts cancelled payments. A legitimate cancel gives a false MISMATCH once the cancel date is inside the period (P9, **E-1**).
- **A correction with a back-dated replacement** MATCHES on a negative receivable (P3, **E-6**).
- **A change of the association's bank Account** gives a false MISMATCH (P8, **E-5**).
- **"Credit applied"** (Dr OC / Cr LR, dated the levy's `periodStart`) **has no writer at the tip.** No production code posts it (`grep ownerCreditId src` finds only D's overpayment line, `levy-posting-plans.ts:47`). It exists only in E's stub test. So that state is untested against a real writer.

**Real errors that leave every term agreeing.** I constructed four, and each MATCHED on a real mongod:
- **A mis-posted entry that moves bank and fund together** (P10). Bank is 500.00 above the cash record, and the fund is 500.00 above Σ levies, but the result is MATCHED.
- **A levy deleted together with its journal** (P5). Nothing ties the levies to `LevyRun.totalMinor` or `levyCount`, which are stored when the run claims its period (`schema.prisma:4088-4089`).
- **Cash in the association's account that the journal never saw** (P4). This is the R6-E-1 path, and it is described under E-2.
- **A duplicated or mistyped payment** (P6). Documents and journal are written by the same call from the same input, so they agree with each other. This one is inherent until a bank statement is imported (E's R6-E-4).

Two of the four cases the brief named are blocked upstream, so they are not defects here:
- **Money in another association's account:** D refuses any account but the association's own (`levy-payments.service.ts:178-183`). `ensureAssociationBank` refuses an Account held by another Book (`association-accounts.ts:113-114`).
- **A payment allocated to another association's levy:** D's allocation reads `levy.findMany({ associationId })` (`levy-payments.service.ts:107-114`). If such an allocation did exist, E's register would drop it from the payer's association as credit (`owner-balances.ts:48-50`), and RECEIVABLE and OWNER_CREDIT would fail there. It would be caught.

## Question 2: do any terms share a source?

**Verdict: REJECT.**

| Term | Source | Shares with |
|---|---|---|
| bank | JournalLine, association Book, the current bank Ledger Account (`reconciliation.service.ts:43-53, 79`) | fund, LR and OC (the same query, the same entries) |
| fund | JournalLine, the same query (`:80`) | bank |
| arrears, credit | Levy, LevyPayment, LevyAllocation (`:57-73`) | D's posting call writes these documents **and** the journal in one transaction (`levy-payments.service.ts:216-275`), with the same dates and amounts |

- **bank and fund are never compared with anything outside the journal.** No term reads the Cash & Bank record (`Account.balance`, `AccountTransaction`), and no term reads Σ levy documents against the fund. So any entry that moves bank and fund together, or moves cash without a journal, cannot be seen (P10, P4).
- **THREE_WAY is implied by the other three checks** (Question 1).
- **The documents and the journal take their dates from the same caller,** so a dating error in D shows on both sides at once (P3).
- E's own mongo test asserts the ties that would close this gap: "Σ levied = fund credits in the period; Σ paid = bank debits" (E's report, line 177). But they are test assertions, not checks in the control.
- `NOT_INTEGER` can never trip. The journal sides go through `toCents = Math.round(n*100)` (`journal-rules.ts:22`), and the document sides are Prisma `Int`. It is harmless, but it checks nothing.

## Question 3: the Company Book

**Verdict: REJECT** (because of E-4). The Company's trial balance itself is unchanged.

**What holds:**
- `COMPANY_BOOK = OR[{bookRef:null},{bookRef:{isSet:false}}]` (`books.service.ts:60`) is right for both a null field and an unset one.
- Nothing writes `bookRef: null` explicitly. `writeEntry` and `createLedgerAccount` only spread it when it is set (`books.service.ts:417, 175`).
- `getLedgerTotals` (`:650-668`) feeds the TB, Balance Sheet, P&L and health check, and it is filtered.
- P1: the Company's `getLedgerTotals` is byte-equal after association activity.
- The golden master's `04-trial-balance/*` is identical (Question 4).
- A PM payment after the Books Start Date into the association's Account is refused as mixing two Books, and it rolls back with the payment (`books.service.ts:389-394`, inside the payment transaction at `PaymentController.ts:555-570`).

**Company paths that still see or touch association entries:**
- **`books-start-change.service.ts:32` `entriesBefore` has no Book filter.** Its count shows on the Company's Books Start Date preview (`toReverse`), and `changeBooksStartDate` **reverses association entries** (`:103-110`). P7: 5 of 5 reversed entries were association entries. (**E-4**)
- **PM's Cash & Bank list** (`AccountController.ts:28-35`) shows the association's Account and balance as a Company account. **PM payment validation** (`PaymentController.ts:660-668`) accepts it. R6-E-1 chose option (b), hide it from PM's pickers, and that is not built at `9fad621`. (**E-11**)
- **Books Settings** reads every Account for names (`accounting.service.ts:201-204`), and the "first activity" hint (`accounting.service.ts:87`) reads association Cash & Bank movements. Both are cosmetic.

**Company entries missed because of the filter:** none. `accounting-reports.service.ts:212`, the health check's Cash & Bank list, now leaves out association Accounts. That is correct, but with E-2 it leaves money that PM put in the association's Account visible to **neither** the Company's health check **nor** the association's reconciliation.

## Question 4: the statement lift

**Verdict: ACCEPT.**

**The arithmetic, line by line** (`git diff 91249f7~1 91249f7`):
- **Owner ledger:** before, `round(b + delta)` with `delta = ±amount`. After, `round(b + credit − debit)` with the side that does not apply set to 0. `x + a − 0 ≡ x + a`, and `x + 0 − a ≡ x + (−a)` in IEEE 754, including when x is −0. The rounding function and the starting balance of 0 are the same.
- **Tenant statement:** the same comparator for the in-place sort, the same `round2` at each step and on the totals, and the same closing balance when there are no lines.
- E's replay test (`statement-lines.test.ts`, 2000 lines, `Object.is`) passes. I re-ran it: 4/4.
- **Golden master** at `9fad621`, from my own run (slot held, mongod 27161, hook `scripts/phase0-through-step7.ts`, `--from-seed b8-int/golden-master-out/t2-seed`, compared with `three-base/golden-master-out/base-steps`): **31/31 files identical, compare exit 0** (the log confirms "restored seed … t2-seed (taken at code 676528b); candidate code 9fad621" and the hook ran). The Owner Ledger files `03-owner-statement/*` and the TB files `04-trial-balance/*` are byte-identical.

**Condition (not a defect).** The golden master pins the Owner Ledger (`03-owner-statement/*`). It does **not** pin the tenant statement: no file in `base-steps` comes from `getTenantStatementReport`. For that one, the proof is the replay test and the algebra above, and both are sufficient.

## Question 5: the alarm

**Verdict: ACCEPT WITH CONDITIONS** (E-10).

**What holds:**
- A mismatch writes an `AssocReconciliation` row, and then `raisePostingFailure` writes the tagged log line and a PostingFailure row (`reconciliation.service.ts:96-127`). P10b shows the row: `ASSOC_RECONCILIATION_MISMATCH`, `sourceId` = the reconciliation row.
- The message prints all four terms (`reconciliation-rules.ts:232`), as R6-C-2 asks. The row stores every side.
- Neither model has an update or delete path anywhere in `src` (`grep postingFailure\.|assocReconciliation\.`). Nothing can clear it silently.

**What is missing:**
- **Visible:** nothing in `src` reads `PostingFailure`. There is no endpoint and no screen. The alarm is a log line plus a row that only someone with database access sees.
- A later MATCHED row sits above the MISMATCH in `GET /reconciliations` (`listAssocReconciliations` sorts by `createdAt` desc). Nothing records who resolved the mismatch, why, or by which correcting document.
- Nothing blocks a period close, because none exists (R6-E-6).

---

## Defects

**Total: 11** (5 HIGH, 4 MEDIUM, 2 LOW).

| # | Severity | Defect | Evidence | Minimal fix |
|---|---|---|---|---|
| **E-1** | HIGH | The document side counts cancelled levy payments and their allocations. D cancels by a Reversal and keeps the allocations, which "no longer count" (`levy-payments.service.ts:312-331`, `paidByLevy` :86-101). E's register ignores `status` and `cancelledAt` (`reconciliation.service.ts:62-65`, `owner-balances.ts:49, 71`). So a legitimate cancel or correction gives a false MISMATCH, and the owner statement (`owner-statement.service.ts:89`) shows a payment that was cancelled. E's register and D's `levyArrears` give different arrears for the same owners. | P9 (as at 03-31: THREE_WAY −200.00, RECEIVABLE +200.00); P2 (D 400.00 against E 200.00) | Select `status` and `cancelledAt`. A payment and its allocations count while `paidAt ≤ asOf < cancelledAt`. Add a real-mongod test that cancels and corrects through D's services. |
| **E-2** | HIGH | The bank term is the journal, never the Cash & Bank record. Cash that reaches the association's Account without a journal is invisible. PM's `createPayment` writes the AccountTransaction, then `recordPaymentInBooks`, which is non-strict and returns SKIPPED before the Books Start Date (`PaymentController.ts:555-570`, `books.service.ts:470-473`). | P4: MATCHED, with the books' bank at 200.00 and the Account balance at 950.00 | Add a CASH tie: the association Account's balance (or Σ its AccountTransactions) = Σ bank lines. Also flag any AccountTransaction on that Account whose `referenceType` is not a levy type (LEVY_PAYMENT, LEVY_PAYMENT_CANCEL). AccountTransaction has only `createdAt`, so run the reference check over every row, not by business date. |
| **E-3** | HIGH | THREE_WAY is implied by the other checks in a four-account Book. Neither bank nor fund is tied to the documents. Levies have no completeness check against their run. So an entry that moves bank and fund together, or a levy deleted together with its journal, passes. | P10, P5 (MATCHED); P6 (inherent) | Add FUND_LEVIED: fund (Cr−Dr) = Σ counted `Levy.amountMinor`, less approved spending documents once they exist. Add BANK_RECEIVED: Σ bank debits − credits = Σ counted live payments. Add RUN_TOTAL: for each counted LevyRun, Σ Levy = `totalMinor` and count = `levyCount`. Record that a bank-statement import (R6-E-4) is still the only cure for P6. |
| **E-4** | HIGH | A Company action rewrites association Books. `entriesBefore` has no `COMPANY_BOOK` (`books-start-change.service.ts:32`), so moving the Company's Books Start Date later reverses association levy and payment entries (`:103-110`). The catch-up is PM-shaped and never re-posts them. This breaks "an association is its own Book" and ADR-045 control 1. | P7: `toReverse` 5, reversed 5, and all 5 in `bookRef = assoc:…` | Add `...COMPANY_BOOK` to `entriesBefore`, plus a test that association entries survive a Company start-date move. The association Book's own start rule is a separate decision. |
| **E-5** | MEDIUM | The bank side reads only the Ledger Account of the current `Association.moneyAccountId` (`reconciliation.service.ts:79`). `amendAssociationDetails` may change or clear that field (`association.service.ts:127`), and the old bank's lines stay in the Book. | P8, P10b: false MISMATCH with the bank at 0.00 | Make bank = Σ over every Ledger Account in the Book with `cashAndBankAccountId` set. Or refuse a change of `moneyAccountId` once the Account has posted, unless a transfer is recorded. |
| **E-6** | MEDIUM | The document side has no check that a levy is not over-applied, so a correction whose replacement is back-dated (to the original `paidAt`) while the reversal is dated the cancel day MATCHES, with a negative receivable for the periods in between. Both sides take D's dates. | P3: arrears −150.00 = books LR −150.00, MATCHED | In the register, as at each date, Σ counted allocations ≤ `Levy.amountMinor`; a breach is a MISMATCH. For D: date the replacement's posting no earlier than the reversal, or date the reversal at the original `paidAt`. Joint E/D. |
| **E-7** | MEDIUM | E's real-mongod test, the only proof of control 4 and of the three one-cent injections, fails at `9fad621`. Its stubs predate C and D's schema (`assoc-statements-fund.mongo.test.ts:55`: "Argument `basisPoints` is missing"), so all 11 tests are skipped. D's `levy-payments.mongo.test.ts:70` fails the same way. The integration's "1,260 passed, 67 skipped" never ran them. | My run on 27161: 2 files failed and 11 tests skipped | Seed through C's run and D's services against the real schema, and run the `*.mongo.test.ts` files at integration with a mongod. |
| **E-8** | LOW | `writeEntry` lets the caller's `bookRef` override, on the JournalEntry, the Book derived from the lines (`books.service.ts:433` after `...book` at :418). An entry and its lines can carry different Books, and the Company journal-entry counts filter on the entry. | Code reading. C passes the matching value today (`levy-run.service.ts:269`). | Refuse when `input.bookRef` is set and differs from `bookOfLines`. |
| **E-9** | LOW | The reconciliation's "reads only" side calls `ensureAssociationAccounts`, which can create accounts and move a Company bank mirror into the Book (`association-accounts.ts:131, 136, 156`). A control writes to what it checks. | `reconciliation.service.ts:34-40` | Look the accounts up read-only by `uniqueKey`. A missing account is a MISMATCH, never a create. |
| **E-10** | MEDIUM | The alarm is stored and append-only, but nothing in `src` reads PostingFailure, so it is not visible to staff. A later MATCHED row replaces the MISMATCH at the top of the list, with no resolution record. No close gate exists (R6-E-6). | `grep postingFailure\.` shows the create only | A list of unresolved `ASSOC_RECONCILIATION_MISMATCH` rows per association, and an append-only resolution row (who, why, which correcting document) that a later MATCHED run must reference. |
| **E-11** | HIGH | R6-E-1 option (b) is not built. PM's Cash & Bank list and PM payment validation accept the association's Account (`AccountController.ts:28-35`, `PaymentController.ts:660-668`). This is the entry path for E-2. | Code reading at `9fad621`; the `COMPANY_BOOK` uses are listed in Q3 | Filter `bookRef` Accounts out of PM's pickers and validation, and refuse a PM `referenceType` into a `bookRef` Account in `postCashAndBank`. Keep the books' mixed-Book refusal as the second line. |

**Non-negotiables.**
- Fund on every line, and each fund balancing: the fund is an account, and BOOK_BALANCE holds.
- Deposits and owner money not income: the fund and owner credit are liabilities.
- Nothing deleted: no delete path was found. P5 needed a raw delete.
- **The association-as-its-own-Book rule is broken by E-4,** and **"historical runs are never recomputed" is breached by E-4** too: a Company date move reverses closed association history.
- None of the fixes above deletes or edits a stored row.
