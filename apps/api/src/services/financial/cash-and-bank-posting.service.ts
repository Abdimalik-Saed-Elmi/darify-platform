import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  balanceDelta,
  CASH_AND_BANK_REFERENCE,
  CashAndBankRuleError,
  isRetryableWriteConflict,
  planOpeningBalance,
  type CashAndBankEntry,
  type CashAndBankReference,
} from "./cash-and-bank-rules";

/**
 * The single path that changes a Cash & Bank Account's balance.
 *
 *   withCashAndBankTransaction(async (tx) => {
 *     const payment = await tx.financialPayment.create(...);      // business record
 *     await postCashAndBank(tx, { companyId, entries, referenceType, referenceId });
 *   });
 *
 * - The business record and its balance change commit together or not at all.
 * - Balances are incremented atomically, never read-then-overwritten.
 * - Two transactions touching the same account at once: MongoDB aborts one with
 *   a write conflict and it is re-run, so both land.
 * - `onCashAndBankPosted` hooks run inside the same transaction (the books
 *   engine writes each event's Journal Entry from here).
 */

export type CashAndBankPosting = {
  companyId: string;
  entries: CashAndBankEntry[];
  /** The business event; later tickets map it to Ledger Accounts. */
  referenceType: CashAndBankReference;
  /** Id of the business record that caused the money movement. */
  referenceId?: string;
  description?: string;
  /** Refuse (and roll back) if a debited account would go below zero. */
  requireFunds?: boolean;
  /** Only an active account may take new money; reversals may hit a deactivated one. */
  requireActive?: boolean;
};

export type PostedCashAndBankEntry = CashAndBankEntry & {
  transactionId: string;
  balanceAfter: number;
};

export type CashAndBankPostingHook = (
  tx: Prisma.TransactionClient,
  posting: CashAndBankPosting,
  posted: PostedCashAndBankEntry[],
) => Promise<void>;

const hooks = new Set<CashAndBankPostingHook>();

