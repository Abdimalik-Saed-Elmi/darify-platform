# Brief 9 A1: ledger review of C's levy postings and levy run

**Reviewer:** the ledger agent. I did not build any of this code.
**Code reviewed:** sukaan-api `spike/three-lines-integration` @ `9fad621`. C's own branch is `spike/b8-c-levy-run` @ `25f21d1`.
**Worktree:** `C:\dev\sukaan-wt\b9-rev-c`, detached. `npm ci` and `prisma generate` were run in it. The tree is clean: the probes were moved out and nothing was committed.
**Mongod:** my own, on port 27160, with dbpath `C:\dev\sukaan-wt\.mongo-b9-rev-c`. It is stopped now, and the probe databases were dropped.
**Golden master:** slot 1, released afterwards. The run used hook `scripts/phase0-through-step7.ts` and `--from-seed t2-seed` (a copy of b8-int's). It was compared with `three-base/golden-master-out/base-steps`.
**Probes:** two untracked vitest files. They now sit outside the repo at `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\__probe_c_pure.test.ts` and `...\__probe_c_mongo.test.ts`. The probe ids below (P1 to P11, and (a) to (d)) refer to these files.

## Verdict

**REJECT at `9fad621`. 9 defects: 3 High, 3 Medium, 3 Low.**

**What is sound.** C's arithmetic and C's own posting path are the best money code I have reviewed in this project:
- **Largest remainder is exact.** No case I tried broke it.
- **Each Levy and its entry are one transaction.** Every crash point I injected left either both or neither.
- **The resume logic holds.** It survived four concurrent resumers.
- **The numbering lift is byte-identical for PM.**

**Why it is rejected anyway.** The three High defects all sit on how a levy reaches the books, not in C's arithmetic:
- **C-1:** a Company setting silently reverses an association's levy postings, permanently.
- **C-2:** the run takes its owner weights from C's stub, which bills the wrong people on data PM already knows exists.
- **C-3:** overlapping budgets double-bill every owner.

**What it takes to pass.** Fix C-1, C-2 and C-3, and the verdict becomes ACCEPT WITH CONDITIONS. C-4 and C-5 must also close before any association money is live.

| Q | Verdict | Defects |
|---|---|---|
| 1 Apportionment | ACCEPT WITH CONDITIONS | C-2, C-7 |
| 2 Posting | REJECT | C-1, C-5, C-6 |
| 3 Idempotency and resume | ACCEPT WITH CONDITIONS | C-4, C-9 |
| 4 The numbering lift | ACCEPT | none |
| 5 Anything else | REJECT | C-3, C-8 |

---

## Q1. Apportionment: ACCEPT WITH CONDITIONS

**Do the owners' levies sum to the budget to the cent? Yes, in every case I could build.**

- **`apportion.ts` fuzz** (`apportionLargestRemainderDetailed`, `src/utils/apportion.ts:43-95`): 20,000 random cases, with 1 to 60 keys and about a quarter of the weights 0.
  - One case in five used totals near `Number.MAX_SAFE_INTEGER` and weights up to 2^40 (the BigInt path).
  - **The sum was exact every time.**
  - Each share was strictly within one cent of its exact value. I checked this in BigInt as `|share·W − total·w| < W`.
  - Every weight-0 key got 0.
  - Totals beyond `MAX_SAFE_INTEGER`, fractional totals and fractional weights are refused, not rounded.
- **`planLevies` fuzz** (`levy-apportionment.ts:168-211`): 5,000 random associations.
  - 1 to 60 Units, with quotas cut at random so they sum to 10000.
  - 1 to 4 owners per Unit, with PRO_RATA-sized weights (up to 366 × 10000) and some weights 0.
  - One case in seven had a total above 2^31.
  - **Σ levies = budget in every case.**
- **Zero quota:** the Unit gets 0, and no Levy is created for it (`levy-run.service.ts:349`). **Single owner:** they get the whole budget.
- **40 owners × 12 periods:** 20 Units × 2 joint owners, a changing budget and history chained period to period.
  - Exact in every period.
  - A re-plan with the same history is deep-equal.
  - The owners' yearly totals are within 2 cents of each other.
  - C's own real-mongod test (42 Levies × 12 periods, Σ debits = Σ credits = Σ budgets) passed on my mongod.
- **Large budgets end to end (P1):** a budget of 3,000,000,000 minor units is stored, issued and posted with no overflow. The Prisma `Int` on MongoDB took it.

**Is tie rotation from `residualHistory` deterministic? Yes.**
- **Ties are fully ordered.** They are broken by rank in a sorted key cycle, which is a total order.
- **Input order changes nothing.** The 2,000-case probe shuffled the input and got the same award per key and the same `residualKeys`.
- **A re-run writes nothing.** It returns EXISTS from the stored run and recomputes nothing. C's test shows every collection byte-identical after a re-run.
- **A resumed run uses only the stored plan** (`plannedLevies`, `levy-run.service.ts:286`). P3, P4 and P6 resumed from it, with exact sums and the original numbers.
- **One observation, not a defect.** The history a run reads is "the latest run before this period at the moment of planning" (`:336-340`). Running February after March therefore rotates February from January's record, not from March's. Who takes a tied cent then depends on the order the runs were made in. The sums are unaffected, and nothing is ever recomputed.

**Conditions:** C-2 (the weights come from the stub) and C-7 (the charge does not carry its whole rounding adjustment).

## Q2. Posting: REJECT

**What C's posting does, and it is right (P9):**
- **Exactly two lines per Levy:** Dr the association's `LEVIES_RECEIVABLE` (ASSET) and Cr its `FUND` (LIABILITY), and nothing else (`levy-posting-plans.ts:125-140`).
- **Dr = Cr to the cent.**
- **The association's Book throughout.** `bookRef = assoc:<associationId>` is on the entry and on both lines.
- **Dated `Levy.periodStart`,** as R6-C-2 and E-3 require.
- **No income, no Company Book.** No REVENUE account appears. `getLedgerTotals` for the Company's Book returns no rows at all, and the association's Book holds 1000.01 Dr and 1000.01 Cr.
- **No bank account is touched.** `completeRun` calls `ensureAssociationAccounts` without a `moneyAccountId`.

**Can a Levy exist without its posting, or a posting without its Levy, inside C's code? No.**
- **Number, create and post are one transaction** (`issueLevy`, `:222-273`), and the post is `strict`, so a skipped post throws and rolls the Levy back.
- **P4, a crash after the work but before commit:**
  - the second Levy, its entry and its 2 lines are all absent;
  - the counter stayed at 1, so no number was consumed;
  - the resume produced `00001` to `00006` with no gap.
- **P5, a commit that succeeded but reported a retryable error:** the retry found the Levy (`:223-227`) and skipped it. Result: 6 Levies, 6 entries.
- **P3, the process dying after the first Levy:** the run was left ISSUING with 1 Levy and 1 entry. The resume issued exactly the other 5. Σ = 100,003, gapless.

**But a Levy can lose its posting from outside C's code: C-1 (High).** C-5 and C-6 are also conditions.

## Q3. Idempotency and resume: ACCEPT WITH CONDITIONS

- **A re-run of an ISSUED period** returns EXISTS and writes nothing (C's mongo test, re-run on my mongod).
- **Two concurrent runs of one period:** the unique `(associationId, periodStart)` claim lets one win. Result: one set, 42 Levies and 42 entries (C's test, on my mongod).
- **Four concurrent resumers of one ISSUING run (P6):** all four RESUMED. Result:
  - 12 Levies and 12 entries;
  - Σ = 777,777;
  - 12 unique numbers, ending at `LVY-2026-00012`;
  - the run ISSUED.

  The guards worked as designed: the shared counter document serialises the writers through write conflicts, and the `(levyRunId, unitId, personId)` unique index is the backstop.
- **January and February runs at the same moment (P8):** both use one counter (`<associationId>:2026`).
  - One run failed with P2034 after the runner's 5 attempts and was left **ISSUING with 0 Levies**. The other was CREATED.
  - A second call RESUMED it. The final state was 20 Levies, 20 unique and gapless numbers, each period's Σ exact, and 20 entries.
  - **No double post and no double number,** but see C-9.
- **No path double-posts.** The `postingKey` is `<companyId>:ASSOC_LEVY:<levyId>`, unique, and the Levy id is new each time.

**Conditions:** C-4 (the run is marked ISSUED without checking that it is complete) and C-9 (an interrupted run is silent).

## Q4. The numbering lift: ACCEPT

- **The golden master is 31/31 identical** (`b9-rev-c/golden-master-out/rev-c.compare.txt`). My run on `9fad621` was compared with `base-steps`, on my own mongod, with the hook. The outputs carry 107 distinct invoice and receipt numbers in the counter formats (`INV-25-000001`…, `RCP-2025-00001`…), so the lifted path is exercised and not just present.
- **The diff is a verbatim move** (`git diff 9043585 9fad621 -- src/services/financial/account-ledger.service.ts`):
  - `ensureDocumentNumberCounter` and `takeNextNumber` moved unchanged to `src/services/books/document-numbering.ts:31-82`;
  - `generateReceiptNumber` and `generateInvoiceNumber` pass the same kind, period, floor, format and `isTaken` through `nextDocumentNumber`;
  - `receiptNumberFloor` now calls `highestSequence`. It adds a `startsWith(prefix)` test, which the query's own `startsWith` filter already guarantees, so the behaviour is identical.
- **The M2/M3 tests pass:** `account-ledger.service.known-bugs.test.ts` (12), `counter-floor-survey.test.ts` (13) and `document-numbering.test.ts` (4).
- **ASSOC_LEVY cannot collide with PM.**
  - The counter is unique on `(companyId, kind, period)`.
  - The kinds are `RECEIPT` and `INVOICE` (PM), `ASSOC_LEVY` (C) and `ASSOC_RECEIPT` (D). They are disjoint strings.
  - The periods differ in shape too: `2025` and `25` for PM, `<associationId>:<year>` for assoc.
  - Each `isTaken` checks its own collection.

## Q5. Anything else: REJECT

C-3 (High) and C-8 (Low) were found here.

---

## Defects

### C-1 (High). Moving the Company's Books Start Date later reverses every association levy posting. Moving it back never re-posts them.

- **Where:** `src/services/books/books-start-change.service.ts:31-38`. `entriesBefore` selects `journalEntry.findMany({ where: { companyId, date: { lt: start } } })` with no `COMPANY_BOOK` filter. Lines `:96-104` then reverse every automatic entry it returns.
- **Evidence (P11).** 6 Levies were issued for March 2026, then the Company's start date was changed to 2026-04-01.
  - `reversed: 6`. Every `ASSOC_LEVY` entry is reversed, and the reversals carry the association's `bookRef`.
  - The 6 Levies still stand. The association's receivable and fund now net to 0.
  - Moving the date back to 2026-01-01 ran catch-up with `total: 0`. **0 active `ASSOC_LEVY` entries remain.** Books catch-up has no `ASSOC_LEVY` path (C-5 in C's own report).
- **Why it matters:**
  - A Company-Book admin action rewrites an association's Book. That contradicts ADR-009 and the rule that an association is its own Book.
  - It leaves Levies with no posting, permanently.
  - D's levy-payment postings are probably exposed the same way (not probed).
  - E's reconciliation would catch the mismatch, but it could not explain it.
- **Minimal fix:**
  1. Add `...COMPANY_BOOK` to `entriesBefore`'s `where`.
  2. Refuse a start-date move that would put any association entry before the new date. Until R6-C-3's per-association date exists, refuse it with a named error rather than skipping silently.

### C-2 (High). The levy run takes owner weights from C's stub, not B's `ownersForPeriod`, and the stub bills the wrong people.

- **Where:** `levy-run.service.ts:30` and `:155` call `src/areas/assoc/period-apportionment.ts:32-53`. The integration report already lists this file as a duplicate. These are the money consequences, measured on a 100.00 Unit levy:

| Case | C's stub (what is billed today) | B's `ownersForPeriod` |
|---|---|---|
| (a) Two overlapping active 100% Ownerships (the legacy overlap PM resolves as "latest wins", `owner-invoice-rules.ts:90-95`) | old = 50.00, new = 50.00 | `SHARES_NOT_WHOLE` |
| (b) An inactive Ownership with no end date | gone = 50.00, now = 50.00 | `now` only |
| (c) A joint Ownership entered incompletely (5000 bp only) | half = 100.00 | `SHARES_NOT_WHOLE` |
| (d) PRO_RATA, a sale timestamped 2026-03-16 13:00 UTC | seller 51.61, buyer 48.39 | buyer 51.61, seller 48.39 |

- **Why the cases come out wrong:**
  - (a) to (c): the stub never checks that the shares sum to 10000 (ADR-004), and it ignores `isActive` (`:45` treats a null `endDate` as open).
  - (d): the stub rounds milliseconds (`:47`). B counts UTC days, so a whole day's levy moves to the seller.
  - The run's Ownership query (`levy-run.service.ts:139-148`) doesn't filter `isActive` either.
- **Minimal fix:**
  1. Call B's `periodOwnersForAssociation` (`association.service.ts:318`), or `ownersForPeriod`, from `loadUnitsAndOwners`.
  2. Refuse the run, naming the Units, if any `issues` entry is present (UNOWNED, SHARES_NOT_WHOLE, NO_PERSON). Leave room for R6-B-1's recorded exclusion.
  3. Delete the stub.
  4. Pass UTC-day periods (see C-8).

  This is Brief 9 B's "collapse to one" item. This finding is why it is High and not housekeeping.

### C-3 (High). Overlapping budgets are accepted, and owners are billed twice for the same days.

- **Where:** `createAssocBudget` (`levy-run.service.ts:75-103`). The only guard is the unique `(associationId, periodStart)`. Nothing compares one budget's `[periodStart, periodEnd]` with another's.
- **Evidence (P2).** A quarterly budget from January (`periodMonths: 3`) and a monthly budget for February were both accepted, and both runs were CREATED. One owner holds **two Levies covering 15 February**: `LVY-2026-00001` for 499.80 and `LVY-2026-00007` for 166.60. Every owner in the association is double-billed for February, and both levies post to the Fund.
- **Minimal fix:**
  1. Refuse a budget whose period overlaps any existing budget of the association.
  2. Make the check race-safe. Either claim one row per month in the period, unique on `(associationId, month)`, in the same write, or take a per-association lock document in a transaction.
  3. Have the run refuse a period that overlaps an existing LevyRun as well, as the second line.

### C-4 (Medium). A run is marked ISSUED without checking that it issued its plan, and every P2002 inside `issueLevy` is swallowed.

- **Where:**
  - `levy-run.service.ts:274-280` catches *any* unique violation and treats the Levy as issued. Its comment names one index.
  - `completeRun` (`:284-290`) then sets ISSUED unconditionally.
- **Evidence (P7).** The trigger is contrived: a row that `isTaken` cannot see (another `companyId`) holds `LVY-2026-00001` in the association's `(associationId, levyNumber)` key space. Every attempt then takes 00001, hits P2002, rolls back the counter, and is swallowed. **Result: status `CREATED`, run `ISSUED`, 0 of 6 planned Levies issued, Σ = 0 against a budget of 600.** I know of no natural trigger today. The point is that nothing would notice if one appeared, for example a future unique index on Levy.
- **Minimal fix:**
  1. In the catch, re-read the Levy for `(levyRunId, unitId, personId)` and rethrow if it is absent.
  2. Before setting ISSUED, assert that the Levies of the run number `plannedLevies.length`, that `Σ amountMinor = run.totalMinor`, and that exactly one active `ASSOC_LEVY` entry exists per Levy. If any check fails, stay ISSUING and raise a `PostingFailure` alarm.

### C-5 (Medium). `postJournalEntry`'s `bookRef` is never checked against the Book of its lines.

- **Where:** `books.service.ts:416-417` derives the Book from the lines' accounts and writes it on the lines. Line `:433` then overwrites the entry's `bookRef` with the caller's `input.bookRef`, with no comparison.
- **Evidence (P10).** I posted Dr CAPITAL / Cr OTHER_INCOME (both Company accounts) with `bookRef: "assoc:<A>"`. It POSTED. The entry carries `bookRef: assoc:<A>`, the lines are unset (the Company's Book), and the Company TB shows the 1.00. One entry now sits in two Books: the header in the association's journal and the amounts in the Company's ledger.
- **C's own call is consistent** (P9). The defect is in E's path, which every future assoc posting goes through.
- **Minimal fix:** in `writeEntry`, if `input.bookRef !== undefined` and `(input.bookRef ?? null) !== bookRef`, throw `JournalRuleError("The entry's Book does not match its lines' Book")`. Then write one value on both the entry and the lines.

### C-6 (Medium; a condition before a second fund or before release). The Fund is not a dimension on the levy's lines.

- **Where:**
  - `JournalLine` has no fund field (`prisma/schema.prisma`, `model JournalLine`).
  - The Fund is a Ledger Account (`association-accounts.ts:154`, "no new JournalLine dimension").
  - So the levy's Dr Levies Receivable line belongs to no Fund.
- **Why it matters:**
  - The standing rule is that Fund is a first-class dimension on every ledger line, and each fund balances on its own. No ADR reinterprets that rule, and Brief 8 §E says "one ledger dimension".
  - With one fund per Book, the Book's balance stands in for the fund's, so nothing is wrong today.
  - With a reserve fund, a receivable could not be attributed to a fund, and per-fund balancing could not be checked. Every levy posted before then would have to be re-posted.
- **Minimal fix:**
  1. Add `fundRef String?` on `JournalLine`.
  2. Set it on both lines of every assoc posting. There is one value per association for now.
  3. Make `writeEntry` refuse an assoc entry whose debits and credits don't balance per `fundRef`.

### C-7 (Low). The charge does not carry its whole rounding adjustment or its full basis.

- **Where:** `Levy.residualMinor` records only the stage-2 cent within the Unit (schema comment: "Cents this Levy took from the remainder within its Unit").
- **Evidence (probe).** Quotas 3333/3333/3334 on 1.00: Unit c took the stage-1 cent (34, exact 33.34). **Its sole owner's Levy says `residualMinor: 0`.** The Levy also lacks its Unit's amount and the weight total, so it cannot be recomputed from the Levy alone. The full basis is on the LevyRun (`unitAllocations`, `plannedLevies`), which is never edited.
- **Minimal fix:** store `unitAmountMinor`, `unitResidualMinor` and `ownerWeightTotal` on each Levy at issue. The charge is then self-describing, which is the snapshot rule.

### C-8 (Low; latent on a UTC server). C works in process-local midnight while B and E work in UTC days.

- **Where:**
  - `startOfLocalDay` (`levy-run.service.ts:50, 315`), `getFullYear` for the number year (`:221`) and the date-fns calendar periods are all process-local.
  - B stores effective dates at UTC midnight (B-9) and keys days in UTC (`ownership-period.ts:100`).
  - E's statement and reconciliation periods are UTC days (E-6).
- **Evidence.** My test process ran on the machine's zone, UTC+3. The run stored `periodStart` as `2025-12-31T21:00:00Z` for 1 January (P2 output). On such a server:
  - a quota or membership B wrote effective `2026-03-01T00:00Z` is not in force at C's `periodStart` (`:119`), so March would be billed on February's quotas;
  - a UTC-day reconciliation would put March's levy in February.
- **Current status.** This is correct only under `TZ=UTC`. The harness asserts that (controls C1), and the plans say production runs that way. It is PM's known-bugs row 7, carried into assoc by the lift.
- **Minimal fix:** in assoc, build `periodStart` and `periodEnd` with `Date.UTC`, and derive the number year with `getUTCFullYear`. Alternatively, refuse to start the process unless `new Date(0).getTimezoneOffset() === 0`.

### C-9 (Low). An interrupted run is silent, and a concurrent caller is told EXISTS for a run that isn't finished.

- **Evidence:**
  - **P8.** Two runs at once in the same year: one exhausted its 5 retries (P2034) and was left **ISSUING with 0 of 10 Levies**. Nothing raises an alarm, and nothing resumes it until someone calls again. That period is half billed meanwhile.
  - **`:388-390`.** The loser of the claim race returns `EXISTS` with whatever Levies the winner has written so far.
- **Minimal fix:**
  1. Return the run's real status (`ISSUING`) instead of EXISTS when it isn't ISSUED.
  2. When `completeRun` throws, record a `PostingFailure` (`ASSOC_LEVY_RUN_INCOMPLETE`), as M4 requires for a failure that would otherwise be quiet.

---

## Not defects, checked

- **No edit or delete paths.** None exist for Levy or AssocBudget. LevyRun is updated only from ISSUING to ISSUED (`:289`).
- **Manual Journals can't reach association accounts.** The Company's Manual Journals are limited to Company-Book accounts (`accounting.service.ts:828-830`).
- **Zero budgets.** A zero budget records a run with 0 Levies, posts nothing, and is ISSUED immediately.
- **Strict books gate.** It is checked before the run claims its period, so a refusal writes nothing (C's test, on my mongod).

**Defects found: 9** (C-1 to C-9). This is not an empty review.
