# Recheck A2: the reconciliation defects E-1 to E-11 on `spike/b9-as-assoc-money` @ `ef2b01d`

**Reviewer:** ledger reviewer (Brief 9), the author of `REVIEW-A2-reconciliation.md`. I did not write the fixes.
**Code:** sukaan-api `ef2b01d`: commits `c352c41` (A1/A2 fixes) and `ef2b01d` (C-6, the Fund on every line). I read them against `AS-report.md`.
**Worktree:** `C:\dev\sukaan-wt\b9-rev-e`, detached at `ef2b01d`, with `npx prisma generate`. `git status --porcelain` is empty, and no tracked file was edited.
**mongod:** 127.0.0.1:27161, dbpath `C:\dev\sukaan-wt\.mongo-b9-rev-e`. Stopped at the end. I skipped the golden master, as instructed.

**How the probes were run**
- My probes P1 to P10b ran again on my own mongod, through the same real services as in the review. The probe file was untracked and has been deleted.
- **Changes to the fixture**, all forced by the new code, not by me:
  - each month's levies now belong to a real ISSUED `LevyRun` (20,000 total, 2 levies), so that RUN_TOTAL has something to check;
  - the owners are real `Person` rows, because layer 4 refuses a payer from outside the Company;
  - every cancel names its `associationId`;
  - the levy and mis-post lines carry `fundRef` (C-6).
- **Two new probe variants:**
  - P5b deletes a whole run, with its levies and journals;
  - P5c adds one levy, with its journal, that no run issued.
- **The scratchpad copy** at `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\zz-recheck-e-probe.mongo.test.ts` is the first adapted version. The final fixture edits listed above (the Persons, `associationId` on the cancels, P5b and P5c on clean fixtures) were made in the worktree copy, and that copy was deleted.

## Probe results at `ef2b01d`

The amounts are in minor units. "Indep." means the new independent sides: levied, received, the cash record, and the books' bank now.