/** Subscribe to every Cash & Bank posting (runs inside its transaction). Returns an unsubscribe. */
export function onCashAndBankPosted(hook: CashAndBankPostingHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

// brief 9 AS (R6-E-1): the only movements an association's money Account may take.
const ASSOCIATION_CASH_REFERENCES: string[] = [CASH_AND_BANK_REFERENCE.LEVY_PAYMENT, CASH_AND_BANK_REFERENCE.LEVY_PAYMENT_CANCEL];

function accountNotFound(requireActive?: boolean) {
  return new CashAndBankRuleError(
    requireActive ? "Cash & Bank Account not found or inactive" : "Cash & Bank Account not found",
  );
}

/**
 * Post Cash & Bank entries inside the caller's transaction: each entry moves
 * Account.balance (atomic increment) and writes the matching AccountTransaction,
 * so the balance never changes without a ledger row.
 */
export async function postCashAndBank(
  tx: Prisma.TransactionClient,
  posting: CashAndBankPosting,
): Promise<PostedCashAndBankEntry[]> {
  const posted: PostedCashAndBankEntry[] = [];
  if (posting.entries.length === 0) return posted;

  for (const entry of posting.entries) {
    const account = await tx.account.findFirst({
      where: {
        id: entry.accountId,
        companyId: posting.companyId,
        isDeleted: false,
        ...(posting.requireActive ? { isActive: true } : {}),
      },
      select: { id: true, name: true, bookRef: true },
    });
    if (!account) throw accountNotFound(posting.requireActive);
    // ----- brief 9 AS (R6-E-1, A2 E-11) -----
    // An association's money Account takes only that association's levy money. PM's pickers already
    // leave it out; this refuses whatever path was not traced, even before the Books Start Date
    // (where the books' mixed-Book refusal never runs because nothing is journalled).
    if (account.bookRef && !ASSOCIATION_CASH_REFERENCES.includes(posting.referenceType)) {
      throw new CashAndBankRuleError(`${account.name} is an association's account; it takes only that association's levy payments`);
    }
    // ----- end brief 9 AS -----

    const updated = await tx.account.update({
      where: { id: account.id },
      data: { balance: { increment: balanceDelta(entry) } },
      select: { balance: true },
    });
    if (posting.requireFunds && entry.type === "DEBIT" && updated.balance < -0.005) {
      throw new CashAndBankRuleError(`Insufficient balance in ${account.name}`);
    }

    const row = await tx.accountTransaction.create({
      data: {
        companyId: posting.companyId,
        accountId: account.id,
        amount: entry.amount,
        type: entry.type,
        balanceAfter: updated.balance,
        description: posting.description,
        referenceType: posting.referenceType,
        referenceId: posting.referenceId,
      },
    });
    posted.push({ ...entry, transactionId: row.id, balanceAfter: updated.balance });
  }

  for (const hook of hooks) await hook(tx, posting, posted);
  return posted;
}

/**
 * Set a Cash & Bank Account's Opening Balance and opening date (once), inside
 * the caller's transaction. Writes the Opening Balance as the account's first
 * AccountTransaction, dated the opening date; existing history is kept and its
 * running balances move up by the same amount as the account's balance.
 */
export async function postOpeningBalance(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    accountId: string;
    openingBalance: number;
    openingDate: Date;
    now?: Date;
  },
): Promise<{ transactionId: string; balance: number }> {
  const account = await tx.account.findFirst({
    where: { id: input.accountId, companyId: input.companyId, isDeleted: false },
    select: { id: true, name: true, balance: true, openingDate: true, bookRef: true },
  });
  if (!account) throw accountNotFound();
  // ----- brief 16 P3-B -----
  // The one writer of a balance that is not `postCashAndBank`, so the one place its refusal above did
  // not reach. An Opening Balance is the Company's own opening money (its journal credits the Company's
  // Opening Balances account); set on an association's account dated before the Books Start Date it
  // wrote the money with no Journal Entry at all, so nothing refused it.
  if (account.bookRef) {
    throw new CashAndBankRuleError(`${account.name} is an association's account; it takes only that association's levy payments`);
  }
  // ----- end brief 16 P3-B -----

  const sums = await tx.accountTransaction.groupBy({
    by: ["type"],
    where: { companyId: input.companyId, accountId: account.id },
    _sum: { amount: true },
    _min: { createdAt: true },
  });
  const sumOf = (type: "CREDIT" | "DEBIT") =>
    sums.find((s) => s.type === type)?._sum?.amount ?? 0;
  const firstDates = sums
    .map((s) => s._min?.createdAt)
    .filter((d): d is Date => d instanceof Date)
    .map((d) => d.getTime());

  const plan = planOpeningBalance({
    openingBalance: input.openingBalance,
    openingDate: input.openingDate,
    now: input.now ?? new Date(),
    alreadySet: account.openingDate != null,
    currentBalance: account.balance,
    ledgerNet: sumOf("CREDIT") - sumOf("DEBIT"),
    earliestTransactionAt: firstDates.length ? new Date(Math.min(...firstDates)) : null,
  });

  const updated = await tx.account.update({
    where: { id: account.id },
    data: {
      balance: { increment: plan.balanceAdjustment },
      openingBalance: plan.entryAmount,
      openingDate: input.openingDate,
    },
    select: { balance: true },
  });

  if (plan.balanceAdjustment !== 0 && firstDates.length > 0) {
    await tx.accountTransaction.updateMany({
      where: { companyId: input.companyId, accountId: account.id },
      data: { balanceAfter: { increment: plan.balanceAdjustment } },
    });
  }

  const row = await tx.accountTransaction.create({
    data: {
      companyId: input.companyId,
      accountId: account.id,
      amount: plan.entryAmount,
      type: "CREDIT",
      balanceAfter: plan.entryAmount,
      description: "Opening Balance",
      referenceType: CASH_AND_BANK_REFERENCE.OPENING_BALANCE,
      referenceId: account.id,
      createdAt: input.openingDate,
    },
  });

  return { transactionId: row.id, balance: updated.balance };
}

