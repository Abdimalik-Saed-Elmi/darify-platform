# Ledger review: Brief 8 section D (levy payments and arrears)

**Reviewed:** `sukaan-api` `spike/b8-d-levy-collections` @ `bffeb52`, against the base `spike/three-lines-base` @ `9043585`.
**Reviewer worktree:** `C:\dev\sukaan-wt\ledger-d` (detached at `bffeb52`, own `npm ci`). **Mongod:** 127.0.0.1:27155, dbpath `C:\dev\sukaan-wt\.mongo-b8-ledger-d`. It was stopped at the end.
**Read first:** CONTEXT.md, ADR-001 to ADR-048, RUN-DECISIONS, BRIEF-8 §D, BRIEF-8-contracts §2, §3 and §5 (A5, A6, A7), and TIER-2-deltas (M1, Q4-5, C5, and the C5 / M1 ledger reviews). I also read E's branch (`spike/b8-e-assoc-statements-fund` @ `4e180c5`) for question 4.
**Probes:** one untracked test file, `src/areas/assoc/zz-ledger-probe.test.ts`. It reuses D's FakePrisma fixture and was deleted afterwards (`git status` is clean). Nothing was committed, and no tracked file was edited.

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | The lift: is PM's behaviour exactly unchanged? | **ACCEPT** |
| 2 | Every levy posting: balanced, and the right accounts | **ACCEPT WITH CONDITIONS** (defect D-1) |
| 3 | Order of application, ties, named levies, cancellation | **ACCEPT** |
| 4 | A7: levy entries in the Company's Book on this branch | **ACCEPT WITH CONDITIONS** (this branch must not ship alone; integration checks I-1 to I-6; defect D-2) |
| 5 | Receipts and alarms | **ACCEPT WITH CONDITIONS** (defect D-3 must be fixed before the gateway interface is wired) |

None of the non-negotiables is broken on this branch, with one exception, defect **D-1**: a levy can land in the Company's own bank. It is a two-line fix, and D's branch should not be integrated until it is made.

---

## 1. The lift: ACCEPT

**The diff** (`git diff 9043585 bffeb52 -- src/services/financial/charges.ts src/services/financial/payment-split.service.ts`), line by line:

| PM site | Before | After (through `src/utils/payment-application.ts`) | Same? |
|---|---|---|---|
| `fillInOrder` (`charges.ts:160-175`) | `left = round2(max(0,num(amount)))`; for each `t` in `order`: `take = round2(min(left, remaining[t]))`, `out[t] = take`, `left = round2(left - take)` | `applyInOrder(round2(max(0,num(amount))), order.map(t => {key:t, owed: remaining[t]}), round2)`: `take = round(min(left, owed))`, `left = round(left - take)`, and every take, zero included, is written back with `out[p.key] = p.amount` | **Yes.** The expressions are the same, in the same order, with the same rounding function. A zero take writes 0 over 0, as before. The `if (left > 0) out.RENT += left` tail is unchanged. |
| `resolveAllocation` M1 (`charges.ts:202`) | `!input.allowOverpayment && amount > owed + TOLERANCE` | `isOverpaymentRefused({amount, owed, tolerance: TOLERANCE, moneyAlreadyTaken: !!input.allowOverpayment})` = `!moneyAlreadyTaken && amount > owed + tolerance` | **Yes.** The truthiness is the same, and the strict `>` is the same. |
| `overpaidCharges` (`charges.ts:238-251`) | `CHARGE_TYPES.filter(t => !(t==="RENT" && allowRentOver)).filter(t => paid[t] > charges[t] + TOLERANCE).map(round2…)` | `overApplied(CHARGE_TYPES.map(...), {tolerance: TOLERANCE, exemptKey: allowRentOver ? "RENT" : undefined})`, then the same `round2` map | **Yes.** With `allowRentOver` falsy, `exemptKey` is `undefined` and no key is filtered. The filter order and the output shape are the same. |
| `listSplitProblems` suggestion loop (`payment-split.service.ts:61-72`) | reads `left[t]` live inside the loop | reads a snapshot `left[t]` when the items are built, then does `left[key] = round2(left[key] - amount)` | **Yes**, because `CHARGE_TYPES` has no duplicate (`charges.ts:16-22`). Each `left[t]` is read once, before its own update, so the snapshot equals the live read. |

