# Brief 11 — ledger review of section 8 (Phase 0 step 8, the Management Mandate)

**Date:** 2026-11-09. **Reviewer:** ledger reviewer (Opus, no subagents). **Reviewed:** `spike/b11-s8-step8` @ `f2bc481` (from `9043585`), worktree `C:\dev\sukaan-wt\b11-ledger-s8` (detached, read-only; nothing committed or edited). **Scripts and output:** `C:\dev\sukaan-wt\.b11-ledger-scripts\s8\` (`probe.ts`, `probe7b.ts`, `gm.sh`, `out\`). **mongod:** 127.0.0.1:27190, dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger-s8`, checked by an exact `--dbpath` match before and after every run.

**Port incident.** Another reviewer was given 27190 by mistake. It accepted my mongod on a substring match and shut it down at about 19:53. My first golden-master run had started at 19:53:20, so it overlapped the shutdown. I stopped it, released slot 2, deleted its output and did not use it. No probe had run yet. I restarted mongod (pid 13620) on my dbpath and changed the check to an exact match. Every result below comes from after the restart. The database `ledger_d2_race` is not mine; I ignored it.

Read: CONTEXT.md; ADR-007, 009, 010, 016, 023, 025, 030, 040 (H6), 045, 046, and the other ADRs in `docs/decisions`; plan step 8; known-bugs rows 9 and 10; the S8 report; and the full diff `9043585..f2bc481`.

## Verdicts

| Q | Subject | Verdict |
|---|---|---|
| 1 | Fee at payment time; M6 and M10 | **ACCEPT WITH CONDITIONS** (D1, D2) |
| 2 | Backfill | **ACCEPT WITH CONDITIONS** (D3, D6) |
| 3 | One active Mandate | **ACCEPT WITH CONDITIONS** (D1, D2, D4) |
| 4 | PRO_RATA | **ACCEPT WITH CONDITIONS** (D5) |
| 5 | Golden master | **31/31 identical** |

## Q1. Is the fee taken from the Mandate active at payment time, as before?

**Yes, on every path that commits cleanly.** `postOwnerRentCollection` changed in one place only. The old lookup, `tx.unitFeeSettings.findFirst({unitId, companyId, isDeleted:false})`, became `feeSettingsForUnit`: the open Mandate, then its first live row. Before step 8, `unitId` was unique, so the old lookup was "the Unit's one row, if it is live". The new lookup returns the same row whenever that row sits on the open Mandate. Step 8 keeps it there: the row keeps its id and `updatedAt`, and it moves to the next Mandate on a change of Owner. The Owner credited is still the active Ownership at payment time, found by the same query as before. No other money reader of `UnitFeeSettings` exists. `rent-postings`, `rent-posting-plans`, `payment-split` and `books-catch-up`, all listed in known-bugs row 9, read the Owner Ledger rows rather than the fee row. I grepped `src` and `scripts` to confirm. **M6 and M10 are byte for byte the same:** golden master 31/31, which covers P07, P09, P19, P20 and P21.

Probes, each on a real mongod. Each compares `feeSettingsForUnit` with the pre-step-8 lookup.

| Probe | Result |
|---|---|
| P1: PERCENTAGE 10% plus a FIXED 3 additional fee. Owner changes on 15 March. February rent of 200 is collected after the change. | Same row id. Owner credited is **B**, the new Owner, so M6 is reproduced. Fees are 23.00. A's Mandate closed on 15 March with the terms frozen. |
| P2: FIXED 25. Change mid-month, then two part-payments of 200 and 220. | Same row. Fees are 25 and 25, so M10 is reproduced. |
| P3: only a soft-deleted fee row (H6), before and after a change of Owner. | Both lookups return null, and both payments take fee 0. The deleted row stays on A's closed Mandate as history. |

**The condition is D1, a money defect.** It applies only when a Mandate sync is interrupted partway. In P4 that path takes fee 0 where the old code took 10%. D2 is a change in API behaviour.

## Q2. Is the backfill correct?

**Yes, on every shape I built** (`probe.ts`, BF section; pre-step-8 data written raw, then `mandateStepUp`):
- **One Mandate per Ownership row**, including a soft-deleted one, which is mirrored as a deleted Mandate as ADR-030 requires.
- **A Company Mandate for each uncovered span**:
  - before the first Owner, from the first Lease date;
  - between two Owners;
  - for the open tail when no Owner is active.
