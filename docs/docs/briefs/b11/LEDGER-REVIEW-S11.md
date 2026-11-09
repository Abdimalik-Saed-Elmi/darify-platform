# Brief 11: ledger review of section 11 (round 7's decided items)

**Date:** 2026-11-08
**Reviewer:** ledger agent (Opus), read-only. I did not produce any of the code reviewed here.
**Reviewed:** sukaan-api `spike/b11-r7`, `2f2c9e9` and `f3a8f73`, from `4c4008d`. Report: `S11-report.md`. Decisions: `PHASE-0-answers-round-7.md`.
**Worktree:** `C:\dev\sukaan-wt\b11-ledger-r7`, detached at `f3a8f73`, built with `npm ci` and `prisma generate`. It is clean: the probe copies were removed after the runs.
**Probes:** `C:\dev\sukaan-wt\.b11-ledger-scripts\zz-ledger-probes-sales.test.ts` and `zz-ledger-probes-assoc.test.ts`. Both use FakePrisma with the schema and run through the real services. Each was copied into the worktree, run and removed again. All 10 probes pass; each one asserts the behaviour reported below.
**Golden master:** mongod 127.0.0.1:27190, dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger`. I checked that the process on the port served this dbpath before using it, and stopped it afterwards. Slot 1 was held from 01:04 to 01:08. Output is in `.b11-ledger-scripts\out\gm-f3a8f73.*`.
**S11's own tests on my tree:** `sales/b11-r7`, `assoc/b11-r7` and `sales/b9-sa-defects`, 61/61 passed.

## Verdicts

| Item | Verdict |
|---|---|
| R7-SA-4: acknowledged downward deposit correction | **ACCEPT WITH CONDITIONS** (D5, D6; conditions C1 to C3) |
| R7-AS-6: budget cancellation | **ACCEPT WITH CONDITIONS** (D2 must be fixed before association data is live; D3) |
| R7-AS-1: association statement | **ACCEPT WITH CONDITIONS** (D4) |
| R7-SA-7: forfeiture gate | **REJECT as built** (D1) |
| Property Management (PM) unchanged | **CONFIRMED**: golden master 31/31 identical on `f3a8f73` |

---

## 1. R7-SA-4: acknowledged downward deposit correction

**Is it correct and balanced? Yes.** The two journal lines are the same as for any correction down (`planDealDepositCorrection`, unchanged): `Dr Buyer Deposits Held 22,500 / Cr Bank 22,500`. The entry balances, there is no REVENUE line, and the deposit stays a liability. The Cash & Bank row and the Journal Entry are written in one transaction. So are the DealEvent and the PostingFailure row, with the compare-and-set on the deal's version. Only one thing differs from the default path: `requireFunds` is lifted, and only when `acknowledge = !up && acknowledgeShortfall === true`.

**Does the default path still refuse? Yes.** Probe P-SA4-2 refuses the correction with `Insufficient balance` and writes nothing: one Journal Entry, no alarm. It does so with the flag absent, `false`, or the string `"true"`. The controller passes only `req.body.acknowledgeShortfall === true`.

**Negative bank or suspense line? Keep the negative bank balance. Do not introduce a suspense line.**
- The cash was never received, so the credit belongs on Bank. That is exactly round 7's reasoning ("the money being removed never existed").
- There are two ways to use suspense, and each one makes the books wrong.
  - (a) `Cr Suspense` instead of `Cr Bank` leaves the imaginary 22,500 on Bank. That re-creates the error the correction exists to remove.
  - (b) A `Dr Suspense / Cr Bank` top-up to hold Bank at zero creates an asset that nobody owes.
- A negative book balance on a cash Account is the honest signal. One of three things is true, and only a reconciliation against the bank statement can say which:
  - an outflow was recorded that never happened;
  - a receipt is missing;
  - the bank account really is overdrawn, which is a liability to the bank.
- The negative balance also locks the Account in a useful way: every later `requireFunds` debit from it is refused until it is reconciled.

**Conditions:**
- **C1. The alarm must be readable before any real sales data exists.** Nothing in `src` reads `PostingFailure` (`grep postingFailure.find|count` finds nothing). The row and the log line are durable, but no screen or query shows them. Round 7 asked for the shortfall to be "visible and chased". This is the existing M4 pattern, built as decided, so I log it as a condition and not a defect.
- **C2. Name the side effect for operators.** While the Account is negative, every other `requireFunds` debit from it is refused. That includes a fall-through refund of the same deal's remaining real deposit: probe P-SA4-3 refused it with `Insufficient balance in Invented Bank`. Staff can refund from another Account (`refundAccountId`), and the runbook or screen should say so.
- **C3. Any user who may correct a deposit may acknowledge a shortfall.** Round 7 did not ask for a separate role, so this is not a defect. Revisit it when the ACL gate lands.

## 2. R7-AS-6: budget cancellation

**Can two live budgets claim one month? Not through the normal paths. One race leaves a cancelled budget levied (D2).**
- `AssocBudgetMonth @@unique([associationId, month])` is untouched. `createAssocBudget` is its only writer, and it writes the claims in the budget's own transaction.
- Sequential attempts: a second March budget and an overlapping quarter are both refused (P-AS6-2).
- Two concurrent creates after a cancellation: one is fulfilled, one is rejected, and one live budget and one claim are left (P-AS6-3).
- Dropping `@@unique(associationId, periodStart)` therefore loses no guarantee, as long as the claims stay the only writer path. The claims are now the only guard, which is why D3 matters.

**Can a cancelled budget's period still be levied?**
- Through a replacement budget, yes. That is the intended outcome.
- Through the cancelled budget, sequentially, no. `liveBudgetFor` refuses it by name, both for the run and for an exclusion.
- **Concurrently, yes (D2).** Probe P-AS6-1 committed a cancellation while a run was planning. The run then created its LevyRun on the cancelled budget and posted two Levies (500.00 + 500.00), and the months were released. A replacement March budget was then accepted. Its run returned `EXISTS` with the old run, on the cancelled budget (`againBudget = id0013`, the live budget is `id0029`). The result is Levies standing on a cancelled budget, while the live budget can never be levied.

**Note (not a defect).** An `AssocLevyExclusion` is keyed by (association, period, unit), not by budget. An exclusion recorded before a cancellation therefore carries over to the replacement budget's run. It still applies only to a Unit that is actually unowned on those days, so the money stays right. The cancellation record could still mention that exclusions remain.

## 3. R7-AS-1: association statement

**Does it tie to the books? Yes, for what it claims to show.**
- Probe P-AS1-1 uses S11's own fixture: a budget of 100,000 and one exclusion of 20,000.
- The ASSOC_LEVY journal holds Dr 80,000 and Cr 80,000 minor units, which equals the statement's `leviedMinor` of 80,000.
- The shortfall of 20,000 equals the sum of the shortfall lines, and it is posted nowhere. That matches R6-B-1 and round 7's option (a): the association bears it.
- The statement reads only LevyRun, Levy, LevyPayment and Unit. It writes nothing.

**Is it right? Not in every state the system produces (D4).** The statement says it asserts budgeted = levied + shortfall. In fact it defines `shortfallMinor = budgeted − levied` and never checks it against the sum of the exclusions. A run left ISSUING (the state `ASSOC_LEVY_RUN_INCOMPLETE` alarms on) shows its unissued Levies as a fund shortfall. In probe P-AS1-2, a run budgeted at 100,000 with one Levy of 50,000 issued gave a 50,000 shortfall, no lines and a `null` note. That puts an unexplained shortfall in front of the committee.

## 4. R7-SA-7: forfeiture gate

**Can a forfeited deposit reach the wrong seller? Yes (D1).**
- `forfeit` now reads only existing holds (`blockingHolds`).
- Holds are raised only by `close`, which needs the deal in CLOSING, or by the manual check endpoint.
- A deal in RESERVATION, which may go straight to FORFEITED, therefore never has a hold, and no check runs at forfeit.

What the probes showed:
- **P-SA7-1.** The Unit's title chain names a different current owner (`SELLER_NOT_TITLE_HOLDER`). The deal was still forfeited, `Owed to Sellers` = 25,000 for a seller who does not hold title, and no hold was raised.
- **P-SA7-2.** The Unit had already been sold to another buyer by a CLOSED deal (`SAME_UNIT`). The deposit was still forfeited to the same seller.
- On the parent, `forfeit` ran `assertNoDoubleSale`, which blocks both of these. A3 H-4 existed precisely so that "a defrauded buyer's deposit would [not] become a payable to the double seller". H-4's test still passes only because its fixture attempts a close first.

Round 7's ruling was that "a missing chain must not [block]" and that "paying a forfeited deposit to the wrong 'seller' is a real loss". The build removes all positive evidence, not just the chain requirement. The UPHELD extension (RUN-DECISIONS 5) is right.

**Fix (small).** Keep running `assertNoDoubleSale` in `forfeit`, but leave `NO_TITLE_CHAIN` matches (both keys, absent and EMPTY) out of the set that is checked. Positive evidence then still raises a hold and blocks, and a missing chain does not. If the owner meant option (b) literally, meaning a double sale that nobody has examined may be forfeited to the seller, that is a different and larger decision. It should go back to the owner as a question and not stand as an implementation detail.

## 5. PM unchanged

Golden master on `f3a8f73`, with the steps hook (`phase0-through-step7.ts`) and a copy of three-base's `t2-seed`, compared to `base-steps`: **31/31 files identical** (`05-alarms/posting-failures.json` included). Run exit 0, compare exit 0.

---

## Defects

1. **D1 (high, R7-SA-7).** `forfeit` no longer detects positive double-sale evidence. A RESERVATION deal never carries a hold, so the deposit is forfeited to a seller who does not hold title (P-SA7-1) or to a seller who has already sold the Unit (P-SA7-2). This reopens A3 H-4. Fix: run `assertNoDoubleSale` and ignore only `NO_TITLE_CHAIN` matches. `src/areas/sales/deal.service.ts` `forfeit`.
2. **D2 (medium, R7-AS-6).** Cancellation races a levy run. `runLevyRun` reads the live budget outside any transaction and creates the LevyRun with a plain `create`, never checking for a cancellation again. The cancellation's in-transaction LevyRun check does not conflict with that insert. Result (P-AS6-1): Levies are posted on a cancelled budget, and the replacement budget's run returns the old run (`EXISTS`), so the live budget can never be levied. Fix: claim the run in a transaction that re-reads the cancellation and writes the budget's `AssocBudgetMonth` rows (assert count = months). The cancellation's `deleteMany` and the run's claim then touch the same documents, and MongoDB aborts one of them. `src/areas/assoc/levy-run.service.ts` `runLevyRun` / `cancelAssocBudget`.
3. **D3 (low, R7-AS-6).** If two live budgets ever exist for one period, `liveBudgetFor` silently returns the newest. With `@@unique` dropped, the month claims are the only guard. It should refuse unless exactly one live budget exists.
4. **D4 (medium, R7-AS-1).** The statement's `shortfallMinor` is `budgeted − levied`, not the sum of the exclusions, and no identity is asserted. An ISSUING run's unissued Levies show as a fund shortfall with no line and a `null` note (P-AS1-2). Fix: shortfall = sum of the exclusion lines. Show `budget − levied − excluded` per run as "not yet issued", and mark the run incomplete. Or refuse to state an ISSUING run. `src/areas/assoc/association-statement.service.ts`.
5. **D5 (low, R7-SA-4).** The DealEvent's `acknowledgeShortfall.shortfallMinor` is the whole Account's negative balance, not this correction's uncovered amount. In P-SA4-1 the Account was already at −5,000 and the correction removed 1,000, yet 6,000 was recorded as "acknowledged" against this deal. Record both `accountShortMinor` and `uncoveredMinor = min(differenceMinor, −balanceAfter)`.
6. **D6 (low, R7-SA-4).** `raisePostingFailure` swallows its own write error ("never throws"). Inside the correction's transaction, "the correction and its alarm exist together or not at all" therefore holds only because MongoDB aborts a transaction on a server-side write error. A client-side failure would commit the correction without its alarm. The tagged log line is also emitted for every attempt, including attempts that roll back. Use a throwing variant when `db` is a transaction.

**Conditions (not defects):** C1, the alarm needs a reader before real data; C2, refunds from a negative Account must use another Account; C3, the acknowledgement is not restricted to a role. All three are in section 1.

---

## Addendum (2026-11-09): confirmation of D1 to D6 on `cc70ca4` (D1 in `61320b7`)

**Incident, reported first.** My port check matched `mongo-b11-ledger` as a substring. The mongod on 27190 belonged to another agent: its dbpath is `C:\dev\sukaan-wt\.mongo-b11-ledger-s8`. My check accepted it. I then did three things against that process:
- ran S11's `levy-run-cancel-race.mongo.test.ts` against it;
- in doing so, wrote the database `ledger_d2_race` into its dbpath;
- **shut it down** with `local-mongo.ts down`.

I have not restarted it and have not touched its data. Its owner should restart it and may drop `ledger_d2_race`. My check now requires an exact dbpath match, and I verified that it refuses `-s8`. Nothing else was run on that port. The two mongo race tests failed in that run. Because the run was against a foreign database, those results say nothing about the code. **I have not confirmed the D2 race on a real mongod.**

**Probes, re-run on `cc70ca4` (FakePrisma).** The probes assert the defective behaviour, so on fixed code each defect probe must now fail, and fail for the right reason:

| Defect | Probe | Result on `cc70ca4` | Verdict |
|---|---|---|---|
| D1 | P-SA7-1, P-SA7-2 | Both forfeits refused with an OPEN hold: SELLER_NOT_TITLE_HOLDER in one, and "already sold, deal … " (SAME_UNIT) in the other. S11's own no-chain forfeit test still passes. | **Confirmed** |
| D2 | P-AS6-1 | A cancellation committed during planning, and the run refused with "its budget was cancelled …, while this run was being planned; nothing was issued". P-AS6-2 and P-AS6-3 still pass. | **Confirmed** (FakePrisma and code reading; not on a real mongod, see the incident above) |
| D3 | (code) | `liveBudgetFor` throws a ConflictError naming every live budget when more than one exists. | **Confirmed** |
| D4 | P-AS1-2 | The ISSUING run gives a shortfall of 0. The 50,000 is now NOT_YET_ISSUED. A run that does not reconcile, or an ISSUED run with a remainder, refuses the statement. P-AS1-1 still ties: 80,000 levied = ASSOC_LEVY journal. | **Confirmed** |
| D5 | P-SA4-1 | `shortfallMinor` 100,000 (this correction's), with `accountShortMinor` recorded separately. The alarm text names the earlier shortfall. | **Confirmed** |
| D6 | (code) | `writePostingFailure(tx, …)` throws inside the transaction. The tagged log line is written only after commit. `raisePostingFailure` is unchanged for its other callers. | **Confirmed** |

P-SA4-2 (default path refuses) and P-SA4-3 (a refund from the negative Account is refused) still pass.

**The D2 fix, from reading the code.** The run's claim is now a single transaction:
1. It re-reads the cancellation.
2. It creates the LevyRun.
3. It runs `updateMany` on the budget's `AssocBudgetMonth` rows, setting `levyRunId`, and asserts count = months.

The cancellation runs `deleteMany` on the same rows in its own transaction. Two cases follow:
- **The transactions overlap.** They write the same documents, so MongoDB aborts one with a write conflict. The re-run then sees the other's record: the run refuses on the cancellation, or the cancellation refuses on the LevyRun.
- **They are sequential.** The re-read covers it, and so does `count !== months`.

This design is correct. The one gap is the real-mongod proof, which is S11's own test. It must be re-run on a mongod that is verified to be the runner's own.

**New:** none in the money logic. A cosmetic point: a refused forfeit returns the hold's text, which ends "Resolve the hold … before closing".

**D2 on a real mongod (2026-11-09, port 27194).** **PASS, 2/2.**
- **Setup.** mongod on 127.0.0.1:27194, dbpath `C:\dev\sukaan-wt\.mongo-b11-ledger-r7b`. Before the run I checked that the process on the port served exactly this dbpath. The mongod is stopped and the port is free.
- **Run.** `src/areas/assoc/levy-run-cancel-race.mongo.test.ts` on `cc70ca4`. Output: `.b11-ledger-scripts\out\d2-race-27194.txt`.
- **Case 1: the cancellation holds its transaction open while the run claims.** The cancellation commits, and the run refuses and posts nothing.
- **Case 2: the run holds its claim open while the budget is cancelled.** The run commits, and the cancellation is refused.
- **D2 is now confirmed on MongoDB itself.**

**The first two failures were my URL, not the code.** Both earlier failed runs (the 27194 first attempt and the one on `-s8`) failed with "Association not found". The cause was the URL I passed: it named a database (`/ledger_d2_race?`). The test then seeded its own database, `b11_s11_cancel_race_test`, while the app's Prisma client queried `ledger_d2_race`.

**Correction to the incident above.** The `-s8` dbpath may hold two databases from my run:
- `b11_s11_cancel_race_test`, which the test drops when it finishes;
- possibly a near-empty `ledger_d2_race`.

Its owner may drop both.
