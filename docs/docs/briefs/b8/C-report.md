# Brief 8, section C: the budget and the levy run (report)

**Branch:** `sukaan-api` `spike/b8-c-levy-run`, from `spike/three-lines-base` @ `9043585`. Worktree `C:\dev\sukaan-wt\b8-c`.
**Commits:** `9816dc8` (the lifts and `apportion.ts`), `25f21d1` (the levy run, tip). Both pushed.
**Mongod:** my own, port 27142, dbpath `C:\dev\sukaan-wt\.mongo-b8-c`. Golden-master database `gm_b8_c`; mongo tests use `b8c_levy_run_test`. Stopped at the end.

## 1. Done against the brief's "done when"

| Done when | State | Evidence |
|---|---|---|
| A budget apportions across owners and sums exactly to the budget, in unit tests with awkward numbers | **Done** | `src/utils/apportion.test.ts` (15 tests) and `src/areas/assoc/levy-apportionment.test.ts` (13 tests) cover: 1,000.00 over 7 owners; quotas 3333/3333/3334 at 100.00, 100.01 and 1,000.01; sevenths in basis points (1428 ×6 + 1432); three equal joint Owners; one owner; a zero budget; weight 0; `Number.MAX_SAFE_INTEGER` minor units; input-order independence; **40 owners over 12 periods** in two shapes (40 sole-owner Units at 250 bp; 20 Units × 2 joint Owners with a changing budget): exact every period, with residuals spread to within 1 cent per owner across the year |
| The run is idempotent for a period | **Done** | FakePrisma: a second run returns `EXISTS` and changes no count and no counter; two concurrent runs give one set. Real mongod: after 12 periods, a re-run of period 6 leaves **every document in every collection byte-identical**; two concurrent runs give one set of 42 Levies and 42 entries |
| The ledger agent has confirmed every posting balances | **For the ledger agent.** Section 6 lists the one posting. The tests assert it balances: each entry has 2 lines with Dr = Cr; over 12 periods × 42 Levies on a real mongod, Σ debits = Σ credits = Σ budgets; no REVENUE account is touched | |

What was built:
- **`AssocBudget`** (`assoc_budgets`): one per association per period, `totalMinor Int`. The period is PM's calendar billing window (`periodMonths` 1, 3, 6, 12…), and `periodStart` must open one.
- **`LevyRun`** (`assoc_levy_runs`), `@@unique([associationId, periodStart])`, carries:
  - `status` (ISSUING → ISSUED);
  - the stored plan (`plannedLevies`);
  - the stage-1 allocations (`unitAllocations`);
  - `residualHistory`, which records who took each residual cent, in award order.
- **`Levy`** (`assoc_levies`): one per Owner (Person) per Unit per period, with:
  - `levyNumber LVY-<year>-<5 digits>`, `@@unique([associationId, levyNumber])`;
  - `amountMinor` and `residualMinor`;
  - `basisPoints` and `ownerWeight`, as apportioned;
  - `dueDate`, `periodStart` and `periodEnd`.
- **The API**, under `/api/v1/admin/assoc` behind `requireModule("assoc")`:
  - `POST/GET /associations/:id/budgets`;
  - `POST /associations/:id/levy-runs` (201 CREATED; 200 EXISTS or RESUMED);
  - `GET /associations/:id/levies?periodStart=&personId=&unitId=`.

## 2. How the levy is computed (the hard part)

**Largest remainder, exact.** In `src/utils/apportion.ts`, each share is `floor(total × weight ÷ Σweight)`, computed in BigInt. The cents left over (always fewer than the number of keys) go one each to the largest fractional parts. The shares sum to the total, and each share is within one cent of its exact value (tested).

**Two stages** (`src/areas/assoc/levy-apportionment.ts`):
1. The budget is split across Units by Participation Quota. The quotas in force on the period's first day must sum to exactly 10000, or the run is refused.
2. Each Unit's amount is split across its Owners by Owner's Share, weighted over the period by section B's period-apportionment function: WHOLE_PERIOD gives the period to the Owner of the first day; PRO_RATA weights by Owner's Share × days held.

Stage 1 comes first so that **a Unit's levy never depends on who owns it** (tested). An ownership change moves money between the Unit's Owners, never between Units.

