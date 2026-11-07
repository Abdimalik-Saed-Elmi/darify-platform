# Ledger review: Brief 8 section G (sales deposit postings)

**Reviewed:** `sukaan-api` `spike/b8-g-sales-deal` @ `25f682d`, against the base `9043585`. I took this on after LEDGER-REVIEW-D, at the orchestrator's request (09:11), so it is time-boxed. Anything I did not check myself is marked **NOT VERIFIED**.
**Reviewer worktree:** `C:\dev\sukaan-wt\ledger-g` (detached at `25f682d`, own `npm ci` plus `prisma generate`). **Mongod:** the same reviewer mongod as for D (27155), with its own database names. It was stopped at the end.
**Report:** `docs/briefs/b8/G-report.md` §3 (postings P1–P4) and §4 (the lift).

## Verdicts

| Item | Verdict |
|---|---|
| The lift: `rent-posting-plans.ts` → `src/services/books/deposit-posting-plans.ts`. Is PM unchanged? | **ACCEPT** (by reading, the oracle test and the golden master; see the evidence) |
| P1 deposit received: Dr Cash & Bank / Cr 2050 Buyer Deposits Held (LIABILITY) | **ACCEPT** |
| P2 refund: Dr 2050 / Cr Cash & Bank, `requireFunds` | **ACCEPT** |
| P3 forfeit: Dr 2050 / Cr 2060 Owed to Sellers (LIABILITY) | **ACCEPT**. The beneficiary is round 6's (R6-G-1). |
| P4 applied at closing: Dr 2050 / Cr 2060 | **ACCEPT**. 2060 has no way out yet (R6-G-2). |
| Corrections | **ACCEPT WITH CONDITIONS** (G-1) |

No non-negotiable is broken. A deposit is a liability while it is held, and no sales plan can credit income: `heldRef` refuses a built-in held account that is not a LIABILITY, and `ensureLiability` refuses either sales account if it is not one.

## The lift, line by line

`git diff 9043585 25f682d -- src/services/books/rent-posting-plans.ts`, read against `deposit-posting-plans.ts`:

- **`planSecurityDepositRefundJournal`.**
  - Before: `amount = amt(r.amount)`; `≤ 0` → null; `[{accountKey: SECURITY_DEPOSITS_HELD, debit, ...dims}, {cashAndBankAccountId, credit, ...dims}]`.
  - After: `planHeldDepositRefundJournal`. `heldRef` returns `{accountKey}`, and `SECURITY_DEPOSITS_HELD` is a built-in LIABILITY, so it does not throw. The amount, the null rule and the two lines are the same.
  - Keys and their order are the same. `dimsOf(dims(r))` re-applies the same truthy-only spread that `dims` already applied, and `ownerId` is never present on this path.
  - NaN behaves the same: `NaN ≤ 0` is false on both sides, so both return NaN lines.
- **`planDepositSettlementJournal`.**
  - Before: `total = roundMoney(amt(damages) + amt(retained))`; `≤ 0` → null; then `nonEmpty([held Dr total, damages Cr (Owner Funds Payable or Other Income), retained Cr Other Income])`.
  - After: `planHeldDepositReleaseJournal`. It gives `total = roundMoney(Σ amt(credit))`. The credits are already `amt`'d, and `amt` is idempotent, so the total is the same value. Then the same `≤ 0` rule, and then the same filter and two-sided predicate as `nonEmpty`, in the same line order and key order.
  - The added guard (no credit may carry a debit) cannot fire on PM's path.
  - **PM's misposting is unchanged:** the kept part still goes to OTHER_INCOME (ADR-040 H7, known-bugs row 11). That is correct for a Phase 0 lift. It is not fixed, and must not be fixed silently.
- PM's other deposit lines (the Invoice's Cr Security Deposits Held, and `fromSecurityDeposit` on a payment) are not touched.

**Evidence, from my run in `ledger-g` with `TIER2_INDEX_TEST_URL` on 27155 and `--testTimeout=120000`: 10 files, 137 tests, all passed.**
- **The oracle test** (`deposit-posting-plans.test.ts` 8/8). I checked that its `legacy` block (`:18-50`) is **verbatim** the base's `amt`, `dims`, `nonEmpty`, `planDepositSettlementJournal` and `planSecurityDepositRefundJournal` (`git show 9043585:src/services/books/rent-posting-plans.ts:205-240`). It compares `JSON.stringify` output over a 10×10×2×dims grid (NaN, negatives and half-cents included) and over the refund amounts.
- **PM's own tests**, unchanged: `rent-posting-plans.test.ts` 15/15, `rent-postings.service.test.ts` 16/16, `deposit-settlement.test.ts` 7/7 and `deposit-settlement.service.known-bugs.test.ts` 1/1 (the H7 pin still holds).
- **Sales:** `deal.service.test.ts` 21/21 and `deal-rules.test.ts` 10/10.
- **Sales on mongod:** `deal.service.mongo.test.ts` **4/4 on my mongod**. This covers a sale end to end, a withdrawn refund, a forfeit, and **two concurrent exits, where one wins and the deposit moves once**.
- **Architecture:** 55/55.
- **Set-up caution:** a fresh worktree needs `npx prisma generate` after `npm ci` (see LEDGER-REVIEW-D §1).