export type TransactionRunner = {
  $transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * HOW LONG MONEY POSTING TRIES TO WIN A WRITE CONFLICT BEFORE IT TELLS THE CALLER IT LOST.
 * One number, in one file, with the measurement it comes from written beside it.
 *
 * The owner's ruling (25 November 2026, 17:15): *"A budget nobody chose is not a budget. If a
 * number decides what a money operation does, it is named in one place, with the reason it is
 * that number written beside it."*
 *
 * WHAT WAS HERE BEFORE WAS NOT A BUDGET. It was two shapes — `maxAttempts = 5` and
 * `sleep(Math.random() * 20 * attempt)` — whose product was an *emergent* "about a quarter of a
 * second", which nobody decided and nothing bounded. Q1 measured it
 * (`docs/docs/findings/Q1-the-repost-guard-flake-counted-and-explained.md`): four sleeps are at
 * most 200 ms, but the cost of the ATTEMPT between two sleeps was in nobody's arithmetic, so the
 * real budget was ~261 ms expected with a tail a single attempt can reach alone.
 *
 * THE MEASUREMENT, through this code against a real mongod (Q1 §1, §3):
 *
 *   the longest realistic hold a loser must outlast ............ 100 ms  <- SEE THE CAVEAT BELOW
 *
 * THE CAVEAT: 100 ms IS THE ONE INPUT NOBODY MEASURED, and it is the largest term in the floor at
 * N = 4. It is the hold the guard's live-mongod TEST FIXTURE exercises - one write plus wait(100).
 * The production body is services/financial/supplier-utility-repost.service.ts:124: claim,
 * invoice.findFirst, invoicePostedRentSide, invoiceOwnerForPosting, invoiceSupplierSharesFor,
 * syncJournalEntry - six-plus sequential round-trips, PLAUSIBLY LONGER THAN 100 ms rather than
 * shorter. Measuring it is ticket 46's scope, and if it comes back materially above 100 ms this
 * number moves with its reason.
 *   one losing attempt under the named load, p50 ............... 15.7 ms
 *   one losing attempt under the named load, p90 ............... 41.0 ms
 *   one losing attempt under the named load, p90 .............. 71.9 ms  (41.0 first-sample-dropped)
 *   one losing attempt under the named load, max .............. 104.0 ms <- the contention tail
 *   worst attempt in Q1b's 65 samples ......................... 186.9 ms <- an idle COLD START
 *
 * EVERY FIGURE ABOVE IS FROM 127.0.0.1, hold and tail alike, and that is this measurement's
 * largest caveat. This tree's own src/lib/prisma-client-options.ts:66 says "Atlas round-trips
 * are slow; the 5s default expires multi-step transactions" - in-tree evidence that production
 * holds have exceeded FIVE SECONDS. An Atlas attempt cost above ~55 ms is also the one regime in
 * which this budget binds at all (see WHICH BOUND ACTUALLY ENDS THE LOOP). And Q1b records that
 * the shard run it measured beside exited 1 after 67 seconds against an unprepared database, so
 * "under the named load" means beside a PARTIAL run of that load.
 *
 * TWO CORRECTIONS TO THE ARITHMETIC THAT WAS HERE, both from reconciling the two Q1 branches:
 *
 * (a) THE SECOND TERM WAS MEASURED ONCE AND DID NOT REPRODUCE. This block used to read "one
 *     losing attempt, max 248.4 ms" and build a 348 ms floor on it. That 248.4 ms IS REAL - it
 *     is in docs/docs/findings/Q1-artifacts/conflict-latency.json, 12 of 12 conflicts - and it
 *     did not reproduce in Q1b's 65 samples, which is a different statement from not existing.
 *     A draft of this comment said "a number that does not exist" and that was overstated.
 *     It fits a first-sample cold start: on an idle box 19 of 20 samples fall between 8.5 and
 *     14.6 ms and the 20th - taken first - is 186.9 ms. Under the named load the tail is NOT
 *     only warm-up: with its first sample dropped the loaded arm still holds 104.0, 41.0, 37.2
 *     and 32.2 ms. So the floor's second term is 104 ms, worst of twenty under contention, and a
 *     cold start is left out of it because it happens once per process and overlaps the holds.
 *     Even the most pessimistic reading, 300 + 2 x 248.4 = 796.8 ms, is under this budget.
 *
 * (b) THE FLOOR COUNTED ONE HOLD AND THERE ARE N - 1. The holds of the contenders ahead of a
 *     loser serialise, so for N contenders the floor is
 *
 *         (N - 1) x hold  +  1 x tail       = 404 ms at N = 4
 *
 *     A draft of this comment wrote 2 x tail, reasoning that a loser pays the attempt that loses
 *     and then the attempt that wins. THAT IS WRONG BY THIS COMMENT'S OWN HONEST LIMIT: the
 *     budget gates when an attempt may START, so the winning attempt is never charged to it. If
 *     it were charged, it would cost a HOLD rather than a losing tail, giving 504 ms. So 508 ms
 *     sits just above both correct readings (404 and 504 ms) and is kept as the figure the unit
 *     test asserts - but it is CONSERVATIVE, not derived, and the sentence that justified it was
 *     false.
 *
 * THE REASON IT IS 1000 ms, AND WHY THIS IS THE RECONCILED NUMBER RATHER THAN EITHER BRANCH'S.
 *
 * Two sessions built Q1 independently and chose DIFFERENT budgets - 1000 ms here and 2000 ms on
 * `q1-retry-budget` - with behaviourally identical runners. Either landing alone would have
 * silently overwritten the other session's money decision, which is why they were reconciled
 * before either was trusted.
 *
 * AND THE RECONCILIATION'S PREMISE WAS LARGELY MOOT, which is the most useful thing its money
 * review found: AT EVERY MEASURED ATTEMPT COST THE TWO BRANCHES BEHAVE IDENTICALLY, because the
 * ATTEMPT CAP ends the loop and this budget never does - see WHICH BOUND ACTUALLY ENDS THE LOOP.
 * So 1000 ms is kept because nothing supports 2000 ms either and the smaller number holds a
 * request thread for less time. It is NOT kept because it was measured to matter, and the
 * earlier claim that it clears a floor by 1.97x described a bound that does not fire.
 *
 * One second is also the longest a synchronous money request should spend losing a race before
 * the caller is told so and can decide: past that we are holding a request thread rather than
 * answering it.
 *
 * WHEN TO RE-DERIVE, and it is an arithmetic to re-run rather than a number to nudge. If a
 * measured contention tail exceeds 104 ms, or the hold is measured above 100 ms, recompute BOTH:
 *
 *     the floor        (N - 1) x hold + 1 x tail    at N = 4, and check this budget clears it;
 *     the CAP's reach  10 x attempt + 450 ms        and check IT clears the same floor.
 *
 * Checking only the budget gives false assurance: at a 200 ms hold and N = 4 the floor is 808 ms
 * and this budget still "clears" it, while the cap's ~700 ms reach does not.
 *
 * AND THE CEILING THAT ACTUALLY BINDS, which the reconciliation dropped and is restored here:
 *
 *     transactionOptions: { maxWait: 10_000, timeout: 20_000 }   (src/lib/prisma-client-options.ts:67)
 *
 * ONE ATTEMPT IS BOUNDED BY THAT 20 s, NOT BY THIS BUDGET. So the worst case for a caller is
 * this budget PLUS one attempt - about 1 s + up to 20 s, and up to 10 s more of maxWait waiting
 * for a connection - NOT the ~1.2 s a reader would infer from the table above, whose worst
 * attempt is 104-187 ms. DO NOT SIZE AN UPSTREAM GATEWAY OR PROXY TIMEOUT FROM THIS NUMBER: at
 * 3 s a contended money posting can hold its request thread far longer, the proxy cuts the
 * connection mid-attempt, and the caller is told nothing while the transaction may still commit.
 * No request deadline is declared anywhere in apps/api, which is worth knowing before anyone
 * raises this budget.
 *
 * AND THE HONEST LIMIT OF IT: the budget bounds when a new attempt may START. An attempt already
 * running is not aborted, because nothing here can abort it, so the worst case is the budget plus
 * one attempt's cost. That is not glossed over — it is why the reason above counts the attempt
 * tail instead of pretending the sleeps are the whole cost.
 */
export const CASH_AND_BANK_RETRY_BUDGET_MS = 1_000;

/**
 * WHAT THIS NUMBER GOVERNS, measured in this tree rather than recalled, because it is one
 * constant and it is not a local decision:
 *
 *   # the trailing [(] keeps these two lines from matching THEMSELVES, which is how an earlier
 *   # draft of this comment came to claim 67 and 21 instead of 66 and 16:
 *   grep -rn 'withCashAndBankTransaction[(]' src --include=*.ts | grep -v '\.test\.ts' \
 *     | grep -vE ':[0-9]+:[[:space:]]*([*]|//)'
 *   grep -rn 'withStockTransaction[(]'       src --include=*.ts | grep -v '\.test\.ts' \
 *     | grep -vE ':[0-9]+:[[:space:]]*([*]|//)'
 *
 *   66 direct lines across 31 files - ONE of which is withStockTransaction's own pass-through
 *   (services/stock/stock.service.ts:83-88) rather than a caller - plus 16 lines across 5 more
 *   files that go through that pass-through. 81 DISTINCT CALL SITES, and NOT ONE OF THEM PASSES
 *   maxAttempts OR budgetMs. The second grep filter is why the number moved: a JSDoc example is
 *   not a call site, and this comment's own command lines were being counted as five of them.
 *   So these defaults are the
 *   retry semantics of every money posting in the system - rent, invoices, payments, payroll,
 *   stock - and not of the re-post guard that motivated them.
 *
 * AND ONE CALLER DEPENDS ON THE RETRY EXISTING rather than tolerating it:
 * services/books/document-numbering.ts:70 THROWS A SYNTHETIC P2034 when it finds the number
 * counter was created outside its transaction, deliberately manufacturing a write conflict so
 * this runner re-runs the body on a fresh snapshot. Starve the retry and document numbering does
 * not take a slower path - it fails.
 *
 * AND ONE MONEY PATH THESE NUMBERS DO NOT GOVERN AT ALL:
 * services/owner-invoice/owner-invoice.service.ts:507 runs its own
 *   for (let attempt = 0; attempt < 5; attempt++)
 * around a raw prisma.$transaction. It does not call this runner, so it has no budget, no chosen
 * bound and no reason recorded beside it - it is exactly the unchosen loop this work replaced,
 * still live on owner invoices. Out of scope here and NOT fixed by this commit; it needs its own
 * ticket, and anybody reading these constants as "the system's retry semantics" should know there
 * is one money path where they are not.
 *
 * AND BOTH BOUNDS, WHICHEVER ENDS FIRST — the same ruling: *"Bound BOTH, whichever ends first: a
 * wall-clock budget AND an attempt count... A retry loop whose attempt cost is unbounded cannot
 * have a meaningful budget in attempts alone."*
 *
 * WHY A COUNT ALONE IS MEANINGLESS HERE. The per-attempt cost measured 8.5 ms to 248.4 ms on an
 * idle machine — **a factor of 29**. Ten attempts is therefore 85 ms or 2.5 s depending on the
 * draw. The promise is made in wall-clock; this cap is what stops a loop whose attempts have
 * become nearly free from spinning for a second inside the budget.
 *
 * WHICH BOUND ACTUALLY ENDS THE LOOP: THE CAP, AT EVERY COST WE HAVE MEASURED.
 *
 * An earlier version of this paragraph said the two bounds were "sized to meet" - that ten
 * attempts is ~850 ms at a 40.2 ms mean, "just inside" the budget, "so in the ordinary case the
 * wall clock is what ends it". THAT CONCLUSION CONTRADICTS ITS OWN PREMISE: if ten attempts fit
 * inside the budget, THE CAP ENDS IT. It also quoted the 40.2 ms idle mean and "8.5 to 248.4 ms,
 * a factor of 29" sixty lines below the paragraph that discredits 248.4.
 *
 * Ten attempts cost 10 x attempt + 450 ms (nine sleeps averaging 10 x k). So:
 *
 *     mean attempt cost         ten attempts take
 *     40.2 ms (idle mean)       852 ms
 *     25.6 ms (loaded, all)     706 ms
 *     23.2 ms (loaded, -1st)    682 ms
 *     15.7 ms (loaded p50)      607 ms
 *
 * THE CLOCK ONLY BINDS ABOVE ~55 ms PER ATTEMPT, which is 2.1x the loaded mean. Resampling Q1b's
 * twenty loaded samples through this loop over 200,000 pure-loss trials: THE CAP ENDED IT 100.0%
 * OF THE TIME AND THE CLOCK 0.0%. Mean reach 706 ms, p5 511 ms, p1 439 ms. So the loop's real
 * reach is ~700 ms, and in roughly 5% of pure-loss loops it gives up AT OR BEFORE the 508 ms
 * floor above.
 *
 * WHY IT IS NEVERTHELESS LEFT AT TEN HERE, and this is a decision rather than a finding:
 * resizing it is a SECOND money number and must not land on the review that proposed it. That
 * review's own recommendation is 13 (13 x 25.6 + 780 ~= 1113 ms, simulating 59% cap / 41%
 * clock). TICKET 46a carries the resize, beside ticket 46's measurement of the hold, because
 * they are one question: a hold above ~130 ms breaks the cap at N = 4 before it ever troubles
 * this budget.
 */
export const CASH_AND_BANK_RETRY_MAX_ATTEMPTS = 10;

/**
 * Run `work` (business record + postCashAndBank) in one database transaction,
 * re-running it when MongoDB aborts it for a write conflict with a concurrent
 * posting. `work` must do nothing outside `tx` that cannot be repeated.
 *
 * It gives up on whichever bound ends first — `CASH_AND_BANK_RETRY_MAX_ATTEMPTS` attempts or
 * `CASH_AND_BANK_RETRY_BUDGET_MS` of wall clock — and then the write conflict reaches the caller,
 * which is the contract: a loser either commits nothing or is told it lost. Both options exist so
 * a test can state a bound in its own terms; neither is a second place the production number
 * lives.
 */
export async function withCashAndBankTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { client?: TransactionRunner; maxAttempts?: number; budgetMs?: number } = {},
): Promise<T> {
  const client = options.client ?? (prisma as unknown as TransactionRunner);
  /*
   * THE DEFAULT IS THE NAMED CONSTANT. It said `?? 1` in the 17:18 build, which meant the runner
   * made NO retry at all unless a caller asked for one by hand - the opposite of what the constant
   * beside it promises, and the whole of the 59-test money failure that refused that build:
   * `takeNextNumber` raises P2034 on a first attempt BY DESIGN and relies on this re-run to issue
   * every invoice, receipt and journal number. The budget was never reached and never involved;
   * those tests run in 16-67ms against a 1000ms clock. One number, in one place - and the place
   * that reads it is this line.
   */
  const maxAttempts = options.maxAttempts ?? CASH_AND_BANK_RETRY_MAX_ATTEMPTS;
  const budgetMs = options.budgetMs ?? CASH_AND_BANK_RETRY_BUDGET_MS;
  const startedAt = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await client.$transaction(work);
    } catch (err) {
      if (!isRetryableWriteConflict(err)) throw err;
      if (attempt >= maxAttempts) throw err;
      const remainingMs = budgetMs - (Date.now() - startedAt);
      if (remainingMs <= 0) throw err;
      // The backoff only shapes the jitter; it cannot add to the budget. Clamped to what is left,
      // so the one named number is what decides when money posting stops trying — without the
      // clamp, `20 * attempt` would multiply into a budget of its own again, which is the fault
      // this constant exists to remove.
      await sleep(Math.min(Math.random() * 20 * attempt, remainingMs));
    }
  }
}
