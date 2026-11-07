# Ledger review: Brief 9 SA, the deposit correction (closes LEDGER-REVIEW-G condition G-1)

**Reviewed:** `sukaan-api` `spike/b9-sa-sales` @ `d6ddbfb`, from `9fad621`. I reviewed only the money paths: `correctDeposit`, `src/services/books/deposit-correction-posting-plans.ts`, `planDealDepositCorrection`, the `DEPOSIT_CORRECTED` DealEvent, and H-4 (forfeiture runs the double-sale check first). SA's double-sale and title work is outside this review.
**Worktree:** `C:\dev\sukaan-wt\b9-ledger-sa` (detached at `d6ddbfb`, with `npm ci` and `npx prisma generate`). It is clean, and every probe file was removed after its run.
**Mongod:** 127.0.0.1:27164, dbpath `C:\dev\sukaan-wt\.mongo-b9-ledger-sa`. The GM used db `gm_ledger_sa` and the race probe used `ledger_sa_probe` (dropped by the fixture). The mongod was stopped at the end.
**Scripts and raw outputs:** `C:\dev\sukaan-wt\.ledger-sa-scripts\`:
- `gm.sh` (refuses any port but 27164; proved with `GM_MONGO_PORT=27155`, which gave "REFUSED … exit 2");
- the probes `probe-head.ts` + `probe-body.ts` (FakePrisma) and `mongo-head.ts` + `mongo-body.ts` (real mongod);
- their outputs `probe-out.txt`, `probe-out2.txt` and `mongo-probe-out.txt`, and the GM output in `out\`.

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | Each correction balances, the deposit stays a liability, and nothing goes to income | **ACCEPT WITH CONDITIONS**: every entry balances and the end state is right, but defect **SA-1** lets the dated books show a negative held deposit in between |
| 2 | Refusals | **ACCEPT** |
| 3 | `deposit-posting-plans.ts` untouched, PM unchanged, golden master 31/31 | **ACCEPT** |
| 4 | A correction racing an exit cannot move the deposit twice | **ACCEPT** |
| 5 | R7-SA-4: should the correction move the bank record too? | **My view: yes, both, as built.** The downward refusal is the right default; the real question is the remedy behind it (see §5) |

**G-1 is closed**, subject to SA-1.

---

## 1. Postings: ACCEPT WITH CONDITIONS

**By construction:**
- `planHeldDepositCorrectionJournal` is only G's accepted receipt plan (up) or refund plan (down), applied to the difference.
  - Up: Dr Cash & Bank Δ / Cr Buyer Deposits Held Δ.
  - Down: Dr Held Δ / Cr Cash & Bank Δ.
- The held side goes through `heldRef`, which refuses a built-in that is not a LIABILITY. The sales held account is 2050 (LIABILITY, checked by `ensureLiability`).
- No line can reach income. The original receipt entry is left alone, and the correction is its own dated, attributed entry, so nothing is edited.
- It is one transaction holding:
  - a compare-and-set on `state`, `version` and the old `depositMinor`;
  - `assertBooksOpenFor`;
  - the cash row (`SALES_DEPOSIT_CORRECTION`, CREDIT up with `requireActive`, DEBIT down with `requireFunds`);
  - a strict `postJournalEntry`;
  - the `DEPOSIT_CORRECTED` event, carrying `fromMinor`, `toMinor`, `differenceMinor`, `accountId`, `accountTransactionId`, `journalEntryId`, `byUserId`, `occurredAt` and the reason.

  So a correction never moves cash without its entry, or the reverse.

**Probes (FakePrisma, through the real services; `probe-out.txt`):**

| Case | Result |
|---|---|
| **Down, then up** (SA's own test, re-run) | 25000 → 2500 → 3000: Held 3000 = bank ledger 3000; account 1000 + 3000. Every entry balances. No REVENUE line. |
| **Repeated, with cents:** 10000.00 → 12345.67 → 1000.01 → 5000.50, then close | Before closing: Held 5000.50 = bank ledger 5000.50, account 6000.50, TB balanced, 0 income lines. After closing: Held 0, **Owed to Sellers 5000.50** (the corrected amount is what is applied), bank ledger 5000.50, TB balanced. Three distinct `sourceId`s: `<deal>:correction:2`, `:3`, `:4`. |
| **Down by more than the account can cover** (SA's test, re-run) | Refused ("Insufficient"). `depositMinor` is unchanged, and only the original entry exists. Nothing moved. |
| **A refund after a correction** | It refunds the corrected amount. The end state is Held 0, bank ledger 0, account back to its opening 1000. |

**The per-version `sourceId`** (SA question 3) **is acceptable.**
- `postingKey` is `<companyId>:SALES_DEPOSIT_CORRECTION:<dealId>:correction:<version>`.
- The version only rises, under the compare-and-set, so the key is unique, and the original receipt's key is untouched.
- `JournalEntry.sourceId` is a plain `String` in the schema, so the non-ObjectId value is legal.
- **Consequence:** a per-Deal report that selects journal lines by `sourceId = dealId` will miss the corrections, and so misstate 2050 per Deal (relevant to G's R6-G-4 "reported by Deal"). Any such report must also match the `<dealId>:correction:` prefix, or read the DealEvents.

### Defect SA-1 (money reporting; fix before release): a correction does not advance the deal's "last change" date, so later moves can be dated before it

`transitionDate` guards against back-dating with `lastChangedAt: deal.stateChangedAt` (`deal.service.ts:227` and `:530`). `correctDeposit` updates only `depositMinor` and `version` (`:539-541`), never `stateChangedAt`. So a second correction, or an exit, may be dated **before** a correction already posted, and the dated books are then wrong between the two dates.

**Probe 1** (`probe-out.txt`, "DATING"):
- Reservation of 1000.00 on 11-02.
- A correction up to 30000.00, dated 11-05.
- A second correction down to 2000.00, **dated 11-03**. It was ACCEPTED.
- As of 11-03: **Buyer Deposits Held = −27,000.00** (a debit balance on the liability) and Cash & Bank ledger −27,000.00.
- As of 11-05: Held 2000.00, which is right.

The trial balance balances, but a dated balance sheet shows a negative deposit liability. That contradicts "the deposit is a liability throughout".

**Probe 2:**
- Reservation of 25000.00 on 11-02.
- A correction to 3000.00, dated 11-05.
- A **withdraw dated 11-03**. It was ACCEPTED.
- As of 11-04: Held 22,000.00 and bank 22,000.00, on a deal already withdrawn.
- The end state is right (0 / 0 / 1000).

The DealEvent history also reads out of order.

**Minimal fix, with no schema change:**
- Compute the guard's `lastChangedAt` as the later of `deal.stateChangedAt` and the latest DealEvent `occurredAt` for the deal. Do it in one helper used by both `transition` and `correctDeposit`.
- Alternatively, have `correctDeposit` record its `at` in a field the guard reads.
- Add both probes as tests: each must be refused with "cannot be dated before the deal's previous change".

---

## 2. Refusals: ACCEPT

`probe-out.txt`, "refusals". Each attempt was made on a live RESERVATION, and nothing moved (Held 10000 = bank ledger 10000 after all of them).

| Attempt | Result |
|---|---|
| no user (`null`), empty user (`""`) | REFUSED "A deposit correction must be made by a signed-in user" |
| no reason, 9 characters, ten spaces plus one character | REFUSED "Say why … (at least 10 characters)". The reason is trimmed before it is counted. |
| unchanged amount | REFUSED "the amount already recorded" |
| above the agreed price | REFUSED "cannot be more than the agreed price" |
| a fraction of a cent (`1000.5`) | REFUSED "whole, positive amount in minor units" |
| dated in the future, or before the last state change | REFUSED (but see SA-1: the guard does not see corrections) |
| after WITHDRAWN | REFUSED "withdrawn and holds no deposit to correct" |
| once CLOSED (SA's test, re-run) | REFUSED "closed" |
| while a hold blocks (SA's test, re-run) | REFUSED "double sale". `blockingHolds` is checked before the transaction. A hold raised between that check and the commit is not seen, but a correction moves nothing to the seller, so that is harmless. |

Two notes:
- "Signed-in" is checked as a truthy `byUserId`. The controller takes it from `req.user`. The service does not verify that it is a real User of the Company; the route's authentication does.
- **H-4, forfeiture runs the double-sale check first.** That is right for the ledger: a deposit cannot become a payable to a possible double seller. SA's test passes (re-run in the suite below). The consequence SA records (SA-RD-4, R7-SA-7) is that a deal with no title chain cannot be forfeited. That is a policy question for round 7; it fails safe, because the deposit stays held as a liability.

---

## 3. `deposit-posting-plans.ts` untouched, PM unchanged: ACCEPT

- `git diff --stat 9fad621 d6ddbfb -- src/services/books/deposit-posting-plans.ts src/services/books/rent-posting-plans.ts`: **empty**.
- `git diff --stat 25f682d d6ddbfb` on the same two files is also **empty**, so both are exactly the version accepted in LEDGER-REVIEW-G.
- SA's only changes in `src/services/books` and `src/services/financial` are:
  - the new `deposit-correction-posting-plans.ts`;
  - one additive `JOURNAL_SOURCE.SALES_DEPOSIT_CORRECTION`;
  - one additive `CASH_AND_BANK_REFERENCE.SALES_DEPOSIT_CORRECTION`.

  Each is in a marked block. No PM file is in the diff.
- **The golden master (my run, `gm.sh`, holding GM slot 1, released by its trap):**
  - Set-up: hook `scripts/phase0-through-step7.ts`, `--from-seed` copied from `three-base\golden-master-out\t2-seed`, on mongod 27164, db `gm_ledger_sa`, at code `d6ddbfb`.
  - Compared with `three-base\golden-master-out\base-steps`: **31/31 files identical**, run exit 0, compare exit 0.
  - Simulated provider calls: 6; refused: 0. The leak check is clean.
  - Evidence: `.ledger-sa-scripts\out\lr-sa.log` and `lr-sa.compare.txt`.

---

## 4. A correction racing an exit: ACCEPT. The deposit cannot move twice.

**The mechanism.** `transition` compare-and-sets on `{state, version}`, and `correctDeposit` compare-and-sets on `{state, version, depositMinor}`. Both increment `version` in their own transaction, so:
- whichever commits first makes the other's compare-and-set match 0 rows (`DealStateChanged`);
- or MongoDB aborts the other with a write conflict on the same Deal document, and its retry then matches 0 rows.

The exit's `settleDeposit` uses the `depositMinor` it read before its transaction. It can only commit if the version is unchanged, so it can never refund or forfeit a stale amount. `forfeit`'s double-sale check runs outside the transaction, but the compare-and-set still guards the move.

**Probe on a real mongod (27164, `mongo-probe-out.txt`).** A correction (25000 → 3000) raced concurrently against each exit, in both start orders:

| Race | Winner | End state | Ledger |
|---|---|---|---|
| withdraw, correction first | correction | RESERVATION, 3000 | Held 3000, Cash & Bank 3000, account 4000; entries RECEIVED + CORRECTION |
| withdraw, exit first | correction | RESERVATION, 3000 | the same |
| fall-through, correction first | correction | RESERVATION, 3000 | the same |
| **fall-through, exit first** | **the exit** | FALLEN_THROUGH, 25000, REFUNDED | Held 0, Cash & Bank 0, account 1000; entries RECEIVED + REFUND |
| forfeit, correction first | correction | RESERVATION, 3000 | Held 3000, Cash & Bank 3000 |
| forfeit, exit first | correction | RESERVATION, 3000 | the same |

- **In all 6, exactly one call succeeded**, both outcomes were seen, every entry balanced, there was no REVENUE line, and the ledger matched the Deal and `Account.balance`.
- FakePrisma gave the same result in all 6 (`probe-out2.txt`).

**Note (low; NOT VERIFIED over HTTP):** on the real mongod the loser was sometimes a raw `PrismaClientKnownRequestError` (a write conflict that surfaced) rather than `DealStateChanged`. The money is safe either way. The controller's `fail` path may answer 500 rather than 409 for it. A small hardening: map a write-conflict error from these two calls to `DealStateChanged`.

---

## 5. R7-SA-4: move the bank record as well as the liability?

**My view: move both, as SA built it.**
- **Why.** At reservation, one input (`depositMinor`) wrote both records in one transaction: the Cash & Bank `AccountTransaction` and the journal's Dr Cash & Bank / Cr Held (`reserve`). A typo in that one number is therefore wrong on both records. "The cash was right and only the liability was mistyped" cannot arise from this screen.
- **Liability-only would be wrong.** It would leave the Cash & Bank account's book balance, and its Ledger Account, holding money that was never received, while Held says otherwise. Every bank reconciliation would then carry an unexplained difference equal to the typo. Moving both keeps Cash & Bank = Held per deal, and keeps the bank record equal to the bank statement.
- **If the bank record really was right and only the liability was wrong, that is not a "deposit correction".** It would be a misposting between the liability and something else, which is a Manual Journal with its own reason. This screen should not offer it.

**The downward refusal (`requireFunds`, SA question 2).** It is the right default for tonight: nothing moves, and the error says why. But be clear what it protects.
- The money being removed **never existed**. A refusal means the account's book balance has already been spent below what was really received, so the books are already wrong, and refusing keeps them wrong.
- Before release, it needs a remedy rather than a dead end. **My recommendation for round 7:** allow the downward correction with an explicit acknowledgement (for example `acknowledgeShortfall: true`, recorded on the DealEvent), and raise a durable alarm row (the `PostingFailure` pattern) saying the account is short and must be reconciled.
- Do **not** silently allow an overdraw.

---

## Defects and conditions

| Id | Severity | Where | Fix |
|---|---|---|---|
| **SA-1** | **Money reporting: fix before release** | `deal.service.ts:227` and `:530` (`lastChangedAt: deal.stateChangedAt`); `correctDeposit` does not advance it | Use the later of `stateChangedAt` and the latest DealEvent `occurredAt` as the guard, in one helper for both `transition` and `correctDeposit`. Add the two probes as tests. |
| note | low | `correctDeposit` and `transition` under a write conflict | Map a surfaced write conflict to `DealStateChanged` (409). |
| note | low | the plan recomputes Δ from major-unit floats; the cash uses `minorToMajor(differenceMinor)` | They are equal for every whole-cent input (`roundMoney`). Passing `differenceMinor` into the plan would make it one number. |
| note | inherited | the cash row carries no business date (it is stamped `createdAt` = now, while the journal is dated `at`) | The same as G's `reserve` and PM. Not SA's. |
| condition | round 7 | R7-SA-4: the downward correction when the account is short | See §5. |

**Tests re-run on this tree:** SA's `b9-sa-defects.test.ts`, `deal.service.test.ts` and `deposit-posting-plans.test.ts` are in the list below. Together with `deal-rules.test.ts`, `rent-posting-plans.test.ts`, `rent-postings.service.test.ts` and `deposit-settlement.test.ts`, that is **7 files, 113 tests, all passed** (FakePrisma). The output is in `.ledger-sa-scripts\suite-out.txt`. SA's mongod suites were not re-run as such; my real-mongod race probe above used SA's own fixture.