**The residual cent rotates; it does not stick.**
- A tie in fractional parts (equal quotas, exact thirds) is broken by a cycle over the sorted keys. The cycle starts just after the last key that took a cent the previous period.
- That key comes from `LevyRun.residualHistory`, which is recorded per stage: the Units, then the Persons within each Unit.
- Three equal owners get the cent a, b, c, a, b, c. Five owners with 3 cents a period get abc, dea, bcd.
- Without the history the same Unit would take it every period. A test shows exactly that, so the record is what prevents it.
- Rotation only breaks ties: a larger fractional part still wins. So where quotas differ, the same Unit can take the cent every period **by rule**. Round 6 candidate R6-C-1.

**ADR-004's thirds rule is not implemented anywhere** (searched for `ownerShare`, `residualShareHolder` and "largest"). The only code is `OWNER_SHARE_WHOLE`. `apportion.ts` is the one implementation, for levies now and for Owner's Shares when joint ownership is switched on.

## 3. How the run is issued, and what the mongod taught me

My first build issued every Levy and posting in **one** transaction. **On the real mongod it failed:** at 42 Levies, under tonight's machine load, the transaction ran past Prisma's 20 s interactive-transaction timeout ("Transaction already closed"). A large association would hit this on a quiet machine too. The FakePrisma tests could not show it.

The run is now in three steps (`src/areas/assoc/levy-run.service.ts`):
1. **The checks come first,** before anything is written:
   - the association and the budget exist;
   - the quotas sum to 10000 and no Unit is without an Owner;
   - every Owner has a Person;
   - the books will take the postings: a Books Start Date exists and the period does not start before it.

   If any check fails, the run is refused and **nothing is written** (tested on FakePrisma and on mongod).
