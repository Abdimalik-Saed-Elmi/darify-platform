# Brief 11 — section 11 report: round 7's decided-but-unbuilt items

**Date:** 2026-11-08
**Branch:** sukaan-api `spike/b11-r7`, from `spike/b9-integration` @ `4c4008d` (the LOCAL branch: `origin/spike/b9-integration` did not exist when the worktree was made; see "Wrong in the brief"). **Worktree:** `C:\dev\sukaan-wt\b11-s11`.
**Model:** Fable, one agent, no subagents.
**Mongod:** 127.0.0.1:27189 (free when checked; 27193 not needed), dbpath `C:\dev\sukaan-wt\.mongo-b11-s11`, left running. **Scripts and raw outputs:** `C:\dev\sukaan-wt\.b11-s11-scripts\` (`common.sh`, `gm.sh`, `mongo-tests.sh`, `mongo-up.sh`, `replace-fixtures.py`, the reviewer's fixture as run `r7-measure.as-run.test.ts`), outputs in `.b11-s11-scripts\out\`.
**Commits** (as abdimalik, no co-author line), pushed to `origin/spike/b11-r7`:

| Commit | Items | Golden master | Mongo suites (live, all three URLs) | tsc | Architecture |
|---|---|---|---|---|---|
| `2f2c9e9` | R7-SA-8, R7-SA-7, R7-SA-4 | 31/31 identical (slot 1, 00:30–00:32; `out/gm-c1.*`) | 12 files, 114/114 (`out/mongo-c1.txt`) | clean | 106/106 |
| `f3a8f73` | R7-AS-6, R7-AS-1, R7-B1-1(c) | 31/31 identical (slot 1, 00:43–00:47; `out/gm-c2.*`) | 12 files, 115/115 (`out/mongo-c2.txt`; handover 29 incl. the new portal test) | clean (`out/tsc-c2b.txt`, after the last test edit) | 106/106 |

**Full FakePrisma suite on commit 2's tree** (`out/full-c2.txt`): 1507 passed, 87 skipped (the mongo files without a URL), 2 failed: the module-switch proof's route count (57 → 59, fixed before the commit, 23/23) and `ownership-single-writer` timed out at 5 s under load (alone: 4/4, as AS's report also saw). Each gate ran on the worktree as it stood before the commit (the first gate run had the second commit's files only as uncommitted work in progress for tsc and the architecture test, started minutes before them; the golden master and mongo suites for commit 1 ran on exactly commit 1's tree).

## What was built, each with its fail-then-pass test

Tests marked GUARD pass on the parent too; they pin what must not change. "Parent" = the tree at `4c4008d` plus the new test files only (the parent versions of every changed source file were checked out, the tests run, my versions restored: `out/parent-sales-b11-r7.txt`, `out/parent-assoc-b11-r7.txt`, `out/parent-b1-portal.txt`).

### R7-SA-8 — the shared-owner rule is a secondary check (`src/areas/sales/double-sale.ts`, `title/title-chain.service.ts`)

- `SHARED_PRIOR_OWNER` fires only when location and plot identity do **not** already tell the two chains apart (`distinguishedBy`): both chains carry coordinates that count as location evidence (round 7 N-1: ≥ 4 dp, accuracy within 15 m) and no pair of values they ever held fell within the radius; **or** both carry a plot or parcel number and no pair matched (a shared number across two districts is told apart, SA-RD-7's veto kept). A chain with neither distinguishes nothing, so the shared owner stays the only signal and the rule fires as before. Units in one Building are not compared on either (R6-H-1), so they are never distinguished here; H-11 is unchanged.
- SA's option (d), kept as a secondary filter: `recordSaleOnTitleChain` now passes `saleDealId` to `addTitleLink`, whose Unit Event is `LINK_RECORDED_BY_SALE` (with the deal id); a shared owner whose link **on the other chain** the system itself wrote at a checked close is skipped. No schema change: it is the Unit Event's facts, as H-3's history already is.

| Test (`src/areas/sales/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| two plots 500 m apart, each with its own plot number: the shared first owner holds nothing | `expected Error: Sale refused… to be null` | pass |
| coordinates alone (500 m apart, no plot numbers) distinguish | fail | pass |
| plot identity alone (plot 7 and plot 8 in one district, no coordinates) distinguishes | fail | pass |
| coarse coordinates (3 dp) are no location evidence, so they distinguish nothing: still held (GUARD) | pass | pass |
| P11, no location and no plot identity: still caught (GUARD) | pass | pass |
| P12: still caught (GUARD) | pass | pass |
| the SAME plot number on both chains is no distinction: SHARED_PRIOR_OWNER beside SAME_PLOT (GUARD) | pass | pass |
| one chain placed, the other not: still fires (GUARD) | pass | pass |
| (d): the owner's link on the other chain written by a closed system sale: no hold | fail | pass |
| (d) is only a filter: the same link recorded by hand is still held (GUARD) | pass | pass |

**Hold rates on the reviewer's books** (`RECHECK-A3-double-sale.md`'s fixture, `.rev-h2-scripts/v2-probes.as-run.test.ts`, copied in unchanged, run with `-t "R7-SA-1 fixture|review probes C"`, removed again; `out/measure-before.txt` on `4c4008d`, `out/measure-after.txt` on the change):