- **origin:** `BACKFILL` on Owner Mandates, `BACKFILL_ASSUMED` on Company Mandates.
- **feesAreAssumed:** true on every closed backfilled Mandate, false on every open one.
- **closedFeeTerms:**
  - today's live terms on closed Owner Mandates (FIXED 25; PERCENTAGE 8);
  - null on Company spans;
  - null on a soft-deleted Ownership's Mandate;
  - null where the Unit's only row is soft-deleted (H6: today's fee is "none").
- **A deleted Unit** keeps its Ownership mirrors and gets no Company Mandate.
- **Running it a second time** plans 0 creates and 0 changes.

The seed counts in the hook log match the report §1 exactly: 42 open; 40 BACKFILL and 2 BACKFILL_ASSUMED; feesAreAssumed 0 true and 42 false; 38 live and 1 deleted fee rows attached; Unit Events 72 → 72.

**Does any closed Mandate charge anything?** No. `closedFeeTerms` is read only by the up script's own check. No money path reads it, and `feeSettingsForUnit` reads only the open Mandate's rows.

Conditions: D3 (a live sync erases a Company span) and D6 (a refused Unit is left half-written).

## Q3. Is there exactly one active Mandate per Unit?

**The index never lets a second one exist.**
- P5: making a second Ownership active is refused by `one_active_mandate_per_unit`.
- P6: two concurrent changes of Owner in transactions. One aborts on a write conflict, and the end state is 1 active Ownership, 1 open Mandate, with the row on it.
- P6: two concurrent non-transactional "clear" calls. The second Company Mandate is refused by the index, and the end state is 1 open Mandate with the row on it.

**A Unit can end up with no open Mandate, or with a live row stranded off it.**
- D1: an interrupted sync.
- D4: an Ownership made inactive with a future end date.
- S8-6, already disclosed: a Unit created after the backfill with no Owner has no Mandate until pm first touches it.

None of these moves money in Phase 0 except D1. In the other cases there is no active Ownership, so `postOwnerRentCollection` returns before it reads the fee. They do change the frozen fee-settings responses.

## Q4. Is PRO_RATA safe?

**The refusal is safe.** `unitsHeldOnFirstDay` throws `ProRataNotSupportedError` before any read that bills and before any write. **Nothing sets PRO_RATA:** the only writer in `src`, `scripts` and `prisma` is the mongo test, which sets it by hand. Every Mandate written by the backfill or the scenario is WHOLE_PERIOD.

Two notes:
- A single PRO_RATA Unit refuses the whole Company's draft when no Owner filter is given (line 509), and the refusal reaches the API as a generic 500.
- The guard reads the **open** Mandate, not the Mandate that held the period's first day.

Condition: D5.

## Q5. Golden master

Run once on `f2bc481` (clean tree) with hook `scripts/phase0-through-step8.ts`, on a fresh copy of `three-base\golden-master-out\t2-seed`, compared with `three-base\golden-master-out\base-steps`. It took slot 2 from 19:54:32 to 19:55:54.
- **Run exit 0, compare exit 0, 31/31 files identical.**
- The hook printed "every live Unit has one open Mandate, every fee row hangs under a Mandate, the Unit History is unchanged".

