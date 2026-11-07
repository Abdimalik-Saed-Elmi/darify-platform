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
