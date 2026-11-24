# Brief 9: recheck of A1 (levy postings) against `spike/b9-as-assoc-money` @ `ef2b01d`

**Reviewer:** the ledger agent, who wrote A1 (`REVIEW-A1-levy-postings.md`). I didn't build any of AS's fixes.
**Scope:** as the orchestrator asked:
- my probes P1 to P11, re-run against `ef2b01d`;
- a verdict on each of C-1 to C-9;
- new money defects, looking hardest at the R6-B-1 exclusion, `fundRef` balancing and the Start Date refusal.

The golden master was not re-run (AS reports 31/31).

**Setup:**
- **Worktree:** `C:\dev\sukaan-wt\b9-rev-c`, detached at `ef2b01d`, after `npm ci` and `prisma generate`. It is clean again: the probes were copied in, run and removed.
- **Probe files:** they live in `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\recheck\`.
- **Probe changes for `ef2b01d`:**
  - the probe dates are now UTC days, as C-8 requires;
  - the stub-comparison cases are gone, because the stub was deleted;
  - two new probes were added: P12 (the exclusion) and P13 (`fundRef`).
- **Mongod:** port 27160, my own dbpath. It is stopped now, and the probe database was dropped.
- **The test process ran at the machine's UTC+3 offset.** That makes every probe a live check of C-8 as well.

## Result: 8 of 9 FIXED, 1 PARTLY. 1 new defect (Medium).

| # | Verdict | Evidence on `ef2b01d` |
|---|---|---|
| **C-1** Company Start Date reverses association postings | **FIXED** | **P11:** moving the date to 2026-04-01 is refused by name ("6 association Journal Entries are dated before 2026-04-01…"). Nothing is reversed, and all 6 `ASSOC_LEVY` entries stay active. `entriesBefore` now takes `...COMPANY_BOOK` (`books-start-change.service.ts:34`). |
| **C-2** stub period function | **FIXED** | **The stub is gone,** and the run calls core `ownersForPeriod` (`levy-run.service.ts:37`, `:184`). **SHARES_NOT_WHOLE and NO_PERSON are refused, and UNOWNED is refused unless excluded** (`:584-599`). AS's tests for my cases (a) to (d) are red on the parent and green here; I read them and their parent failures. The probe P12 refusal names `UNOWNED 2026-03-01..2026-03-31`. |
| **C-3** overlapping budgets | **FIXED** | **P2:** a February monthly budget beside a Jan–Mar quarter is refused ("…owners would be billed twice for the same days"). One owner now holds exactly one Levy covering 15 February. **The guard is race-safe:** each month is claimed in `AssocBudgetMonth`, unique per association and month, in the budget's own transaction (`:121`). **The run checks overlap too** (`:584`). |
| **C-4** ISSUED without a completeness check; blanket P2002 | **FIXED** | **P7:** the contrived number collision now throws. It is not swallowed, and `ASSOC_LEVY_RUN_INCOMPLETE` is raised. `assertRunComplete` checks Σ Levies + `excludedMinor` = budget, every planned Levy, and one active entry per Levy (`:460-461`). |
| **C-5** `bookRef` not checked against the lines | **FIXED** | **P10:** Company lines posted with `bookRef: assoc:<A>` are refused: `JournalRuleError: The entry's Book does not match its lines' Book` (`books.service.ts:451`). |
| **C-6** Fund not a dimension | **PARTLY** | **What is built:** `JournalLine.fundRef` exists, and levy lines carry it (`levy-run.service.ts:427`). `assertFundsBalance` (`books.service.ts:407-424`) refuses a fund on a Company line, refuses a fund on some lines but not others, and checks Dr = Cr per fund. **What is missing (P13), see N-1:** an association entry with **no** fund on any line is POSTED; so is one stamped with another association's fund (`assoc:…bad:fund`); so is one stamped with `x`. |
| **C-7** rounding adjustment not on the charge | **FIXED** | **Probe:** with quotas 3333/3333/3334 on 1.00, Unit c's sole owner's Levy now carries `unitAmountMinor: 34`, `unitResidualMinor: 1` and `ownerWeightTotal: 10000`. |
| **C-8** local midnight vs UTC days | **FIXED** | **At UTC+3, every run is held at UTC midnight.** The P2 run stored `periodStart` as `2026-01-01T00:00:00Z` (it was `2025-12-31T21:00Z` before the fix). Its numbers are in 2026. |
| **C-9** silent ISSUING; misleading EXISTS | **FIXED** | **P3, P4, P6 and P8:** every interrupted run now logs `[BOOKS_POSTING_FAILED] operation=ASSOC_LEVY_RUN_INCOMPLETE`. A caller that loses the race is told `IN_PROGRESS`, not EXISTS (`:309`, AS's test). **Behaviour is unchanged otherwise.** In P8, two concurrent same-year runs still leave one ISSUING after P2034; it is now alarmed, and a re-call finishes it. |

**The rest of P1 to P11 still holds on `ef2b01d`:**
- **P1:** a budget of 3,000,000,000 minor units is issued exactly.
- **P3, P4 and P5 (crash and resume):** exact and gapless, one entry per Levy, and the counter is not advanced by a rolled-back attempt.
- **P6:** four concurrent resumers gave 12 Levies, 12 entries and 12 unique numbers, with Σ exact.
- **P9:** every levy entry is Dr Levies Receivable / Cr Fund, in the association's Book on the entry and both lines, dated the period start. The Company TB is empty.
- **Pure probes:** the 20,000-case `apportion` fuzz and the 5,000-association `planLevies` fuzz are exact. The output is deterministic and doesn't depend on input order.

## New defects

### N-1 (Medium). `fundRef` is optional and free text, so a "first-class dimension on every line" is not enforced.

- **Where:** `assertFundsBalance` (`books.service.ts:407-424`) accepts "a fund on every line or on none". Nothing ties a `fundRef` to its entry's Book. `planLevyJournal` takes `fundRef?` as optional (`levy-posting-plans.ts:29-33`).
- **Evidence (P13).** Three Dr Levies Receivable / Cr Fund entries in association A's Book, posted through `postJournalEntry`, were all POSTED:
  - one with no `fundRef`;
  - one with `fundRef: "assoc:000000000000000000000bad:fund"`, another association's namespace;
  - one with `fundRef: "x"`.
- **Why it matters.**
  - Today every writer (C and D) stamps the right value, so nothing wrong is in the ledger.
  - But the rule is that Fund is on every line and each fund balances on its own. The guard lets the next association writer omit the fund, or stamp a wrong one, and still balance.
  - When a reserve fund arrives, an unstamped receivable belongs to no fund, which is exactly what C-6 was about.
- **Minimal fix:** in `writeEntry`, for an association Book, require a `fundRef` on every line, and require it to start with `<bookRef>:`, using `associationFundRef`'s shape. Keep "none" for one case only: the reversal of an entry that itself had none. That is the pre-brief-9 rows, so pass `reversalOfId` into the check.

## The three areas asked about

**The R6-B-1 exclusion: correct as specified, and not a ledger defect.**
- **What P12 shows:** with one Unit unowned for March, the default run is refused, naming the Unit and its days. After `recordLevyExclusion`:
  - 5 Levies are issued, Σ = 83,343;
  - `excludedMinor` = 16,660, and 83,343 + 16,660 = 100,003, the budget;
  - the Fund is credited exactly 83,343;
  - no Levy and no entry exist for the excluded Unit;
  - the run's `exclusions` record carries the reason, the person who recorded it, when, the days and the amount.
- **Why it isn't a defect:** documents, Fund and receivable agree, and `assertRunComplete` and E's `RUN_TOTAL` both count `excludedMinor`. The fund being short of its budget by the excluded amount is the true position: nobody owes it.
- **A condition, not counted as a defect (AS's R7-AS-1):** the shortfall can never be billed in the system. The run is unique per period, and no supplementary levy exists. So if the Owner is later recorded for that period, the 166.60 stays uncollected and appears only on the run record. Who pays it, and through what document, needs a decision before real associations use exclusions.
- **Also checked:** only UNOWNED days can be excluded (`:584-599`). The `EXCLUDED` key can take a residual cent, which is deterministic and counted in `excludedMinor`.

**`fundRef` balancing per fund: correct for what it checks.**
- **The balance check:** it compares Dr and Cr per fund in cents, and P9's levy entries pass it.
- **The gaps** are not in the balancing but in what it accepts as a fund: see N-1.

**The Start Date refusal: correct.**
- **What it does:** it refuses by name, reverses nothing (P11), and moving the date back leaves all 6 entries active.
- **Moving later:** it now reverses Company-Book entries only.
- **One residual, not counted as a defect:** the refusal is checked before the reversals and the settings update, not in one transaction with them. A levy run posting a period earlier than the new date while the change is being made could leave one association entry dated before the new start. Nothing reverses or miscounts that entry: association entries are now outside every Company-Book path. Its only effect is that the Company's date lies after an association entry, which is the state the refusal is meant to prevent. Closing it needs a per-association Books Start Date (R6-C-3), or the refusal re-checked inside the settings-update transaction.

**Count: 8 of 9 fixed, 1 partly fixed (C-6); 1 new defect (N-1, Medium).**