2. **The run claims its period.** It creates a `LevyRun` with the plan stored on it, guarded by the unique index. A concurrent loser gets P2002 and returns EXISTS, writing nothing.
3. **Each planned Levy is issued in its own transaction:** number, create and post together (`issueLevy`, on the retrying `withCashAndBankTransaction`), so a Levy never exists without its Journal Entry. The run is then marked ISSUED.
   - **If step 3 is interrupted,** the next call finds the run ISSUING and issues only the missing Levies, from the stored plan (`RESUMED`, tested).
   - A Levy already issued for the same run, Unit and Person is skipped, and a unique-index collision with a concurrent issuer counts as issued. A number consumed by a lost attempt is a gap, never reused (M3's rule).

## 4. Reuse table (R5)

Line counts are `git diff --numstat` against `9043585`: additions, with deletions in brackets.

**Reused unchanged**

| File | Lines | Used for |
|---|---|---|
| `src/services/books/books.service.ts` `postJournalEntry` | 639 | the only writer of Journal Entries: balance check in cents, `postingKey` idempotency, strict Books Start Date gate (extended by 8 lines, below) |
| `src/services/books/journal-rules.ts` | 173 | `booksGate`, `roundMoney`, `JournalRuleError` |
| `src/services/financial/cash-and-bank-posting.service.ts` (books-mapped) | 226 | `withCashAndBankTransaction`, the retrying runner (P2034 / write conflicts) |
| `src/services/financial/cash-and-bank-rules.ts` (books-mapped) | 337 | `isRetryableWriteConflict`, through the runner |
| `DocumentNumberCounter` model (books) | — | the Levy counter, a new kind |
| `Ownership` (core): `ownerShare`, `personId`, `startDate`, `endDate` | — | stage 2, read with an explicit select (ADR-018 shim) |
| `src/lib/prisma.ts`, `src/utils/errors.ts`, `src/utils/logger.ts`, `src/utils/company-context.ts` | 34 + 60 + 204 + 10 | R4: reached directly |
| `src/middlewares/module-switch.ts` (section F's; identical copy, 36 lines) | 36 | `requireModule("assoc")` |
| `src/test-support/fake-prisma.ts` | 735 | service tests, in schema mode |
| the `*.mongo.test.ts` pattern (`TIER2_INDEX_TEST_URL`, own database, 127.0.0.1 only) | — | the real-mongod test |
| the golden-master harness | — | every commit |

**Extended or parameterised**

| File | Lines | What changed |
|---|---|---|
| `src/services/books/books.service.ts` | +8 | `PostJournalEntryInput.bookRef?` (A7). It is written only when given, so PM's writes are unchanged |
| `src/services/books/posting-plans.ts` | +2 | `JOURNAL_SOURCE.ASSOC_LEVY` |
| `src/lib/prisma-client-options.ts` | +3 | `bookRef` hidden on JournalEntry and LedgerAccount (A7, a stub of E's) |
| `src/architecture/area-register.ts` | +11 | 3 stub (B) + 3 own models, in a section C block |
| `src/architecture/code-area-map.ts` | +8 | 3 utils → platform; `src/controller/admin/assoc/**` → assoc (A2, A9) |
| `src/routes/admin/index.ts` | +3 | mount `/assoc` |
| `prisma/schema.prisma` | +4 | `bookRef String?` on JournalEntry and LedgerAccount (stub of E's A7 field) |

**Lifted (from → to); PM now calls the lifted code**

| From → to | Lines moved | PM side after |
|---|---|---|
| `services/financial/account-ledger.service.ts` → `services/books/document-numbering.ts` | 120 (the counter `ensureDocumentNumberCounter`, `takeNextNumber`, verbatim; plus `nextDocumentNumber` and `highestSequence`) | +21 (−82): `generateReceiptNumber` and `generateInvoiceNumber` call `nextDocumentNumber`; `receiptNumberFloor` uses `highestSequence`; `ensureDocumentNumberCounter` re-exported |
| `utils/lease-period.ts` (pm) → `utils/calendar-period.ts` (platform) | 162 (calendar windows, months ↔ frequency) | +12 (−152): imports and re-exports them |
| `services/financial/invoice-dates.ts` (pm) → `utils/due-date.ts` (platform) | 39 (the due-day rule) | +5 (−17): `invoiceDueDate` and `normalizeInvoiceDueDay` call it |

**New, about the new domain**

| File | Lines |
|---|---|
| `src/utils/apportion.ts`: largest remainder with rotating ties (contract §2) | 108 |
| `src/areas/assoc/levy-apportionment.ts`: the two stages | 103 |
| `src/areas/assoc/levy-run.service.ts`: budget, run, list | 414 |
| `src/services/books/levy-posting-plans.ts`: the posting plan | 37 |
| `src/controller/admin/assoc/LevyController.ts` | 111 |
| `src/routes/admin/assoc/Levy.Routes.ts` | 19 |
| `prisma/schema.prisma` section C block (`AssocBudget`, `LevyRun`, `Levy`) | 84 |

**Stubs, which integration drops**

| File | Lines |
|---|---|
| `src/areas/assoc/period-apportionment.ts` (B's function; the contract names no interface, so I wrote `apportionPeriodOwners(mode, {periodStart, periodEnd}, spans) → {personId, weight}[]`) | 53 |
| `src/services/books/association-accounts.ts` (E's `ensureAssociationAccounts`, returning `bookRef` too) | 50 |
| `prisma/schema.prisma` B block (`Association`, `AssocUnit`, `ParticipationQuota`, `PeriodApportionment`) | 48 |
| `src/middlewares/module-switch.ts` (F's, identical) | 36 |

**Tests (new):**

| File | Lines |
|---|---|
| `apportion.test.ts` | 124 |
| `levy-apportionment.test.ts` | 150 |
| `levy-run.service.test.ts` | 258 |
| `levy-run.mongo.test.ts` | 178 |
| `document-numbering.test.ts` | 53 |
| **Total** | **763** |

**Totals:**
- **Reused unchanged:** about 2,400 lines of machinery.
- **Lifted:** 321 lines, of which 251 lines left pm.
- **Extended:** +39 lines.
- **New domain code:** 876 lines (108 + 103 + 414 + 37 + 111 + 19 + 84).
- **Stubs:** 187 lines.
- **Tests:** 763 lines.

**What I did not find to reuse:**
- **Document production.** PM has no server-side invoice PDF. The PDF is produced in sukaan-web, and the API only relays a client-made base64 PDF (`InvoiceController.ts:1065`). So a levy notice PDF is a sukaan-web template, not built here; E's statement work goes the same way.
- **PM's "existing invoice for the period" check** (`findExistingInvoiceForPeriod`) is Invoice-shaped. The levy's idempotency is the unique LevyRun instead, with the books `postingKey` as the second guard.

## 5. Golden master and architecture test

- **Base.** My base run on `9043585` (`GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed`, own mongod) is 31/31 identical to the orchestrator's `base-steps`.
- **`9816dc8` (lifts):** 31/31 identical to `base-steps` (`golden-master-out/c-lift.compare.txt`). Architecture test 55/55. tsc clean. The M2/M3 tests are unchanged and pass (`account-ledger.service.known-bugs.test.ts`, `counter-floor-survey.test.ts`).
- **`25f21d1` (levy run):** 31/31 identical to `base-steps` (`golden-master-out/c-levy.compare.txt`, run at 09:18–09:23 holding slot 1). Architecture test 55/55. tsc clean.
- **Tests on `25f21d1`:**
  - `src/architecture`, `src/areas`, `src/utils`, `src/services/books`, `src/services/financial` and `src/lib`: 659 passed and 28 skipped. One test timed out at its 5 s limit under load (`ownership-single-writer.test.ts`, a repository scan); it passes 4/4 when run alone.
  - `levy-run.mongo.test.ts` on my mongod: 4/4.
  - Not run: `npm test` over the whole repository.

## 6. Every posting (for the ledger agent)

There is exactly one.

| When | Entry | Debit | Credit | Amount | Dimensions and keys |
|---|---|---|---|---|---|
| A levy run issues a Levy (`issueLevy`), one entry per Levy, in the same transaction as the Levy row; dated the period's first day (`Levy.periodStart`) | `sourceType ASSOC_LEVY`, `sourceId Levy.id`, `postingKey <companyId>:ASSOC_LEVY:<levyId>`, memo `Levy <number>: <association>`, **`bookRef` = the association's Book** | the association's **Levies Receivable** (`ensureAssociationAccounts().leviesReceivableId`) | the association's **Fund** (`.fundId`) | `Levy.amountMinor / 100`: exact, since the integer is converted once in `minorToMajor` | `unitId` on both lines; no `ownerId`, because `JournalLine.ownerId` is a User, not a Person |

How to verify it:
- **Plan:** `planLevyJournal` in `src/services/books/levy-posting-plans.ts` (37 lines).
- **Strict:** the post is strict, so a missing or earlier Books Start Date throws and rolls the Levy back. The run checks this before it claims the period.
- **Zero:** a zero-amount Levy is not created and posts nothing.
- **Not income:** no REVENUE account appears; Company income is never touched.
- **Never written by this section:** a reversal, a correction, or an amended budget. No path exists to change an issued Levy. Cancelling one is not built.
- **For E and the ledger agent:** until E's reports filter on `bookRef`, the Company-wide ledger reports (`financial-statements.ts`, the trial balance) sum all of a Company's journal lines. So association entries would show in them. A7 requires the Company's trial balance unchanged; that filter is E's.

## 7. RUN-DECISIONS

- C-1. One budget per association per period, created once with no edit (a unique index). Amending one is not built.
- C-2. A zero-amount Levy is not created. A zero budget records a LevyRun with 0 Levies and posts nothing.
- C-3. The Levy number is `LVY-<year of periodStart>-<5 digits>`. PM uses the issue year; the period's year makes a re-run deterministic.
- C-4. Membership (AssocUnit) and quota are taken on the period's **first day**. A quota change mid-period applies from the next period.
- C-5. An Ownership with `ownerShare` unset (pre-step-6) counts as 10000. An Owner with no `personId` refuses the run, naming the Units.
- C-6. The due date is the Company's existing Invoice Due Day of the period's first month, through the lifted rule. No separate levy due day.
- C-7. Levy has no `status` field. Paid or unpaid is D's, derived from allocations.
- C-8. The run is issued per Levy, in its own transaction, and resumes from its stored plan (section 3). A single transaction failed on the real mongod.
- C-9. The `nextDocumentNumber` default format is the bare sequence; every real caller passes `format` and `isTaken` (A6).
- C-10. The assoc module switch is section F's `requireModule("assoc")`, carried as an identical copy. My own env switch was dropped.
- C-11. `bookRef` fields on JournalEntry and LedgerAccount, and their omit lines, are stubs of E's A7 work. `postJournalEntry` gained an optional `bookRef`, written only when given.

## 8. Round 6 candidates

- **R6-C-1. The residual-cent rule (money; touches ADR-004).**
  - **Question:** when cents tie, who takes them?
  - **Options:** (a) rotate, starting after last period's taker, from the recorded history; (b) ADR-004's designated owner, the same one every period.
  - **Default followed:** (a), as the brief asks. A larger fractional part still wins outright, so unequal quotas give the cent to the same Unit by rule.
  - **If wrong:** ADR-004 says ties go to a designated owner and "the same Owner carries it every period", and it calls that "the same method as levy apportionment". The brief contradicts this. If (b) is right, `apportion.ts` takes a `designatedKey` instead of `lastResidualKeys`: one function, a few lines. Issued Levies are not recomputed.
- **R6-C-2. The posting accounts and the accrual date (money).**
  - **Question:** which accounts, and what date?
  - **Options:** Dr Levies Receivable (asset) / Cr Fund, in the association's Book. The Fund's kind is E's stub choice, LIABILITY; equity is the alternative. Dated the period start, or dated the run.
  - **Default followed:** the period start, in the association's Book (A7).
  - **If wrong:** a run made late posts into the past period. If the run date is right, change one field in `issueLevy`. Posted entries need a reversal and re-post.
- **R6-C-3. Numbering per association (A6).**
  - **Default followed:** kind `ASSOC_LEVY`, period `<associationId>:<year>`. Two associations of one Company can therefore both hold `LVY-2026-00001`, and Levy numbers are unique per association, not per Company.
  - **Alternative:** one sequence per Company, a user-visible difference. **If wrong:** change the period key and the unique index. Issued numbers stand.
- **R6-C-4. A Unit with no Owner for the period (money).**
  - **Default followed:** the whole run is refused, naming the Units.
  - **Alternatives:** charge the Unit's share to the developer, the Company, or a suspense account; or spread it over the other Units, which changes everyone's levy.
- **R6-C-5. Books not started (a user would notice).**
  - **Default followed:** a levy run is **refused** without a Books Start Date, or for a period before it. PM instead skips the posting and catches up later.
  - **If wrong:** allow the run and post through books catch-up, as PM does. That needs a catch-up path for `ASSOC_LEVY`.
- **R6-C-6. Two stages, not one (money, a cent either way).**
  - **Default followed:** Units by quota, then Owners. A Unit's levy is independent of its ownership.
  - **Alternative:** one stage over quota × share × days, which is a cent fairer per owner but makes a Unit's total depend on its owners.

## 9. What the brief or contract had wrong, and what amendment 1 made me redo

- **"Per-company module switches" don't exist** (no Entitlement store before step 12). F built an env switch; I write against it.
- **"Reuse the invoice run … produces documents":** there is no server-side document production to reuse (section 4).
- **ADR-004's thirds resolution is unimplemented.** `apportion.ts` is now its implementation.
- **The period-apportionment function has no contract interface.** I defined one (section 4, stubs).
- **What amendment 1 made me redo:**
  - **A6:** the kind changed `LEVY` → `ASSOC_LEVY`; the period is now per association; the Levy unique key is now `(associationId, levyNumber)`, where it was `(companyId, levyNumber)`.
  - **A7:** all postings now carry `bookRef`. That needed the books.service and schema stubs above, because nothing in books could take a Book reference.
  - **A2:** the utils were already mapped.
  - **The orchestrator's later notes:** I queried open ends as `null OR unset` (`effectiveTo`, `endDate`), and the mongo test now leaves them unset. I replaced my own module switch with F's.
- **Process:**
  - **`git stash`:** I used `git stash -u` / `git stash pop` once, at 06:35, before the rule against it. It was popped and dropped, and no other section's stash was touched.
  - **A golden-master run outside the slot rule:** one candidate run was started before the slot rule arrived. It failed at connect (server selection timeout) and produced nothing.
  - **The memory reaper:** my queued, slot-waiting golden-master run was killed for low memory during the 08:40 rate-limit pause. On the orchestrator's 09:11 instruction I checked free memory (933 MB) and ran it once more, holding slot 1, at 09:18–09:23.
  - **D's copy of `document-numbering.ts`:** the file is unchanged since `9816dc8`, so D's verbatim copy matches.
