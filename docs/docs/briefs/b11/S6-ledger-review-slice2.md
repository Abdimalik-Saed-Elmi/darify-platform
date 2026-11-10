# Brief 11 S6, P2-1 slice 2: ledger review

**Reviewer:** ledger (Opus). **Commit:** `f9c07e6` on `spike/b11-s6-p21-2` (parent `e3b710c`; stack base `9043585`).
**Verdict: ACCEPTED.** No behaviour change found on any of the five money paths. Six findings, all Low or Info. None of them requires a correction before merge.

## Before you read the results: the worktree was live

During the review, the S6 worktree `C:\dev\sukaan-wt\b11-s6` had HEAD at `f9c07e6`, but section 6 was editing slice 3 in it: 14 files modified and 4 untracked. So tests or tsc run in that worktree do not test the commit. Every result below comes from a clean tree instead: `git archive f9c07e6` extracted to `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\tree-f9c07e6`, with its own `npm ci` and `prisma generate` (no junction). The only exceptions are read-only `git show` and `git diff` of the commit itself.

## What I verified, and how

1. **The moved code is byte-identical.**
   - I extracted the Payroll section and the Expense section of `event-postings.service.ts` at `e3b710c` and diffed them, with `diff -B`, against the bodies of `src/services/hrm/payroll-money.service.ts` and `src/services/financial/expense-money.service.ts` at `f9c07e6`. Both are identical apart from blank lines. Only the module headers and imports differ.
   - The part of `event-postings.service.ts` the books keep (from `// --- Cash & Bank Opening Balance` on) is also identical.
   - `expenseDateOf` is unchanged apart from a new doc comment.
   - Every import resolves to the same module as before: `postCashAndBank`, the cash-and-bank-rules planners, `postJournalEntry`/`syncJournalEntry`/`reverseJournalEntry`/`assertBooksOpenFor`, the posting-plans planners and `syncExpenseOwnerCharge`. None of those modules is in the slice's diff.
   - **Order is unchanged:**
     - `paySalaryLine`: record write (:43), then cash (:47), then journal (:58).
     - `recoverSalaryAdvances`: read, then `updateMany` (:97), then journal (:104).
     - `disburseSalaryAdvance`: cash (:128), then journal (:139).
     - `cancelSalaryAdvance`: DEBIT aggregate, then cash (:176), then record write (:183), then journal (:190).
     - `syncExpenseMoney`: lock (:75-76), then cash (:82), then path 3 (:90), then the Owner Charge read (:100), then reverse (:113) or sync (:122).
   - **Guards are unchanged:** `requireActive` and `requireFunds` on salary payment and advance disbursement, and none on cancellation (it is a reversal).
   - **Transaction boundaries are unchanged:** every write goes through `tx`, and the callers still wrap the calls in `withCashAndBankTransaction` together with the record writes (PayrollController :413/:609/:698/:827, AdvanceController :111/:167, ExpenseController :701/:927/:1023). Only their import lines changed.
2. **Behaviour was pinned against the old code, not just asserted.** I ran the 8 new criterion-7 tests unchanged except for one import line, which I pointed at a copy of `e3b710c`'s `event-postings.service.ts` placed in the clean tree. All 8 pass, so the end states they assert are the states the old code produced. The copy was removed afterwards.
3. **The architecture shrink is real, and the test catches the old crossings.** With the old file present, the architecture test fails with exactly the 4 removed keys reported as new crossings:
   - `OwnerLedgerTransaction` :135
   - `PayrollLine` :193
   - `SalaryAdvance` :235
   - `import owner-charge.service` :13

   This re-proves that the removal isn't hiding anything. Allowlist counts:
   - books entries: 81 → 77;
   - all entries: 181 → 177;
   - lines added to `known-code-violations.ts`: 0;
   - no other file under `src/architecture` changed.

   The new files map to their owners: `src/services/hrm/**` to hr (code-area-map.ts:138) and `src/services/financial/**` to pm (:109). Both import only books, apart from `expense-money`'s pm → pm import of `owner-charge`. `cash-and-bank-*` is books (:28).
4. **Clean-tree gates on `f9c07e6`:**
   - tsc: exit 0, no output.
   - Full vitest: 91 files passed and 2 skipped; **992 passed, 24 skipped**. The 24 are mongo-gated: partial-unique-indexes 17 of 22, counter-floor 4, gateway-overpayment 3. These match the section's numbers.
   - Architecture: 13 tests passed, and 42 passed in the negative suite.
   - The books' `event-postings.service.test.ts` still has all 12 cases. Its diff is the import block only (14 lines).