| Fixture | Before (`4c4008d`) | After |
|---|---|---|
| A: subdivider first owner of 80/120, 15 two-plot owners, coords 5 dp, plots 25 m apart | **80/120 held**, all `SHARED_PRIOR_OWNER` | **0/120** |
| B: no subdivider, 15 two-plot owners, 6 dp | 0/120 | 0/120 |
| C: no subdivider, 15 two-plot owners, 4 dp | 0/120 | 0/120 |
| P11 (same owner gave up 2015 and 2023) | BLOCKED: `NO_TITLE_CHAIN, SHARED_PRIOR_OWNER` | BLOCKED: `NO_TITLE_CHAIN, SHARED_PRIOR_OWNER` |
| P12 (X sold chain A in 2015, current owner on B) | BLOCKED: `NO_TITLE_CHAIN, SHARED_PRIOR_OWNER` | BLOCKED: `NO_TITLE_CHAIN, SHARED_PRIOR_OWNER` |

**The number fell: 80/120 → 0/120, with P11 and P12 still caught.** The principle holds on this fixture. B and C were already 0 (N-2's "gave up title" rule had removed the two-plot-owner holds before this; the 80 were the subdivider, who gave up every plot). The reviewer's probe pair for P11/P12 has empty chains, which is why `NO_TITLE_CHAIN` appears beside the owner match; the owner match is the one this item is about. (The fixture's P13 fails as SA's report already said, N-3: its `OTHERUSER` has no Person; not touched.)

**Ten existing tests pinned the old rule.** Their fixtures gave the two chains distinct, precise coordinates (the `sale()` helpers' default, `MOG + 0.01·n`) or distinct plot numbers, which under R7-SA-8 is exactly the distinguished case: the subdivider. Their intent (a shared owner caught, H-5 P11/P12, H-7 P4/P4b, H-16 P5b, N-1's and N-2's "P11 and P12 still caught", the shared suite's three owner cases) is kept by placing the chains with nothing that tells them apart: a numbered `plotDescription` only, different numbers per chain (`replace-fixtures.py`, each edit commented in place). Files: `b9-sa-defects.test.ts`, `b9-sa-reopened.test.ts`, `src/test-support/double-sale-suite.ts` (also the mongo runner: `double-sale.mongo.test.ts` 24/24 live). N-1's "P12 and P11 are still caught when every chain's coordinates are coarse" had given the chains plot numbers "Invented 61" and "Invented 62": by the owner's own reasoning that is two plots, not P12, so the plot numbers became descriptions and the coarse coordinates stay.

### R7-SA-7 — forfeiture needs no open hold, not a full chain (`deal.service.ts` `forfeit`)

`forfeit` no longer runs `assertNoDoubleSale` (which raised `NO_TITLE_CHAIN` on a unit with no chain). It reads `blockingHolds` only: any hold on the deal not RESOLVED+CLEARED (OPEN, or RESOLVED+UPHELD) refuses with `DoubleSaleBlocked` (409) and a `FORFEIT_BLOCKED` DealEvent, as before. No hold: the deposit is forfeited through the unchanged `settleDeposit`. The close is untouched: title moves there, and the chain is still required.

| Test | Parent | After |
|---|---|---|
| a deal on a unit with NO title chain is forfeited: only money moves, to Owed to Sellers; no chain, no hold written | `promise rejected DoubleSaleBlocked` (NO_TITLE_CHAIN) | pass |
| an OPEN hold still refuses, records FORFEIT_BLOCKED, deposit stays held (GUARD) | pass | pass |
| an UPHELD hold refuses too; RESOLVED+CLEARED does not | pass | pass |

H-4 (G2) in `b9-sa-defects.test.ts` still passes: there the refused close raises an OPEN hold first, and that hold blocks the forfeit.

### R7-SA-4 — a downward correction the Account cannot cover, with an acknowledgement and an alarm (`deal.service.ts` `correctDeposit`)

- `correctDeposit` takes `acknowledgeShortfall?: boolean`; `POST /admin/sales/deals/:dealId/deposit-correction` passes `req.body.acknowledgeShortfall === true`.
- **Default path unchanged:** a correction down posts the Cash & Bank DEBIT with `requireFunds`, and an Account that cannot cover it refuses (`Insufficient balance`), nothing written.
- **Acknowledged:** the DEBIT posts without `requireFunds` (the Account may go negative). In the same transaction: the `DEPOSIT_CORRECTED` DealEvent's facts carry `acknowledgeShortfall: { byUserId, at, accountId, balanceAfterMinor, shortfallMinor }` (attributed and dated: the correction's user and business date); and, when the balance after is negative, `raisePostingFailure` writes the durable alarm row `operation SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED`, `sourceType SALES_DEPOSIT_CORRECTION`, `sourceId <dealId>`, `errorName ACCOUNT_SHORT`, message "Cash & Bank Account … is short by … after the deposit on deal … was corrected from … to …: the cash removed was never received, and the shortfall was acknowledged by user …. Reconcile the Account." (`posting-failure.service.ts`, additive constant in a marked block). Written with the transaction's client, so the correction and its alarm exist together or not at all. Acknowledged with enough funds: the acknowledgement is recorded with `shortfallMinor 0` and no alarm. On a correction UP the flag is ignored.

| Test | Parent | After |
|---|---|---|
| refused by default, nothing moves, no alarm (GUARD) | pass | pass |
| acknowledged: allowed, recorded on the DealEvent (who, when, how short), alarmed, postings asserted exactly | `promise rejected … Insufficient` | pass |
| acknowledged but covered: no shortfall, no alarm | fail (`acknowledgeShortfall` undefined) | pass |
| acknowledgeShortfall on a correction UP is not recorded | pass | pass |

### R7-AS-6 — a budget is cancellable (`levy-run.service.ts`, `prisma/schema.prisma`, `LevyController.ts`, `Levy.Routes.ts`)