- **Tolerance.** PM still passes its own `TOLERANCE = 0.02` (`charges.ts:43`, untouched) and its own `round2`. Levies pass `LEVY_TOLERANCE_MINOR = 0` and `exactMinor` (`levy-payments.service.ts:47`). The lifted module holds no tolerance of its own, so PM's 0.02 cannot leak into levies, and levies' 0 cannot leak into PM.
- **C5 preserved.** `allowRentOver` is still passed in one place only, `rent-postings.service.ts:198`, for the gateway payment being recorded. `payment-split.service.ts:57` and `:145`, and the survey at `gateway-overpayment-survey.ts:133`, pass none. This matches the C5 ledger review.
- **Q4-5 / M1** files (`waafi-*.ts`, `rent-postings.service.ts`, `posting-failure.service.ts`) are not in the diff.
- **The import hazard D found** (the `@/` alias under plain ts-node) is handled with a relative import (`charges.ts:13`). I confirmed that the survey's mongod test passes (below).

**Tests (my run, `TIER2_INDEX_TEST_URL` on 27155):** `src/services/financial`, `src/services/books`, `src/utils/payment-application.test.ts`, `src/areas/assoc`, `src/lib/counter-floor-survey.mongo.test.ts`, `src/lib/partial-unique-indexes.mongo.test.ts` and `src/architecture` gave **48 files, 532 tests, all passed**. These include:
- `payment-split.service.test.ts` 2/2, `payment-split.c5.test.ts` 7/7 and `charges.test.ts` 16/16;
- every `waafi-*` test (m1, m1r2, q45, rc2, rc4 ×2, rc5, rc6, m4);
- `gateway-overpayment-survey.mongo.test.ts` 3/3 and `counter-floor-survey.mongo.test.ts` 4/4;
- `levy-payments.mongo.test.ts` 2/2 and the architecture tests.

**A caution for every reviewer and builder:** the first run failed 34 tests, all with `Cannot read properties of undefined (reading 'RENT_INCOME')`. The cause is that `npm ci` in a fresh worktree does not run `prisma generate` (`postinstall` is `patch-package` only), so the Prisma enums are undefined. After `npx prisma generate`, everything passed. This is a set-up fault, not a defect of D's.