| Probe | Status | Failed checks | Key terms | At `9fad621` | Verdict |
|---|---|---|---|---|---|
| P1 full, part and gateway overpayment | MATCHED | none | bank 45000 = received 45000 = cash 45000; fund 40000 = levied 40000 | MATCHED | right. The Company `getLedgerTotals` is byte-equal: `true` |
| P2 cancel, reversal after the period end | MATCHED | none | as at 03-31, received 20000; now, books bank 0 = cash 0 | MATCHED | right |
| P3 correction with a back-dated 150.00 replacement | MATCHED | none | arrears **0** (it was −15000); the replacement counts from the cancel instant | MATCHED with a negative receivable | **fixed** |
| P4 PM `PAYMENT` into the association's Account | the post is **REFUSED**: "Association bank is an association's account; it takes only that association's levy payments" | n/a | n/a | MATCHED (cash 950.00 against bank 200.00) | **fixed** at the entry |
| P4 bypass: a raw AccountTransaction of 750.00 | **MISMATCH** | CASH, FOREIGN_CASH | books bank now 20000 ≠ cash record 95000; 1 foreign movement | MATCHED | **fixed** in the control |
| P5 one levy deleted with its journal | **MISMATCH** | RUN_TOTAL | "run 2026-01-01: 1 of 2 Levies, 10000 + excluded 0 != budget 20000" | MATCHED | **fixed** |
| P5b a whole run deleted with its levies and journals | **MATCHED** | none | fund 20000 = levied 20000; no run left to check | not probed | **NEW-2** |
| P5c an extra levy and journal with no run behind it | **MATCHED** | none | fund 47700 = levied 47700; RUN_TOTAL loops over runs only | not probed | **NEW-1** |
| P6 one cheque recorded twice, and a mistyped amount | MATCHED | none | every side agrees | MATCHED | inherent; now stated in `reconciliation-rules.ts` (R6-E-4) |
| P7 the Company's Books Start Date moved to 02-15 | the move is **REFUSED**: "5 association Journal Entries are dated before 2026-02-15 …"; preview `toReverse` 0; 0 reversals in the Book | MATCHED afterwards | n/a | 5 association entries reversed | **fixed** |
| P8 `moneyAccountId` changed | MATCHED | none | bank 20000 (the old bank's lines still count) | false MISMATCH | **fixed** |
| P9 cancelled 03-05, run as at 02-28 and 03-31 | MATCHED and MATCHED | none | 03-31: received 0, arrears 40000 = books LR 40000 | 03-31 false MISMATCH | **fixed** |
| P10 Dr bank 500.00 / Cr fund 500.00 | **MISMATCH** | FUND_LEVIED, BANK_RECEIVED, CASH | fund 90000 ≠ levied 40000; bank 70000 ≠ received 20000; books bank 70000 ≠ cash 20000 | MATCHED | **fixed** |
| P10b `moneyAccountId` cleared, no mis-post | MATCHED | none | bank 20000 | false MISMATCH | **fixed** |
| P10 alarm | 2 `ASSOC_RECONCILIATION_MISMATCH` PostingFailure rows; `listUnresolvedMismatches` returns 2 | n/a | n/a | only the row, no reader | **fixed** |

**Tests from AS, run on my mongod (27161).** `assoc-statements-fund.mongo`, `levy-payments.mongo`, `levy-run.mongo`, `reconciliation.b9`, `association-book-guards` and `association-account-pickers`: **6/6 files, 48/48 tests passed, none skipped.**

## The specific questions

**Do P4, P5, P6 and P10 now fail the reconciliation?**
- **P4: yes**, two ways. PM's movement is refused at `postCashAndBank`, so it never lands. A movement that bypasses that refusal fails CASH and FOREIGN_CASH.
- **P5: yes**, on RUN_TOTAL.
- **P10: yes**, on FUND_LEVIED, BANK_RECEIVED and CASH.
- **P6: no, and it cannot.** One wrong input to D's single transaction writes the document, the cash row and the journal together. The rules file now states this, and names a bank-statement import (R6-E-4) as the only cure. I accept that statement.

**Are the terms now independent sources (E-3)?** **As records, yes. As inputs, no.**

| Term | Tied to |
|---|---|
| bank (journal) | LevyPayment documents (BANK_RECEIVED) and AccountTransaction rows (CASH, FOREIGN_CASH) |
| fund (journal) | Levy documents (FUND_LEVIED) |
| receivable and owner credit | the register |
| levies | their LevyRun (RUN_TOTAL) |

- A write that touches **any one** of the journal, the documents or the cash record now fails at least one check. P4 bypass, P5 and P10 prove it.
- THREE_WAY is still implied by the other checks. The rules file now says so. It is kept as the printed four-term identity, which R6-C-2 asked for.
- **What is not independent:** C writes both the Levy and the LevyRun, and D writes the payment, the cash row and the journal, each in one transaction from one input. So the control cannot catch an error that is already in that input (P6).
- RUN_TOTAL ties levies only to runs that exist. It does not tie runs to budgets, or levies to runs (NEW-1, NEW-2).

## Status of E-1 to E-11

| # | Status | Evidence |
|---|---|---|
| E-1 cancelled payments counted | **FIXED** | P9 (03-31 MATCHED); P2; `owner-balances.ts` counts a payment from `paymentCountsFrom` until `cancelledAt`; `reconciliation.b9` E-1 |
| E-2 bank never tied to the cash record | **FIXED** | P4 bypass fails CASH and FOREIGN_CASH; the tie sums AccountTransaction rows, not the float balance (a sound choice) |
| E-3 bank and fund untied; levy completeness | **FIXED** (with NEW-1 and NEW-2 as residual gaps in RUN_TOTAL) | P10 and P5 fail; P6 stated as inherent |
| E-4 a Company start-date move rewrites association Books | **FIXED** | P7: refused by name; preview 0; `entriesBefore` takes `COMPANY_BOOK` |
| E-5 bank reads only the current `moneyAccountId` | **FIXED** | P8 and P10b MATCHED; bank = Σ every Cash & Bank Ledger Account of the Book |
| E-6 back-dated replacement; no over-application check | **FIXED** | P3: arrears 0, not negative; OVER_APPLIED is on the row; the replacement's posting is dated `max(paidAt, notBefore)` |
| E-7 the mongo tests broken at integration | **FIXED** | 48/48 on my mongod, nothing skipped. **Condition:** integration must set `TIER2_INDEX_TEST_URL`, or they skip again |
| E-8 caller `bookRef` overrides the lines' Book | **FIXED** | `books.service.ts:450-451` refuses a mismatch; `association-book-guards` C-5 |
| E-9 the control writes what it checks | **FIXED** | `findAssociationAccounts` (`association-accounts.ts:197-218`) is read-only; `reconciliation.service.ts` uses it |
| E-10 alarm not visible; no resolution record | **FIXED** | `GET …/reconciliations/unresolved` and `POST …/:id/resolve` (`AssociationStatement.Routes.ts:21-22`); P10 lists 2; a resolution needs a later MATCHED run (AS RUN-DECISION 7) |
| E-11 R6-E-1(b) not built | **FIXED** | `COMPANY_BOOK` at 15 marked sites in 6 PM files, plus the `postCashAndBank` refusal (P4) |

**Fixed: 11/11.**

## New findings

| # | Severity | Finding | Evidence | Minimal fix |
|---|---|---|---|---|
| **NEW-1** | MEDIUM | RUN_TOTAL loops over the LevyRuns that exist. A Levy whose `levyRunId` matches no counted run is never checked, so an extra levy charged to an owner, posted with its journal, MATCHES. FUND_LEVIED agrees, because both sides contain it. Today C is the only writer of levies, so this is a gap in control 4, not a live path. | P5c: MATCHED with fund 47700 = levied 47700 and no run behind 7,700 of it (`reconciliation.service.ts` RUN_TOTAL loop over `runs`) | Every counted Levy's `levyRunId` must be one of the counted runs. Otherwise add a RUN_TOTAL problem "levy … has no issued run". |
| **NEW-2** | LOW | A whole period deleted (run, levies and journals together) MATCHES. Nothing ties a period's budget, or the levy-number sequence, to the existence of a run. | P5b: MATCHED (my fixture had no AssocBudget rows) | Each `AssocBudget` with `periodStart ≤ periodEnd` must have an ISSUED LevyRun. This uses the budget record, which C writes separately from the run. |

Both need a raw database write, or a second levy writer, to happen. Neither breaks a non-negotiable. Both are gaps in the control that is meant to catch what controls 1 to 3 miss.