- New append-only model `AssocBudgetCancellation` (`assoc_budget_cancellations`: budgetId unique, periodStart/periodEnd/totalMinor copied, `reason`, `cancelledById`, `cancelledAt`), registered in `area-register.ts` (assoc).
- `cancelAssocBudget({ companyId, associationId, budgetId, reason, cancelledById })`, `POST /assoc/associations/:associationId/budgets/:budgetId/cancel { reason }`. Refused: reason under 10 characters (`BUDGET_CANCELLATION_REASON_MIN`, as the exclusion's), no signed-in user, a budget of another association (404), **a LevyRun against the budget (409, naming the run)**, a second cancellation (409; also the unique index). In one transaction (re-checked inside): the cancellation row is created and the budget's `AssocBudgetMonth` claims are deleted (the months are released). The budget row is never edited.
- `createAssocBudget`'s overlap check ignores cancelled budgets; `runLevyRun` and `recordLevyExclusion` resolve the period's **live** budget (`liveBudgetFor`) and refuse a cancelled one by name ("…its budget was cancelled on …"). `listAssocBudgets` returns each budget with `cancellation` (or null).
- **Schema change beyond the new model:** `AssocBudget` `@@unique([associationId, periodStart])` became `@@index`. A cancelled row stays (append-only), so the period must be budgetable again beside it; one live budget per period is what the `AssocBudgetMonth` claims (A1 C-3) guarantee, and the cancellation releases exactly those. No production data exists (ADR-049), so this is a `db push` index change and nothing else.

| Test (`src/areas/assoc/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| attributed, dated, reasoned; months released; the period budgeted again and run on the new budget; the list shows the record | `cancelAssocBudget is not a function` | pass |
| a cancelled budget is no budget: run and exclusion refused by name | fail | pass |
| refused once a LevyRun exists; nothing released | fail | pass |
| refused a second time, without a reason, unattributed, or for another association's budget | fail | pass |
| a 3-month budget releases every month | fail | pass |

### R7-B1-1(c) — pre-handover Invoices hidden from the tenant portal (`rent-postings.service.ts`, `controller/tenant/TenantInvoiceController.ts`)

- books: `invoiceCollectionRefusedAfterHandover(db, companyId, invoice)`: true when `assertInvoiceRentGoesToLiveOwner` (D1's standing check, the same rule WaafiPay asks before calling the provider) would refuse; false for an Invoice with no rent, no Unit or no period, as at the money. The refusal is unchanged.
- The tenant portal: `GET /tenant/invoices` leaves out every Invoice with something left to pay (`balance > 0`) that would be refused; `GET /tenant/invoices/:id` answers 404 for one (a kept link). A settled pre-handover Invoice stays in the tenant's history (nothing to pay, no 409 to meet). `src/controller/tenant/**` is pm, which may read books.

| Test (`src/areas/core/unit-handover.mongo.test.ts`, live mongod) | Parent | After |
|---|---|---|
| B11 R7-B1-1(c): the portal does not list a payable pre-handover Invoice; settled history and the buyer's month stay; a kept link is 404; WaafiPay still refuses it (N3) | `expected [ 'INV-25-000001', …(4) ] to not include 'INV-25-000004'` | pass |

### R7-AS-1 — the shortfall on the association's own statement (`src/areas/assoc/association-statement.service.ts`, new)

**No association-level statement existed** on `4c4008d`: brief 8 §E built per-owner statements and the three-way reconciliation; the fund's position lived only in the Journal and on each run's record. So the minimal statement was built: `getAssociationStatement({ companyId, associationId, from, to })`, `GET /admin/associations/:associationId/statement?from&to` (beside the owner statement route, same validation). One section per LevyRun whose period starts in the range: budget, levied (Σ Levies), levy count, excluded; each exclusion as its own `EXCLUSION_SHORTFALL` line (Unit number, days, reason, who recorded it and when, the amount, one sentence). Totals: budgeted, levied, `shortfallMinor = budgeted − levied` (= Σ excluded), received (payments by `paidAt` in the period, cancelled ones left out). `shortfall.note` is one sentence for the committee ("The fund is short of its budget by 200.00 USD: 1 exclusion of 1 Unit with no Owner, levied on nobody and borne by the association (round 7, R7-AS-1)."), null when nothing was excluded. Read-only: LevyRun, Levy, LevyPayment, Unit.

| Test | Parent | After |
|---|---|---|
| the March statement carries the exclusion as its own shortfall line (Unit W-3, days, reason, who, 20 000) and the totals tie (100 000 = 80 000 + 20 000) | `Cannot find module './association-statement.service'` | pass |
| nothing excluded: no line, no note; a run outside the period is not on it | fail | pass |
| an unknown association is refused | fail | pass |

## Postings, for the ledger reviewer (SA-4, AS-6, AS-1)

**R7-SA-4**, asserted exactly in the test (received 25 000, bank balance since spent down to 100, corrected to 2 500 with `acknowledgeShortfall`):

```
SALES_DEPOSIT_RECEIVED   [<deal>]:              Dr Bank 25000                / Cr Buyer Deposits Held 25000
SALES_DEPOSIT_CORRECTION [<deal>:correction:2]: Dr Buyer Deposits Held 22500 / Cr Bank 22500
Cash & Bank: CREDIT 25000 SALES_DEPOSIT (balance 26000); DEBIT 22500 SALES_DEPOSIT_CORRECTION (balance -22400), posted WITHOUT requireFunds
PostingFailure (not a posting): SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED / SALES_DEPOSIT_CORRECTION / <deal> / ACCOUNT_SHORT "short by 22400 … Reconcile the Account."
DealEvent DEPOSIT_CORRECTED facts.acknowledgeShortfall = { byUserId, at 2026-11-03, accountId, balanceAfterMinor -2240000, shortfallMinor 2240000 }
```

Afterwards: held 2 500, bank ledger 2 500, Account balance −22 400. The Journal lines are the same two as any correction down (`planHeldDepositCorrectionJournal`, unchanged); only the Cash & Bank `requireFunds` gate is lifted, and only under the acknowledgement. Every entry balances; no REVENUE line. The default path still refuses before anything is written. **Question for the ledger reviewer:** the negative Account balance is deliberate (the imaginary cash never existed, so the books now say so); if the preferred treatment is a suspense/receivable line instead of a negative bank balance, that is a plan change, not a gate change.

**R7-SA-7** (not on the review list, stated for completeness): the forfeit posting is unchanged, `SALES_DEPOSIT_FORFEIT [<deal>]: Dr Buyer Deposits Held 25000 / Cr Owed to Sellers 25000`; only its gate changed (no new check, no chain needed, a blocking hold still refuses).

**R7-AS-6:** no posting. A budget has no Journal Entry; the cancellation writes one `AssocBudgetCancellation` row and deletes the budget's `AssocBudgetMonth` claim rows. It is refused once a LevyRun exists, so no posted Levy (`ASSOC_LEVY` entries) is ever left standing on a cancelled budget, and the reconciliation's RUN_TOTAL check is untouched.

**R7-AS-1:** no posting. The statement is a read over LevyRun, Levy, LevyPayment and Unit; `budgeted − levied = Σ excluded` is asserted. The excluded amount is still levied on nobody and posted nowhere (R6-B-1, as built): the fund is credited Σ Levies only, and the statement now says so and why.

## RUN-DECISIONS

1. **R7-SA-8, "distinguished" is decided on the chains' CURRENT identifiers,** while a match (loc/plot) is still looked for across every value either chain ever held (H-3). An edit that moves a plot away does not make the chains "distinguished" if any earlier pair matched, because then `loc`/`plot` is set and the distinction is refused.
2. **R7-SA-8, an Address is not a distinction.** Two different Address texts do not tell chains apart (a plot can carry two addresses); only coordinates that count and plot/parcel numbers do, as the owner's answer names them.
3. **R7-SA-8, option (d) applies to the other chain's link only** (SA's wording: "the shared owner's other link was itself recorded by a closed system sale"), not to this chain's link. Symmetric treatment was considered and left out as wider than decided.
4. **R7-SA-8 changed ten existing tests' fixtures,** not their assertions (listed above). Nothing else in the sales suites moved: 197 passed across `src/areas/sales` and `src/controller/admin/sales`.
5. **R7-SA-7 blocks on UPHELD as well as OPEN.** The answer says "open hold"; an upheld hold is a confirmed double sale, where paying the "seller" is the loss the answer describes. RESOLVED+CLEARED does not block.
6. **R7-SA-4's acknowledgement is recorded whenever the flag is given on a correction down,** with `shortfallMinor 0` when the Account could cover it; the alarm row is written only when the balance after is actually negative. The flag is ignored on a correction up (nothing to acknowledge).
7. **R7-SA-4's alarm is written inside the correction's transaction** (`db: tx`), unlike the other PostingFailure writers, which write after a rolled-back transaction with a plain client. Here the transaction commits, and the alarm must not be lost if it does.
8. **R7-AS-6 deletes the `AssocBudgetMonth` claim rows.** They are a lock, not a record (A1 C-3); the record is the cancellation row, which copies the budget's period and amount. AS's "nothing in src deletes a row" no longer holds for this one claim table, and the schema comment says so.
9. **R7-AS-6 dropped `AssocBudget`'s period uniqueness** (`@@unique` → `@@index`), the only way to keep the cancelled row and budget the period again without editing it. One live budget per period is kept by the month claims; `liveBudgetFor` picks the live one.
10. **R7-AS-6's cancellation reason minimum is 10 characters,** the exclusion's (R6-B-1), not the hold note's 20.
11. **R7-AS-1 built a new statement** because none existed (see "Wrong in the brief"). It includes `receivedMinor` (payments by paidAt, cancelled left out) so the committee sees budgeted / levied / short / received on one page, but no running fund balance: that is the reconciliation's job (E-2, E-3), not re-implemented here.
12. **R7-B1-1(c) hides only Invoices with something left to pay.** A settled pre-handover Invoice has no "Pay" and is the tenant's receipt history; hiding it would lose that for no support call saved. The detail endpoint hides the same set (404), so a kept link behaves like the list.
13. **Gates per commit:** two commits, not six. Commit 1 = the three sales items (one golden master, one mongo run); commit 2 = AS-6, AS-1 and B1-1(c), whose tests were all green together before any of them was committed. The orchestrator's "commit each item as soon as its gates pass" was read as "no item waits on a later one", and no item did.
14. **Section 9's port rule:** 27189 was free, so 27189; the scripts refuse any port but 27189 or 27193.

## Wrong in the brief, or not as described

- **`origin/spike/b9-integration @ 4c4008d` does not exist on the remote.** `git fetch origin spike/b9-integration` answered "couldn't find remote ref". The LOCAL branch `spike/b9-integration` is at `4c4008d` (worktree `b9-int`), and `b11-s9` is also at `4c4008d`; the branch was cut from the local ref. Nothing was pushed by me to `spike/b9-integration`.
- **The worktree `C:\dev\sukaan-wt\b11-s11` did not exist** at the start (the brief states it as given); it was created with `git worktree add … -b spike/b11-r7 4c4008d`, and `node_modules` copied from `b9-int` (same commit), then `prisma generate` after the schema change.
- **R7-AS-1 assumes an association statement exists** ("on the association's own statement, not only on the run's record"). None does on `4c4008d`: brief 8 §E's "statements" are per owner, and the committee's document was the reconciliation row. The item therefore built the statement itself (minimal, read-only). If the owner meant the owner statements (each owner's page carrying the association's shortfall), that is a different change and a short one.
- **"Measure on … fixture B"**: fixture B was already 0/120 on `4c4008d` (N-2's rule, merged at integration 5, removed the two-plot-owner holds), so B cannot fall further; the brief's "(currently 80/120 held)" is fixture A. Both are reported.
- **The ledger reviewer is to review SA-4, AS-6 and AS-1:** AS-6 and AS-1 post nothing (stated above), so for them the review is of what is NOT posted and of the read.
- **Scripts dir and GM slot protocol** as written worked; the `.gm-slot-1` directory reappeared seconds after my trap released it (another section took it), which is the protocol working, not a leak.

## Not done, and why

- **No web change.** sukaan-web is out of scope for this run (contract §5 section 9); the new `cancel` endpoint, the `acknowledgeShortfall` flag and the association statement have no screens. The tenant portal API now hides the Invoices; the portal screen needs no change for that.
- **R7-SW-2's ADR-008 amendment and R7-GU-1's Phase 1 task** are the orchestrator's (contract §5), not touched.
- **The docs repo is untouched by me except this report.** Nothing committed there.

## Files

Commit 1 (`2f2c9e9`): `src/areas/sales/double-sale.ts`, `src/areas/sales/title/title-chain.service.ts`, `src/areas/sales/deal.service.ts`, `src/controller/admin/sales/DealController.ts`, `src/services/books/posting-failure.service.ts`, `src/areas/sales/b11-r7.test.ts` (new, 17 tests), `src/areas/sales/b9-sa-defects.test.ts`, `src/areas/sales/b9-sa-reopened.test.ts`, `src/test-support/double-sale-suite.ts`.
Commit 2 (`f3a8f73`): `prisma/schema.prisma` (AssocBudgetCancellation; AssocBudget index), `src/architecture/area-register.ts`, `src/areas/assoc/levy-run.service.ts`, `src/areas/assoc/association-statement.service.ts` (new), `src/controller/admin/assoc/LevyController.ts`, `src/routes/admin/assoc/Levy.Routes.ts`, `src/controller/admin/association/AssociationStatementController.ts`, `src/routes/admin/association/AssociationStatement.Routes.ts`, `src/services/books/rent-postings.service.ts`, `src/controller/tenant/TenantInvoiceController.ts`, `src/areas/assoc/b11-r7.test.ts` (new, 8 tests), `src/areas/core/unit-handover.mongo.test.ts` (+1 test), `src/routes/admin/module-switch-proof.test.ts` (the route enumeration pins 59, was 57: the two new assoc routes, both behind the assoc gate).

---

1. Six round-7 items built on `spike/b11-r7` from `4c4008d`, in two commits, pushed; each with a test that fails on the parent and passes after.
2. R7-SA-8: the subdivider fixture fell from 80/120 held to 0/120; P11 and P12 are still caught. The principle holds; option (d) kept as a filter.
3. R7-SA-7: forfeit blocks only on an uncleared hold; no chain needed. R7-SA-4: acknowledged downward correction, attributed on the DealEvent, alarm row in the same transaction; default still refuses.
4. R7-AS-6: append-only budget cancellation releasing the month claims, refused once a LevyRun exists; AssocBudget's period uniqueness became an index to allow it.
5. R7-AS-1: no association statement existed, so a minimal read-only one was built, with each exclusion as a shortfall line and budgeted = levied + shortfall.
6. R7-B1-1(c): the tenant portal hides payable pre-handover Invoices (list and detail); the refusal is unchanged.
7. Gates on both commits: golden master 31/31 identical, all 12 mongo suites live, tsc clean, architecture 106/106; ten old-rule sales fixtures re-placed, assertions unchanged.
8. Wrong in the brief: no `origin/spike/b9-integration`; the worktree did not exist; no association statement to put the shortfall on; fixture B was already 0.

---

## Reopened after ledger review

**Date:** 2026-11-09. **Review:** `LEDGER-REVIEW-S11.md` (defects D1–D6, conditions C1–C3). **Base:** `spike/b11-r7` @ `f3a8f73`; worktree `C:\dev\sukaan-wt\b11-s11`. **Model:** Fable, one agent, no subagents.
**Mongod for this reopening:** 127.0.0.1:27193 (as assigned), dbpath `C:\dev\sukaan-wt\.mongo-b11-s11b`, started fresh; `common.sh` now refuses any port but 27189/27193 and `assert_my_mongod` checks, before every golden-master and mongo run, that the process on the port serves this dbpath (it did on every run: pid 3064, `--dbpath C:\dev\sukaan-wt\.mongo-b11-s11b`). Stopped at the end. **Scripts:** `.b11-s11-scripts\` (`common.sh`, `gm.sh`, `mongo-tests.sh`, `gates-cpu.sh`, `nul-scan.py`); outputs in `out\` (`gm-d1.*`, `mongo-d1.txt`, `tsc-d1.txt`, `arch-d1.txt`, `parent-d1.txt`, `parent-d2-d6.txt`, `probes-after.txt`, `race-mongo-first.txt`, `gm-d26.*`, `mongo-d26.txt`, `tsc-d26.txt`, `arch-d26.txt`, `regress-d26.txt`).
**Reviewer's probes:** `.b11-ledger-scripts\zz-ledger-probes-{sales,assoc}.test.ts`, copied into the tree, run and removed again (nothing committed). On `f3a8f73` all 10 pass, each asserting its defect. After the fixes, exactly the five that assert a defect FAIL (P-SA7-1, P-SA7-2, P-SA4-1, P-AS6-1, P-AS1-2) and the five that pin correct behaviour still pass (P-SA4-2, P-SA4-3, P-AS6-2, P-AS6-3, P-AS1-1): `out\probes-after.txt`.

**Commits** (as abdimalik, no co-author line), pushed to `origin/spike/b11-r7`. D1 is high severity and went first, on its own, as instructed.

| Commit | Defects | Golden master | Mongo suites (live, all three URLs) | tsc | Architecture |
|---|---|---|---|---|---|
| `61320b7` | D1 | 31/31 identical (slot 1, 19:05–19:06; `out/gm-d1.*`) | 12 files, 115/115, 0 skipped (`out/mongo-d1.txt`) | clean (`out/tsc-d1.txt`, 0 lines) | 106/106 (`out/arch-d1.txt`) |
| `cc70ca4` | D2–D6 | 31/31 identical, twice: slot 2, 19:32–19:33 (`out/gm-d26.*`), and again on the exact committed tree after the race test's last edit, slot 2, 19:40–19:42 (`out/gm-d26b.*`) | 13 files, 117/117, 0 skipped (`out/mongo-d26.txt`; re-run on the committed tree `out/mongo-d26b.txt`, 117/117) | clean (`out/tsc-d26.txt`; re-run `out/tsc-d26b.txt`, 0 lines) | 106/106 (`out/arch-d26.txt`) |

Mongo per suite, commit 1: association 4, assoc-statements-fund 11, levy-payments 2, levy-run 7, unit-handover 29, hidden-traces 2, deal.service 4, double-sale 24, role-tables 3, counter-floor-survey 4, partial-unique-indexes 22, gateway-overpayment-survey 3; nothing skipped. Commit 2: the same twelve with the same counts, plus levy-run-cancel-race 2; nothing skipped (both runs).
Regression over `src/areas/assoc`, `src/areas/sales`, `src/services/books`, `src/controller/admin` on commit 2's tree (`out/regress-d26.txt`): 48 files passed, 543 tests passed, 34 skipped (the 8 mongo files, which have no URL in that run and are covered by the live run above).

"Parent" below = the tree with f3a8f73's versions of the changed source files and the new tests (`git checkout f3a8f73 -- <files>`, run, my versions copied back; `out\parent-d1.txt`, `out\parent-d2-d6.txt`). GUARD = passes on the parent too; pins what must not change.

### D1 (high, R7-SA-7): forfeiture runs the double-sale check, ignoring only `NO_TITLE_CHAIN` (`61320b7`)

`assertNoDoubleSale` takes `ignoreKinds` (`double-sale.ts`): matches of those kinds are left out before anything is held or blocked. `forfeit` (`deal.service.ts`) runs it with `{ NO_TITLE_CHAIN }`, which covers both keys (no chain, and a chain that is EMPTY), as the reviewer prescribed. So: a missing chain does not freeze a defaulting buyer's deposit (round 7's ruling); positive evidence (`SELLER_NOT_TITLE_HOLDER`, `SAME_UNIT`, a matched plot…) raises an OPEN hold, records `FORFEIT_BLOCKED` and refuses with 409 (A3 H-4 restored); an uncleared hold already on the deal blocks as before (the `blockingHolds` read is subsumed: the check throws on any hold not RESOLVED+CLEARED). The forfeit posting is unchanged.

| Test (`src/areas/sales/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| D1: the chain names ANOTHER current owner: refused, `SELLER_NOT_TITLE_HOLDER` hold raised, FORFEIT_BLOCKED, deposit stays held, Owed to Sellers 0, one Journal Entry only | `promise resolved … instead of rejecting` | pass |
| D1: the Unit already sold to another buyer by a CLOSED deal: refused (`SAME_UNIT`), the hold carries no NO_TITLE_CHAIN match, nothing owed | fail | pass |
| D1: a chain with no owner and nothing placing the plot (EMPTY) is no block: forfeited, no hold (GUARD) | pass | pass |
| D1: once the hold is RESOLVED and CLEARED by the parties, the same forfeiture goes through | fail | pass |
| R7-SA-7's three earlier tests (no chain: forfeited, no hold; OPEN hold refuses; UPHELD refuses, CLEARED does not) and H-4 (G2) in `b9-sa-defects.test.ts` | pass | pass |

Reviewer's probes P-SA7-1 and P-SA7-2 now fail at `expect(out.state).toBe("FORFEITED")`: the forfeit rejects with `DoubleSaleBlocked`.

### D2 (medium, R7-AS-6): the cancellation and the run cannot both commit (commit 2)

- **Schema (additive, `db push`; no production data, ADR-049):** `AssocBudgetMonth.levyRunId String? @db.ObjectId`, the run that billed the month.
- **`runLevyRun`** claims its period in ONE transaction (`withCashAndBankTransaction`, re-run on a write conflict): (1) re-reads the budget's `AssocBudgetCancellation` and refuses by name if there is one; (2) creates the LevyRun; (3) `updateMany` writes `levyRunId` onto every `AssocBudgetMonth` row of the budget and asserts `count === months of the period`, else refuses (409). The cancellation's `deleteMany` touches the same documents in its own transaction, so MongoDB aborts one of the two with a write conflict (P2034); the runner re-runs it and the re-run sees the other's record (`cancelAssocBudget`'s in-transaction `refuse` finds the LevyRun; the run's re-check finds the cancellation). If five re-runs all conflict, the P2034 is mapped to a 409 naming the other side, on both paths. The unique-index path for two simultaneous runs is unchanged.
- Because a run on a cancelled budget can no longer exist, the replacement budget's run is its own (CREATED on the replacement), and a second call returns that run (EXISTS).

| Test | Parent | After |
|---|---|---|
| `assoc/b11-r7.test.ts` D2: a cancellation that commits while the run is planning (the reviewer's P-AS6-1, via the same `wrap` hook): the run rejects `/cancelled/`, no LevyRun, no Levy, no Journal Entry, months released; the replacement budget's run is CREATED on the replacement, its month row carries the new run's id, a second call is EXISTS on it | run resolved `CREATED` | pass |
| D2: the cancellation holds its transaction open (record written, months deleted, uncommitted) while the run claims: the run commits; the cancellation's commit conflicts (P2034), is re-run, and is refused `Levies were issued against this budget`; no cancellation row | fail | pass |
| D2: the run holds its claiming transaction open while the budget is cancelled: the cancellation commits; the run's commit conflicts, is re-run, and refuses `/cancelled/`; no LevyRun, no Levy, no posting, months released | fail (the parent's run claims with a plain create outside any transaction) | pass |
| D2: an ordinary run writes its id on the budget's month rows; a 3-month budget's run claims all three; cancellation then refused | fail (`levyRunId` never written) | pass |
| **`assoc/levy-run-cancel-race.mongo.test.ts` (new, live mongod, `TIER2_INDEX_TEST_URL`)**: both interleavings above on REAL MongoDB transactions, one held open past its last write while the other runs; the attempting side takes its snapshot first and only then releases the held transaction, so its write MUST meet MongoDB's write conflict: both cases took exactly 2 attempts (asserted; printed in `out/mongo-d26b.txt`: `the run's claim took 2 attempt(s)`, `the cancellation took 2 attempt(s)`), the first aborted with P2034 and the re-run refused on the other side's committed record | not run on the parent (its run has no claiming transaction to hold) | 2/2 |

Reviewer's probe P-AS6-1 now fails at `expect(cancelled).toEqual([b.id])` after `run(3)` rejected (`/cancelled/`): nothing stands on the cancelled budget.

### D3 (low): `liveBudgetFor` refuses two live budgets (commit 2)

If more than one live budget starts the period, `liveBudgetFor` throws `ConflictError` (409) naming the count, the period and the budget ids ("… cannot be levied or excluded until all but one are cancelled"); it no longer returns the newest. Test (`assoc/b11-r7.test.ts`): a second live March budget seeded past the month claims; `runLevyRun` and `recordLevyExclusion` are refused by name, nothing is written; cancelling the duplicate makes the run go through on the first. Parent: the run resolved on the newest budget; after: pass.

### D4 (low, R7-AS-1): the statement's shortfall reconciles to the recorded exclusions (commit 2)

`association-statement.service.ts`: per run, `shortfall = Σ exclusion lines` (and the run's stored `excludedMinor` must equal it), `unissuedMinor = budget − levied − excluded`, `incomplete = unissued > 0`. An ISSUING run's remainder is shown as its own `NOT_YET_ISSUED` line (run, status, planned vs issued count, amount, one sentence: "… This is not a shortfall; the run must be called again to finish.") under a new `notYetIssued` section with its own note; `totals` gains `notYetIssuedMinor`. The identity `budgeted = levied + shortfall + notYetIssued` is asserted per run and in total. A run that cannot satisfy it (an ISSUED run with a remainder, a negative remainder, or a record disagreeing with its lines) makes the statement REFUSE (500, `does not reconcile: budget …, levied …, excluded …`) rather than put a guessed number before the committee (the reviewer's "or refuse" option, applied to the corrupt case only).

| Test (`assoc/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| D4: an ISSUING run with 1 of 2 Levies posted: shortfall 0, no line, no note; `notYetIssued` 50 000 with its line (`1 of 2 planned Levies posted, 500.00 USD … not a shortfall`), run marked `incomplete`; identity holds | `expected 50000 to be 0` | pass |
| D4: an ISSUED run whose Levies and record disagree (remainder, or levied > budget) is refused, not stated | resolved | pass |
| R7-AS-1's two earlier statements (one exclusion; nothing excluded), now also asserting `notYetIssuedMinor: 0`, `incomplete: false`, empty `notYetIssued` | pass | pass |

Reviewer's probe P-AS1-2 now fails at `expect(s.totals.shortfallMinor).toBe(50_000)` (it is 0; `notYetIssuedMinor` is 50 000).

### D5 (low, R7-SA-4): `shortfallMinor` is this correction's shortfall (commit 2)

`correctDeposit`: `accountShortMinor = −balanceAfter` (the Account's whole negative balance) and `shortfallMinor = min(differenceMinor, accountShortMinor)` (what THIS correction took past zero, never more than it removed). Both are on the DealEvent's `acknowledgeShortfall`; the alarm message says "of the D removed, S was cash never received (the Account was already short by B before this correction)". The alarm is still written only when `shortfallMinor > 0`.

| Test (`sales/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| D5: Account already at −5 000, correction removes 1 000 (the reviewer's P-SA4-1): `shortfallMinor 100 000`, `accountShortMinor 600 000`, `balanceAfterMinor −600 000`; message names 6000 / 1000 / 5000 | `expected 600000 to be 100000` | pass |
| D5: Account at 10 000 covers part of 22 500 removed: `shortfallMinor 1 250 000` < difference | fail | pass |
| R7-SA-4's earlier exact assertion, now also `accountShortMinor: 2 240 000` | pass | pass |

Reviewer's probe P-SA4-1 now fails at `expect(ack.shortfallMinor).toBe(600_000)` (it is 100 000).

### D6 (low, R7-SA-4): the alarm's write does not swallow its error (commit 2)

`posting-failure.service.ts`: `writePostingFailure(tx, input)` writes the row and THROWS on failure; `logPostingFailure(input)` emits the tagged line; `raisePostingFailure` is unchanged in behaviour (log, then try the write, never throws) and is now composed of the two. `correctDeposit` uses `writePostingFailure(tx, …)` inside its transaction and `logPostingFailure` after `dealTransaction` has returned, so a client-side write failure aborts the correction with the alarm (they commit together or not at all), and the tagged line is never emitted for an attempt that rolled back.

| Test (`sales/b11-r7.test.ts`) | Parent | After |
|---|---|---|
| D6: `failOn("postingFailure")` (the write throws client-side): the correction rejects; deposit still 25 000, one Journal Entry, one Account row, no DEPOSIT_CORRECTED event, bank balance unchanged, no alarm row, no tagged log line | `promise resolved …` (committed without its alarm) | pass |
| D6: the tagged line is logged exactly once, after commit, naming the operation, source and `ACCOUNT_SHORT … short by 22400` (GUARD) | pass | pass |

**Kept, as the reviewer recommends:** the negative bank balance on an acknowledged correction; no suspense line. **Conditions C1–C3** (a reader for the alarm; refunds from a negative Account must use another Account; no separate role) are not defects and were not built here; they stand as the reviewer listed them.

### RUN-DECISIONS (reopening)

1. **D1 is an option on the shared check, not a second checker.** `ignoreKinds` filters the found matches before holds are computed, so the hold a forfeiture raises carries only positive evidence; `blockingHolds` stays for `correctDeposit`.
2. **D2 writes a real field (`levyRunId`) rather than a no-op update,** so the claim is a write MongoDB will conflict on, and the month row says which run billed it. P2034 after the runner's five re-runs is mapped to 409 on both sides.
3. **D3 refuses with 409,** not 404: the period has budgets, too many of them.
4. **D4 refuses an ISSUED run that does not reconcile** (500) instead of showing an "unexplained" line; an ISSUING run is stated with its remainder marked not yet issued.
5. **D5 keeps the name `shortfallMinor`** for this correction's uncovered amount (what was "acknowledged") and adds `accountShortMinor`; nothing reads these facts yet (C1).
6. **D6 logs after commit.** The other `raisePostingFailure` callers (rolled-back transactions, plain client) are untouched.
7. **Two commits:** D1 alone first (orchestrator's instruction), then D2–D6 together; the mongo gate for commit 2 includes the new live race suite (13 files).
8. **Port 27193 / dbpath `.mongo-b11-s11b`** for this reopening, as assigned; the first run's 27189 mongod was not running.

### Files (reopening)

Commit 1 (`61320b7`): `src/areas/sales/double-sale.ts`, `src/areas/sales/deal.service.ts`, `src/areas/sales/b11-r7.test.ts`.
Commit 2 (`cc70ca4`): `prisma/schema.prisma` (`AssocBudgetMonth.levyRunId`), `src/areas/assoc/levy-run.service.ts`, `src/areas/assoc/association-statement.service.ts`, `src/services/books/posting-failure.service.ts`, `src/areas/sales/deal.service.ts`, `src/areas/assoc/b11-r7.test.ts` (+7 tests), `src/areas/sales/b11-r7.test.ts` (+4 tests), `src/areas/assoc/levy-run-cancel-race.mongo.test.ts` (new, 2 live tests).

---

1. All six ledger defects fixed on `spike/b11-r7` in two commits (D1 alone: `61320b7`; D2–D6: `cc70ca4`), pushed; 15 new tests, 13 of them failing on `f3a8f73`, 2 GUARD; the reviewer's five defect probes now fail and their five behaviour probes still pass.
2. D1: forfeiture runs `assertNoDoubleSale` with only `NO_TITLE_CHAIN` ignored; a seller without title or a Unit already sold is held and refused, a missing chain is not.
3. D2: the run claims its period in one transaction that re-reads the cancellation and writes `levyRunId` on the budget's month rows; proved both ways on FakePrisma and on a real mongod; a cancelled budget is never levied, the replacement's run is its own. D3: two live budgets refuse.
4. D4: the statement's shortfall is Σ exclusions, an ISSUING run's remainder is "not yet issued" with its own line and note, and the identity is asserted (a run that cannot reconcile is refused).
5. D5/D6: `shortfallMinor` is this correction's uncovered amount beside `accountShortMinor`; the alarm row's write throws inside the transaction and the tagged line is logged after commit. Negative bank balance kept; no suspense line.
6. Gates on both commits: golden master 31/31 identical, every mongo suite live with all three URLs (12 then 13 files, 0 skipped), tsc clean, architecture 106/106; mongod 27193 served `.mongo-b11-s11b` on every run and is stopped.