**The golden master (my run, in GM slot 2, released afterwards):**
- Set-up: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts npm run golden-master:run -- --from-seed golden-master-out/t2-seed --out golden-master-out/lr-d`. The seed was copied from `three-base\golden-master-out\t2-seed`. My mongod was on 27155, db `gm_ledger_d`, and the code was `bffeb52`.
- Compared with `three-base\golden-master-out\base-steps`: **31/31 files identical**, run exit 0, compare exit 0.
- Simulated provider calls: 6; refused outbound calls: 0. The leak check is clean.
- Evidence: `C:\dev\sukaan-wt\ledger-d\golden-master-out\lr-d.compare.txt` and `lr-d.log`.

This matches D's `d-cand4`. **The lift moved nothing in PM's outputs.**

---

## 2. Every levy posting: ACCEPT WITH CONDITIONS

**Each posting balances, by construction and by probe.**
- `planLevyPaymentJournal` (`levy-posting-plans.ts:30-49`) refuses `applied + excess ≠ amount` in integer minor units before it converts anything. Dr Cash & Bank `amount` = Cr Levies Receivable `applied` + Cr Owner Credit `excess`.
- `postJournalEntry` then validates the balance in cents (`normalizeJournalLines`).
- A cancellation is `reverseJournalEntry` (`books.service.ts:534`). It writes the mirror lines, dated now and never before the original, and keeps the original marked reversed. The Cash & Bank reversal is `planPaymentReversalEntries`, in the same transaction (`levy-payments.service.ts:311-330`).

**Account choices:**
- **A levy is never Company income.** The probe lists every Ledger Account touched by every `LEVY_PAYMENT` entry, originals and reversals, over three part payments, a cancel and a correction: `["ASSET:Cash & Bank","ASSET:Levies Receivable"]`. No INCOME account appears.
- **Excess goes to Owner Credit, a LIABILITY.** In the probe, a gateway payment of 350.01 against 300.00 owed gives Owner Credit 50.01 as a credit balance, the bank at 350.01 and the TB balanced. D's test 5 asserts `kind === "LIABILITY"`.
- **A manual overpayment is refused before any write** (M1 unchanged, test 4).
- **A cancellation reverses.** After the probe, 5 `LEVY_PAYMENT` entries exist: 3 originals and 2 reversals. All 3 payments and all 7 allocations are kept, and nothing is deleted.

**Probe: part payments across three levies, a cancel and a correction.** The fixture is D's: Jan, Feb and Mar levies of 100.00 for the owner, plus 50.00 for a second owner, each posted Dr LR / Cr Fund. The invariants checked after every step are:
- every entry balances, and so does the whole ledger;
- no levy is paid below 0 or above its amount;
- the LR balance equals the sum of what is owed;
- the bank's ledger balance equals `Account.balance`.

| Step | Allocations (levy, minor, seq) | LR = owed | Bank ledger = Account | Fund |
|---|---|---|---|---|
| A: pay 150.00 | Jan 10000 #1, Feb 5000 #2 | | | |
| B: pay 120.00 | Feb 5000 #1, Mar 7000 #2 | 8000 = 8000 | 27000 = 27000 | 35000 |
| cancel A (a correction without a replacement) | Jan reopens | 23000 = 23000 | 12000 = 12000 | 35000 |
| correct B with a replacement of 250.00 | Jan 10000 #1, Feb 10000 #2, Mar 5000 #3 | 10000 = 10000 | 25000 = 25000 | 35000 |

The trial balance closes at every step. The Fund never moves on a payment, which is right, because the Fund is credited when the levy is issued (C's posting).

### Defect D-1 (money; fix before integration): a levy can be banked into the Company's own account

`levy-payments.service.ts:178-183`:
```ts
const home = association.moneyAccountId ?? accounts.bankAccountId ?? null;
const accountId = input.accountId?.trim() || home;
if (!accountId) throw …;
if (home && accountId !== home) throw new LevyPaymentError("A levy payment goes into the association's own Cash & Bank Account");
```
When the association has no money Account yet (`home` is null), any `accountId` in the request is accepted. **Probe:** an association with `moneyAccountId: null` and a request naming the Company's operating bank (`other`) gave `ACCEPTED into other; Company bank 'other' balance 100`. The money is then:
- an asset in the Company's own Cash & Bank Account;
- journalled Dr Company cash / Cr Levies Receivable.

This breaks "an association's money is never an asset of the management company". D's own RUN-DECISION D-5 ("any other account is refused") states the intended rule.

After E is integrated, a journal like that would be refused as mixing two Books. **Before the Books Start Date, though, the journal is SKIPPED and the cash still moves**, so E's guard does not cover it.

**Minimal fix:** refuse whenever there is no home account, and compare to it unconditionally.
```ts
if (!home) throw new LevyPaymentError("This association has no Cash & Bank Account to receive levies");
const accountId = input.accountId?.trim() || home;
if (accountId !== home) throw new LevyPaymentError("A levy payment goes into the association's own Cash & Bank Account");
```
Add a test with `moneyAccountId: null` and `accountId` set to the Company's bank.

### Notes (not blocking)
- **Before the Books Start Date**, the cash moves and the journal is skipped. That is PM's behaviour, and the cancellation then gets `NOTHING_TO_REVERSE` and reverses the cash only, which is consistent. It also means the A7 Book separation (question 4) is not enforced by the journal on such days. D-1 and integration check I-3 cover it.
- `ensureAssociationAccounts` runs before validation (`:177`). A refused payment rolls the created accounts back with the transaction, so nothing is left behind.

---

## 3. Order of application: ACCEPT

- **Deterministic.** `orderOldestFirst` (`payment-application.ts:89-96`) sorts by `dueDate`, then `periodStart`, then levy id (a plain `<` compare, not locale-dependent). That is a total order.
  - **Probe:** four items with the same due date (two with the same period, one with an earlier period, one with a null period), fed in 4 different permutations, gave one order every time (`dcab`).
  - `applyOldestFirst(150, …)` → `d` 100 #1, `c` 50 #2.
  - A null `periodStart` sorts as the epoch, so first. That cannot happen with `Levy.periodStart` required, so it is noted only.
- **Named levies.** `levyIds: ["lv-mar","lv-jan"]` with 150.00 gave Jan 10000 #1, Mar 5000 #2. That is still oldest first, whatever order the levies were named in.
  - Naming another owner's levy → 404 "Levy not found for this owner" (probe).
  - Naming a fully paid levy → refused (test 7, D-8).
- **The order is recorded:** `LevyPayment.applicationOrder = "OLDEST_DUE_FIRST"`, and `LevyAllocation.sequence` 1..n with `@@unique([levyPaymentId, sequence])`. A later change of rule never re-reads history.
- **A cancellation cannot leave a levy over-allocated or negative.**
  - `paidByLevy` counts only allocations of `PAID` payments, so a cancel only ever lowers what a levy is paid.
  - Every write re-checks C5 inside its own transaction, after its writes (`assertNoLevyOverApplied`, tolerance 0, nothing exempt).
  - The probe's invariant (0 ≤ paid ≤ amount for every levy) held after the cancel and after the correction.
  - Concurrency: two payments for the same association both write the same money `Account.balance` and the same receipt counter, so MongoDB aborts one and the retry sees the first. D's mongod test proves it, and it passed on my mongod.
- **The known consequence is user-visible, not a ledger fault.** Cancelling an older payment reopens the oldest levy while a later payment stays on newer ones. After "cancel A" above, Jan is open at 100 while B sits on Feb and Mar. The ledger is right, and the ageing shows Jan as the oldest arrear. D files this as round 6 candidate 4, and I agree with leaving it to round 6.

---

## 4. A7: ACCEPT WITH CONDITIONS

**On D's branch alone, the levy entries are in the Company's Book.** Probe: `bookRef` on every `LEVY_PAYMENT` entry is `[null]`, and `getLedgerTotals(companyId)` includes Levies Receivable. D's journal input carries `bookRef: "assoc:<id>"`, and the base `postJournalEntry` ignores it (`books.service.ts:431-470` never reads it).

**Is it observable in the Company's PM outputs?**
- **On the demo seed: no.** The seed has no Association, the assoc routes answer 403 with `ENABLED_MODULES` unset, and the golden master is identical (§1).
- **On data where assoc is switched on: yes.** The Company's trial balance, chart, journal list and balance sheet would show Levies Receivable, Association Fund, Owner Credit and the association's Cash & Bank Account. The Cash & Bank screen would list the association's Account among the Company's.
  - Nothing reaches income. The TB still balances, because every entry balances.
  - It is still a presentation breach of ADR-009: the association's money would appear as Company assets matched by liabilities.

**Does it break anything until E is integrated?** Not on a spike branch with the module off. **D's branch must never be deployed or merged without E's books change.** That follows the brief's rule against falling back silently to the Company's Book.

**Defect D-2 (integration): D's call does not fit E's real `ensureAssociationAccounts`.** I read E's version (`spike/b8-e-assoc-statements-fund:src/services/books/association-accounts.ts`). It differs from the stub in three ways that matter:
1. **E takes the Book from the lines' Ledger Accounts, not from the input's `bookRef`.** `writeEntry → bookOfLines` refuses an entry whose lines are in two Books. D's `bookRef` field stays ignored, which is harmless.
2. **E moves the bank into the association's Book only if the caller passes `moneyAccountId`.** D passes only `{ companyId, associationId }` (`levy-payments.service.ts:177`). D's Dr line uses `cashAndBankAccountId: accountId`, which `ensureCashAndBankLedgerAccount` resolves to the Company's mirror Ledger Account. The result is that **every levy payment is refused** with "A Journal Entry cannot post to two Books". That fails loud rather than silent, but it fails. Before the Books Start Date, the journal is skipped, so the cash moves into an Account that was never moved into the association's Book.
3. **E's `bankAccountId` is a LedgerAccount id**, and the money Account is `moneyAccountId`. D's `home = association.moneyAccountId ?? accounts.bankAccountId` (`:178`) treats it as a money Account id.

**Minimal fix at integration:**
- call `ensureAssociationAccounts(tx, { companyId, associationId, moneyAccountId: association.moneyAccountId, associationName: association.name })`;
- set `home = accounts.moneyAccountId ?? null`, with D-1's refusal;
- post the Dr line as `ledgerAccountId: accounts.bankAccountId`, or keep `cashAndBankAccountId`, which now resolves to the moved mirror.

**What integration must verify:**
- **I-1.** With D, C and E together: run a levy, a part payment, an overpayment, a cancel and a correction (my probe's sequence). Then check that:
  - every `LEVY_PAYMENT` JournalEntry and JournalLine, reversals included, carries `bookRef = "assoc:<id>"`;
  - the association's Book balances on its own;
  - LR equals what is owed, and the bank's Ledger Account equals `Account.balance`.
- **I-2.** The Company's TB, chart, journal list and Cash & Bank list are **byte-identical** before and after that sequence, so no association row reaches a Company read (`COMPANY_BOOK`). The golden master is unchanged.
- **I-3.** On a day before the Company's Books Start Date (the journal is skipped):
  - the cash goes only to the association's Account, which has `Account.bookRef` set;
  - the Company's Cash & Bank list does not show it.
  
  Decide whether an association Book has a start date of its own, or uses the Company's. Today it uses the Company's: `assertBooksOpenFor` and `booksGate` read the Company's BooksSettings. This goes to round 6 if it differs.
- **I-4.** `reverseJournalEntry` on a levy payment writes its reversal in the association's Book. E's `writeEntry` takes the Book from the original's lines, so this should hold. Prove it.
- **I-5.** D's tests read `getLedgerTotals(companyId)`. Change them to `getLedgerTotals(companyId, { bookRef })`, and add an assertion that the Company's totals are unchanged.
- **I-6.** **Start integration on a clean database.** D's stub creates its Ledger Accounts with E's own `uniqueKey` format (`<companyId>:assoc:<id>:LEVIES_RECEIVABLE`) but with no `bookRef`. E's `ensureAssociationAccounts` finds by `uniqueKey` and does not check `bookRef`, so any stub-made account left in a database would be reused in the Company's Book. **Hardening for E:** refuse a found account whose `bookRef` differs.

---

## 5. Receipts and alarms: ACCEPT WITH CONDITIONS

**Receipts.**
- **No collision with PM.** The kind is `ASSOC_RECEIPT` (A6), and `RECEIPT` stays PM's (`account-ledger.service.ts:13`). The counter is unique on `(companyId, kind, period)` (`schema.prisma:3522`), so the two can never share a counter row.
  - The printed formats differ: `LRC-<year>-NNNNN` against PM's `RCP-<year>-NNNNN`.
  - The documents live in different collections: `assoc_levy_payments` with `@@unique([associationId, receiptNumber])`, against `FinancialPayment` with M2's partial unique `{companyId, receiptNumber}`.
  - **PM's release surveys are not affected.** `counter-floor-survey.ts` keys only on `RECEIPT` and `INVOICE`, so an `ASSOC_RECEIPT` counter is invisible to it. Its mongod test passed.
- **Within assoc:**
  - the period is `<associationId>:<year>`, so each association numbers its own receipts;
  - the floor reads only that association's `LRC-<year>-` numbers;
  - `isTaken` checks the same association.
  
  Two associations of one Company both issue `LRC-2026-00001`. The unique index allows that, by design (A6). D files it as round 6 candidate 5, and the printed receipt must name its association.
- **The year comes from the server clock, not `paidAt`.** PM does the same (`account-ledger.service.ts:38`), so it is consistent.
- A refused payment uses no number, because the number is taken inside the transaction.
- **There is a temporary second copy of the numbering code.** On D's branch, PM still uses its own copy in `account-ledger.service.ts:97-155`, and D uses C's lift (`document-numbering.ts`, byte-identical to C's). One implementation exists only after C is integrated. That is C's lift to land, not a defect of D's.

**Alarms.**
- **Manual payments write no row on a posting failure**, as PM's manual payment does: the request fails whole (test 6). That is right.
- The gateway interface `recordGatewayLevyPayment` writes **`WAAFI_OVERPAYMENT`** in the same shape as PM's Q4-5 row: `sourceType WAAFI_PAY_TRANSACTION`, `sourceId` = the reference, `errorName OVERPAYMENT`.
  - It writes the row only when `outcome.created`, after the commit.
  - It writes **`WAAFI_APPROVED_NOT_RECORDED` / `FINALIZE_FAILED`** when recording throws.
  - D's tests pin both rows, and a replayed reference adds none. They passed in my run.
- **It is unwired. Nothing calls it** (D-1 in RUN-DECISIONS).

### Defect D-3 (fix before the gateway interface is wired): the levy rows cannot be told apart from rent rows, and one of them promises a retry that does not exist

- **They can't be told apart.** The operation, `sourceType` and `errorName` are identical to PM's. Only the free-text `errorMessage` says "levy payment". An operator's query on `operation`/`sourceType`, or the runbook's T4 procedure, looks up a `WaafiPayTransaction` by `referenceId`, and a levy has none (A5).
- **The retry promise is false for a levy.** `WAAFI_APPROVED_NOT_RECORDED` is documented as "the transaction stays in flight … the system retries an in-flight one (reconcile and poll); staff never record it by hand" (`posting-failure.service.ts:55-66`). A levy has no in-flight transaction, and no reconcile or poll ever retries it. D's message also says "Do not record it by hand". So money is taken, nothing retries, and staff are told not to act. That is stranded money.

**Minimal fix, when the module-neutral gateway link (A5) is built:**
- give levy rows their own `sourceType` (for example `LEVY_GATEWAY_PAYMENT`, with `sourceId` = the reference), so they are distinguishable by a field;
- either give the levy flow a retry path or change the message to the T4 hand-reconcile instruction for levies;
- add a partial unique index `{companyId, gatewayReference}` (`$type: "string"`) on `assoc_levy_payments` through `indexes-up.ts`, as M1's backstop. Today, idempotency rests on the find plus the write conflict on the shared money Account. That holds, but there is no index behind it.

Cosmetic: a replayed reference returns `fit: "EXACT"` even when the original was `PART` (`:173`).

---

## Defects and conditions, in one list

| Id | Severity | Where | Fix |
|---|---|---|---|
| **D-1** | **Money: must fix before integration** | `levy-payments.service.ts:178-183` | Refuse when the association has no home Account, and compare `accountId === home` unconditionally. Add a test. |
| **D-2** | **Integration-blocking** | `:177-178`, and the Dr line in `planLevyPaymentJournal` | Pass `moneyAccountId` (and the name) to E's `ensureAssociationAccounts`, use `accounts.moneyAccountId` for the cash and E's bank Ledger Account for the Dr line, and drop `?? accounts.bankAccountId`. |
| **D-3** | Before the gateway is wired | `recordGatewayLevyPayment` (`:382-425`) | Give levy rows their own `sourceType`, give the flow a retry path or a correct instruction, and add a partial unique index on `gatewayReference`. |
| I-1 to I-6 | Integration checks | §4 | As listed. |
| E-hardening | E's branch | E's `ensureAssociationAccounts` | Refuse a found account whose `bookRef` is not the association's. |

**Not reviewed:** D's controller over HTTP (D has no HTTP test, and none was added here), the SMS reminder's content, and the missing audit-log rows that D records itself.