Output: `C:\dev\sukaan-wt\.b11-ledger-scripts\s8\out\gm-f2bc481\`, with `.log` and `.compare.txt` beside it.

## Defects

**D1 (money, high). The change-of-Owner sync is not in a transaction on four routes. If it fails partway, the fee row is stranded for good and the Service Fee silently becomes 0.**
- The report says Mandates close and open "in the same transaction" (§0). That holds only for `openOwnership` via `createOwnershipRecord`. Four routes call `changeOwnership(prisma, …)` with the plain client:
  - `OwnershipController.updateOwnership`
  - `OwnershipController.deleteOwnership`
  - `UnitAssignmentController` clear
  - `UnitAssignmentController` end date
- On those routes, `syncMandatesForUnit` commits its steps one at a time:
  1. close the old Mandate;
  2. create the next one;
  3. move the fee row.
- Step 3 moves a live row only off a Mandate that was open **at the start of the same call** (`closingIds`). If anything fails after step 1, the row is left on a closed Mandate, and no later sync will ever move it.

P4: I injected one failure on the Company-Mandate create during a "clear". The Ownership change committed. I then recorded the next Owner normally. The result:
- `feeSettingsForUnit` returns null, while the pre-step-8 lookup returns the row.
- A 300 rent Payment posts fee **0**; the old code took 30.
- A later PUT of the fee settings would create a second live row.

Fix, either or both:
- (a) In step 3, move every live row that is not on the open Mandate. By design, a live row on a closed Mandate is never valid.
- (b) Wrap the four `changeOwnership` callers in `prisma.$transaction`.

Also make `feeSettingsForUnit` refuse to answer, rather than return null, when a live row exists off the open Mandate. A money path should not post fee 0 on a state it cannot explain.

**D2 (behaviour change, medium). When the Mandate observer refuses, the Ownership write has already committed, and the API returns 500 for it.**
- P5: `PUT /ownerships/:id {isActive:true}` on an old Ownership, while another Ownership is active.
  - Before step 8: 200, with two active Ownerships.
  - Now: the Ownership row and its Unit History commit, then the index refuses the Mandate update, and the endpoint returns 500 "Failed to update ownership" for a change that was saved.
- P6: two concurrent "clear" calls. One of them now gets a 500.

Money did not move in P5: fee 10 on the later Owner, as before. But this is a change to a frozen response (ADR-018) and a partial write. Fixing D1(b) makes the write atomic, so the refusal no longer leaves a saved change behind. Refusing it at all is still a behaviour change, so it needs a decision or a known-bugs pin.

**D3 (history, medium). Entering the first Owner on a Unit with no Lease erases the Company's Mandate.**
- `unitStart` is recomputed on every sync. ADR-023's rule is: earliest Ownership or Lease, else the Unit's creation date.
- Once a first Ownership exists, `unitStart` jumps forward to that Ownership's start. The open Company Mandate (from creation date) is then "withdrawn as covered by an Ownership": it is soft-deleted and its `endDate` is rewritten to its own `startDate`.
- P7b: Unit created 2024-01-01; Owner entered from 2025-06-01. Result: the Company Mandate shows `2024-01-01 → 2024-01-01`, deleted. Nothing records 2024-01-01 to 2025-06-01.

This is the case ADR-023 marks with `BACKFILL_ASSUMED`: "when the real Owner is entered later". It applies to any such Unit without a Lease.

Fix: never let `unitStart` move later than the earliest existing Mandate's start. Withdraw a Company Mandate only when an Ownership actually covers its days.

**D4 (low). A live Unit can be left with no open Mandate: its only Ownership was made inactive with a future end date.**
- P8: `changeOwnership(… {isActive:false, endDate:2027-01-01})`. The Owner's Mandate closes, and no Company tail opens, because the uncovered span "begins after today".
- `GET /units/:id/fee-settings` now returns the default terms instead of the row, which changes a frozen response.
- `PUT` throws "has no open Management Mandate and none could be opened", which surfaces as a 500.
- The backfill's own check would flag such a Unit.
- No money moves, because there is no active Ownership.

Fix: open the Company tail from today when no active Ownership covers today. Or record it beside S8-7 and pin it.

**D5 (latent, low). `periodApportionment` is not carried across a change of Owner.**
- P9: A's Mandate set to PRO_RATA; after the change, B's Mandate is WHOLE_PERIOD, the schema default.
- ADR-025 says the change copies the terms across, and ADR-046 makes the setting a term of the Mandate.
- It is invisible in Phase 0, because nothing sets PRO_RATA. It must be fixed before anything does.
- Related: the Management Charge guard should read the Mandate that held the period's first day, not today's open one.

**D6 (backfill, low). Each Unit's backfill is not atomic. A Unit refused by the index is left half-written, with its fee row unattached.**
- BF.b2 is a legacy Unit with two active Ownerships. D2 shows the API can still create one.
- The backfill writes A's open Mandate, is refused on B's, and never attaches the row.
- `feeSettingsForUnit` then returns null, while the old lookup returns the 10% row.
- This is loud: the problem is reported, and the golden-master hook throws.

Condition: a cutover must not proceed with any step 8 problem. Fix: run each Unit's sync in a transaction, so a refused Unit is left as it was.

## Not defects (checked)

- **Joint ownership:** not reachable. `openOwnership` always writes 10000 and closes the other active Ownerships.
- **The observer is registered** on every path that writes Ownership through the application, including the seed and the scenario: S01 to S03 produced RECORDED Mandates. If a process ever writes Ownership without pm loaded, the old Mandate stays open with the row on it, so the fee is unchanged and the next sync catches up.
- **Frozen fee-settings responses:** `mandateId` is shimmed out, and the list screens take `[0]` of the filtered list. The golden master's screen files are identical.
- **The index is not created** by `db push` or the seed. It exists only through the up script, or through `ensureOneActiveMandateIndex` after a push (ADR-049 D2, documented).

## Addendum (2026-11-10): the fixes on `8cd581e`

**What I did**
- Worktree `C:\dev\sukaan-wt\b11-ledger-s8`, checked out at `8cd581e` (detached), then `npx prisma generate`.
- Read every fix diff, from `aa837b8` to `8cd581e`; D1 line by line.
- Re-ran P4, P5, P7b, P8, P9 and the backfill probe, rewritten for the transactional routes: `C:\dev\sukaan-wt\.b11-ledger-scripts\s8\probe2.ts`, output in `out\probe2.log`.
- Ran on mongod 27190, dbpath `.mongo-b11-ledger-s8`, checked by an exact `--dbpath` match before and after every run, then stopped.
- I first found 27190 held by another reviewer's mongod (dbpath `.mongo-b11-ledger-s6`). I refused it, left it alone, and waited until the port was free.
- Golden master skipped, as asked.
- Pure and static tests: `mandate-rules.test.ts` and `ownership-change-transaction.test.ts` pass, 19/19.

**Results: 6 of 6 confirmed, no new defects.**

| # | Probe | Result on `8cd581e` | Status |
|---|---|---|---|
| D1 | **P4:** failure injected on the Mandate create, inside the route's transaction. | The Ownership change rolls back (still active, not deleted). Mandates unchanged. The fee row is the same one the old lookup returns. A 300 Payment takes fee 30. | Confirmed |
| D1 | **P4b:** stranded state built directly (live row on a closed Mandate). | `FeeTermsStrandedError` from both `feeSettingsForUnit` and the Payment. No Owner Ledger row is written, so it fails loud rather than posting fee 0. The next sync moves the row back; then fee 30. A **soft-deleted** row left on a closed Mandate is not treated as stranded and answers null, as H6 requires. | Confirmed |
| D2 | **P5:** reactivate an old Ownership beside the active one, in a transaction. | `OneActiveMandateError` (409, `ONE_ACTIVE_MANDATE`). Still 1 active Ownership. No Unit Event written. Mandates unchanged. Fee 10 as before. | Confirmed |
| D3 | **P7b:** Unit created 2024-01-01, no Lease; first Owner from 2025-06-01. | The Company Mandate runs 2024-01-01 → 2025-06-01, closed and not deleted. A re-sync leaves it the same. | Confirmed |
| D4 | **P8:** only Ownership made inactive with an end date in 2027. | A Company Mandate opens from today, so the Unit has one open Mandate. The fee row is on it and is the old lookup's row. `ensureOpenMandate` succeeds. A sync dated tomorrow keeps the same Mandate. | Confirmed |
| D5 | **P9:** PRO_RATA on A's Mandate, then a change to B. | B's Mandate inherits PRO_RATA. The guard asks the Mandate that covers the day: January (A's) and March (B's) are both PRO_RATA. | Confirmed |
| D6 | **Backfill** on the same seven shapes as before, plus B7 (the D4 shape). | **B2** (two active Ownerships) is left exactly as it was: no Mandate, fee row unattached, three problems reported, so the hook throws. **B1, B3, B4, B5, B6** match the first review. **B7** gets a closed BACKFILL Mandate (feesAreAssumed true) and an open BACKFILL_ASSUMED Company Mandate from today. A re-run plans 0. | Confirmed |

**D1 code read (money)**
- The four routes now call `prisma.$transaction((tx) => changeOwnership(tx, …))`:
  - `OwnershipController` update and delete;
  - `UnitAssignmentController` clear and end date.
- In sync step 3, every live row with a Mandate that is not the open one now moves.
- `feeSettingsForUnit` reads all live rows and throws when any of them is off the open Mandate, including when there is no open Mandate at all.
- Callers of `postOwnerRentCollection`: `rent-postings` (record payment) and `payment-split`. Neither catches the throw; both run inside the Payment's transaction, so the Payment is refused rather than posted without a fee (S8-14).
- `ensureOpenMandate(prisma)` in the fee-settings PUT still syncs without a transaction. It syncs only when the Unit has no open Mandate. Step 3 now recovers any row an interrupted sync leaves behind, and the throw stops a fee being read in between, so no money is at risk.

**Notes (not defects)**
- The static D1 test matches the literal name `prisma` only, so a plain client passed under another name would get past it. Worth widening when the composition root arrives.
- The new `AppError` catch in the five Ownership routes answers any `AppError` with its own status. Today, only the Mandate service throws one in those paths.
- The D4 "from today" Company Mandate starts at the sync instant, not at UTC midnight. Its day matches; a cosmetic difference only.
- The 409 that replaces the old 200 still needs the orchestrator's decision or a pin (S8-13).
