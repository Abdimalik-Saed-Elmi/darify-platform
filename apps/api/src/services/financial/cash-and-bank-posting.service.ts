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
 *   the longest realistic hold a loser must outlast ............ 100 ms
 *   one losing attempt, p50 .................................... 12.7 ms
 *   one losing attempt, p90 .................................... 68.6 ms
 *   one losing attempt, max .................................... 248.4 ms   <- on an IDLE machine
 *   one losing attempt, min .................................... 8.5 ms
 *
 * So the floor for a budget that is worth anything is hold + one attempt's tail ~= **348 ms**, and
 * that is the floor on an idle afternoon.
 *
 * THE REASON IT IS 1000 ms. It must outlast the longest realistic hold *plus* the per-attempt
 * tail, with margin. 348 ms is the idle-machine floor; the tail is the part that stretches when
 * the machine is busy, which is exactly when contention happens, so the floor is doubled and
 * rounded — 1000 ms. One second is also the longest a synchronous money request should spend
 * losing a race before the caller is told so and can decide: past that we are holding a request
 * thread rather than answering it. (Q1b measures the per-attempt cost on a LOADED machine. If
 * that number is larger than 248.4 ms, this one is re-derived from it — the arithmetic above is
 * the thing to re-run, not a number to nudge.)
 *
 * AND THE HONEST LIMIT OF IT: the budget bounds when a new attempt may START. An attempt already
 * running is not aborted, because nothing here can abort it, so the worst case is the budget plus
 * one attempt's cost. That is not glossed over — it is why the reason above counts the attempt
 * tail instead of pretending the sleeps are the whole cost.
 */
export const CASH_AND_BANK_RETRY_BUDGET_MS = 1_000;

/**
 * AND BOTH BOUNDS, WHICHEVER ENDS FIRST — the same ruling: *"Bound BOTH, whichever ends first: a
 * wall-clock budget AND an attempt count... A retry loop whose attempt cost is unbounded cannot
 * have a meaningful budget in attempts alone."*
 *
 * WHY A COUNT ALONE IS MEANINGLESS HERE. The per-attempt cost measured 8.5 ms to 248.4 ms on an
 * idle machine — **a factor of 29**. Ten attempts is therefore 85 ms or 2.5 s depending on the
 * draw. The promise is made in wall-clock; this cap is what stops a loop whose attempts have
 * become nearly free from spinning for a second inside the budget.
 *
 * WHY TEN. The two bounds are sized to meet rather than one making the other decorative: at the
 * measured MEAN attempt cost (40.2 ms) plus the mean backoff (10 ms x attempt), ten attempts is
 * ~850 ms — just inside the 1000 ms budget. So in the ordinary case the wall clock is what ends
 * it, and the cap binds only when attempts come out far cheaper than measured, which is precisely
 * the case a count is for.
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