5. **No caller left behind.** `git grep` at `f9c07e6` finds no import of a moved symbol from `event-postings` anywhere, including `scripts/`. The remaining importers use only what the books kept: AccountController, BankDepositController, demo-company, upgrade-xamar-demo, books-catch-up (`expenseDateOf`), and two tests.
6. **D6 is respected.** No books file imports the moved functions. Catch-up imports only `expenseDateOf` (books-catch-up.service.ts:17, :265), which stayed in the books. So the move creates no new books → module edge, and these adapters are not shared with catch-up or the subledgers. Moving them before any port is therefore consistent with "ports before the adapters they share".
7. **merge-tree against `4c4008d`:** re-run, clean, tree `e12593cb…`, which equals `gates\slice2-merge-tree.txt`. 0 conflicts.
8. **Criterion 6 evidence:** each base/slice pair (`c6-s2-*`, `c6-s2-unposted-*`, `c6-s2-catchup-*`) has the same sha256 and the same size (31,636 / 35,171 / 691,649 bytes).
9. **Golden master:** `gm\slice2.compare.txt` shows 31/31 identical against `three-base\golden-master-out\base-steps`. I read it; I did not re-run it. See F2 for what it does and doesn't prove here.

## Answers to the questions put

- **Byte-equivalent, and is any order changed?** Yes, byte-equivalent apart from imports, headers and blank lines (point 1). The order of record write, cash movement and journal is unchanged in every function.
- **Criterion 7, the three hr writes and path 3:**
  - **(a) The record's end state is pinned.**
    - PayrollLine: `{PAID, paidAt, accountId}` (payroll-money.service.test.ts:36-46).
    - Lump-sum APPROVED/PAID advances: REPAID with 0 remaining, while instalment, other-employee and already-repaid advances are untouched (:74-94).
    - Cancelled advance: CANCELLED with `isDeleted`, and `remainingBalance` left as it was (:110-118).
    - Owner Charge rows: soft-delete then re-post, with both rows asserted, then off, then cancel (expense-money.service.test.ts:62-90).
  - **(b) A failed posting leaves the record unchanged.** Each failure test injects the failure at `journalEntry.create`, which comes *after* the module write in all four functions. So the rollback of the record write itself is exercised, not just a write that never ran (:48-57, :96-105, :120-130; expense :92-101).
  - **These are the states the old code produced:** proven in point 2.
  - **Is the FakePrisma runner a faithful stand-in?** For this claim, yes. The runner snapshots every collection at the start, runs the work on the snapshot, and installs the snapshot only if the work returns (fake-prisma.ts:350-372). A throw discards every write made through `tx`, which is the atomicity a Prisma interactive transaction on a replica set gives.
    - The tests also mock `@/lib/prisma` as `{}`. Any write that bypassed `tx` through the global client would therefore crash, so "in the same transaction" is effectively pinned too.
    - **What the fake does not model:** Prisma's interactive-transaction timeout (default 5 s) and real Mongo write-conflict timing. Neither is changed by this slice.
  - **Not covered:** see F1 and F4. None of the gaps affects the record-state claim.
- **Keeping `expenseDateOf` in the books: acceptable.** The alternatives are worse.
  - Moving it to pm adds a books → pm import: catch-up would need it from pm, and the allowlist would grow, which the shrink-only rule forbids.
  - Duplicating it gives two copies of a date rule that must agree.
  - The books copy is a structural-typed pure function over `{expenseDate, createdAt}`. The books import nothing from pm for it, and pm → books is the permitted direction.
  - It must move with the Expense scan in the pm slice, and the report says so.
- **Does the demo seed's three-way import change order or behaviour? No.**
  - Seed order is the call order in `demo-company.ts`, which is unchanged. Only line 28 became lines 28-30.
  - Module evaluation order shifts trivially: `owner-charge.service` is now loaded via `expense-money` instead of via `event-postings`. It has no top-level side effects (only exports, plus a `const Set` in owner-ledger-rules).
  - There is no import cycle: `event-postings` doesn't import `expense-money` or `payroll-money`.