**The golden master (my run, in GM slot 1, released afterwards):**
- Set-up: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed t2-seed` (copied from three-base), on mongod 27155, db `gm_ledger_g`, at code `25f682d`.
- Compared with `three-base\golden-master-out\base-steps`: **31/31 files identical**, run exit 0, compare exit 0.
- Simulated provider calls: 6; refused: 0. The leak check is clean.
- Evidence: `C:\dev\sukaan-wt\ledger-g\golden-master-out\lr-g.compare.txt`.

The demo seed includes Security Deposit refunds and settlements, so the lifted PM path is exercised.

## Postings P1 to P4 (`src/areas/sales/deal.service.ts`, `deal-posting-plans.ts`)

- **Each balances by construction.** These are two-line plans with the same amount (P1, P2), or a release whose debit is the sum of its one credit (P3, P4). `postJournalEntry` validates in cents.
- **Amounts** are integer minor units on the Deal, converted once with `minorToMajor` (`Math.round(minor)/100`). `positiveMinor` requires a safe integer greater than 0.
- **Cash and journal in one transaction.** The state compare-and-set (`updateMany` on `state` + `version`), the cash (`postCashAndBank`), the journal (`postJournalEntry` with `strict: true`) and the DealEvent all happen in one `withCashAndBankTransaction` (`deal.service.ts:176-217`).
  - With `strict`, a deposit dated before the Books Start Date, or with the books off, is **refused whole**. It is never cash without its liability entry. That is stricter than PM's skip rule, and right for client money. It is G's RUN-DECISION, and it is user-visible: a Company must start its books before it takes a deposit.
- **Each posting at most once per Deal.**
  - The state machine (`deal-rules.ts` `DEAL_TRANSITIONS`) enters RESERVATION only from OFFER, and every exit is terminal. So RECEIVE happens at most once, and exactly one of REFUND, FORFEIT or APPLY happens after it.
  - Each posting has its own `sourceType` with `sourceId` = Deal id, so `postingKey` is unique per posting.
  - `settleDeposit` posts nothing when `depositOutcome` is already set.
  - G's mongod test of two concurrent exits (one wins, and the deposit moves once) passed on my mongod.
- **Accounts.** 2050 and 2060 are created per Company on first use, `isBuiltIn`, LIABILITY, and are not in `DEFAULT_CHART` (`sales-deposit-accounts.ts`), so PM's chart is unchanged. The deposit sits in the Company's own Book. That is correct: unlike association money, a buyer's deposit is client money the Company holds, booked as an asset matched by a liability, like PM's Security Deposit.
- **P2 refunds from any Company account**, the receiving one by default, with `requireFunds`. That is acceptable. The account and its AccountTransaction are recorded on the Deal and its event.

### G-1 (condition before release): there is no correction path for a mis-keyed deposit

`deal.service.ts` imports no `reverseJournalEntry`, and no transition corrects the deposit's amount, date or account. A typo in `depositMinor` can only be undone by **WITHDRAWN**, which:
- posts a real refund (cash out with `requireFunds`);
- ends the Deal, and with it the reservation.

Nothing is edited, so the rule "corrections are reversals" is not broken, but no correction can be made.

**Minimal fix:** a `correctDeposit` on RESERVATION and CLOSING that, in one transaction:
- reverses the `SALES_DEPOSIT_RECEIVED` entry (`reverseJournalEntry`) and its cash (`planPaymentReversalEntries`);
- re-posts the right one with a new source id (for example `sourceId = "<dealId>:<n>"`), because the active `postingKey` is taken;
- appends a DealEvent.

This is also round 6 material, since it changes what staff see.

### Notes
- 2060 accumulates with no payout (R6-G-2), and it carries no seller dimension (R6-G-4). The balance is right, but it cannot be broken down by seller except through each Deal. That is acceptable for a spike.
- The forfeiture beneficiary (R6-G-1) and the deposit at closing (R6-G-3) are policy questions. G's defaults put nothing into income, which is the safe default.
- There is no receipt number on a deposit yet (G's RUN-DECISION). When there is one, it uses kind `SALES_DEPOSIT_RECEIPT` (A6), and it does not collide with PM's `RECEIPT`, for the same reasons given in LEDGER-REVIEW-D §5.
- `createLedgerAccount` handles a P2002 by re-reading inside the caller's transaction. That is the same pattern E uses, and the first-use race on 2050 and 2060 is not separately tested: **NOT VERIFIED**. Codes 2050 and 2060 are not unique (no index on `code`), so a Company's own custom account could already carry either code. That is presentation only.
- **NOT VERIFIED:** the HTTP controller, document upload, the H double-sale stub's real behaviour, and the listing-transition stub.