- **The slice rule:**
  - Shrink-only: −4, +0.
  - Nothing added: no new file in the composition root, no new allowlist entry.
  - No adapter moved before a port it needs: these adapters feed no port and are imported by no books reconciliation path. This respects D6 (point 6).
- **Behaviour changes:** none found.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| F1 | Low (test coverage) | `src/services/hrm/payroll-money.service.test.ts:61-131` | The "untouched" set in the recovery test doesn't include a soft-deleted advance (`isDeleted: true`), another company's advance, or a fractional sum (for example 0.1 + 0.2, the `Math.round(...*100)/100` at payroll-money.service.ts:101). The cancel test covers only the fully-disbursed, fully-unrecovered case. The partial-recovery and legacy (no DEBIT AccountTransaction) amounts are pinned only at the planner level (`cash-and-bank-rules.test.ts:30-50`), not end to end. The record end state is the same in those cases, so criterion 7 still holds. Worth adding when hr's tests are next touched. |
| F2 | Low (evidence scope) | `C:\dev\sukaan-wt\.b11-s6-scripts\gm\slice2.run.txt`; `scripts/golden-master/` | **The golden master doesn't exercise the moved functions.** The run uses `--from-seed` (the seed was built by base code, so `demo-company.ts` isn't re-run at `f9c07e6`), and the scenario has no expense, payroll or advance step. Criterion 6's catch-up uses only `expenseDateOf`. So "31/31 identical" is necessary but not evidence for paths 1-5. For this slice, equivalence rests on the byte-identity and the old-code test run (points 1 and 2). Also, `slice2.run.txt` records `code e3b710c (15 uncommitted changes)`: the GM ran on the pre-commit working tree, not on the commit. I didn't verify that tree byte for byte against `f9c07e6`. The 15-file count matches the commit's. |
| F3 | Info | `scripts/upgrade-xamar-demo.ts:45-46`; `tsconfig.json` `include: ["src/**/*"]` | The repointed script is outside tsc, so the build doesn't check the new dynamic import. I checked it by reading: both names exist at the new paths. |
| F4 | Info (pre-existing) | `payroll-money.service.ts:54, :135` | The `requireActive` refusal (paying a salary or advance from a deactivated account) is tested by no suite on these paths. `requireFunds` is tested (event-postings.service.test.ts:219-229). The behaviour is unchanged by the slice. |
| F5 | Info | `src/services/books/event-postings.service.test.ts:9-10`, `books-catch-up.service.test.ts:19`, `rent-postings.service.test.ts:20` | Books test files now import hr and pm services. Test files are outside the architecture test (`load-repo.ts:21`) and outside the count, so this is allowed. But the books test suite now depends on modules. Record it for P2-1 close (move these cases, or accept them as cross-area integration tests by name). |
| F6 | Info (pre-existing, pinned) | `payroll-money.service.ts:43, :97, :183`; `owner-charge.service.ts:86` | Four writes are edits in place, contrary to "nothing is deleted or edited": `PayrollLine.status`, `SalaryAdvance` REPAID with 0 remaining, `SalaryAdvance` CANCELLED with `isDeleted`, and the Owner Charge `isDeleted` soft-delete. The slice doesn't introduce them. Criterion 7 and the ledger note pin them for the inversion only. They must be carried into the ADR-034 reversal work and not mistaken for accepted design. |

## What I did not verify

- **I did not re-run the golden master.** It wouldn't exercise these paths (F2), and the slots are shared.
- **I did not re-run the mongo-gated suites live.** In my clean tree they are among the 24 skipped tests. The section's `slice2-mongo.txt` shows 4/4, 22/22 and 3/3, and none of those suites touches the moved code.
- **I did not run a fresh demo seed A/B at `e3b710c` vs `f9c07e6`.** The byte-identity of the moved functions and the trivial import-order analysis stand in for it.
- **I did not re-produce the criterion-6 dumps.** I checked only that each base/slice pair is identical.

## Artefacts

- Clean tree: `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\tree-f9c07e6`.
- Gate logs: `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\clean-tsc.txt`, `clean-vitest.txt`.
- Old-code test variants: `C:\dev\sukaan-wt\.b11-ledger-s6-scripts\oldcode\`.
- Extracted sections used for the diff: `old-payroll.txt`, `new-payroll.txt`, `old-exp.txt`, `new-exp.txt` in the same directory.
- No mongod was started.
