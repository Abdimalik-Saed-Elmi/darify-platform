import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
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

/** Prisma's interactive-transaction options, as far as a runner is given them. */
export type TransactionOptions = {
  isolationLevel?: "ReadUncommitted" | "ReadCommitted" | "RepeatableRead" | "Serializable";
  maxWait?: number;
  timeout?: number;
};

export type TransactionRunner = {
  $transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: TransactionOptions): Promise<T>;
};

/**
 * F2 (owner ruling 2, 16 Dec 2026: "two money transactions colliding on PostgreSQL are resolved as on MongoDB:
 * one is retried, never last-writer-wins"). ON POSTGRESQL ONLY, and only in this runner (and
 * withStockTransaction, which is this runner), a transaction runs at REPEATABLE READ.
 *
 * MongoDB runs a transaction on a snapshot and aborts the second of two transactions that write one document
 * (a write conflict, P2034); this runner re-runs it, and the re-run reads what the first committed. PostgreSQL's
 * default, READ COMMITTED, does neither: the second transaction waits for the first's row lock and then carries
 * on with what it had read before. Measured (docs/docs/findings/P3-F2-pg-money-concurrency): two payments on one
 * Invoice both passed `assertNotOverpaid` and both committed (200 paid on a 100 Invoice, the Invoice's paidAmount
 * left at 100). At REPEATABLE READ PostgreSQL also reads on a snapshot and refuses the second writer of a row
 * changed since it (SQLSTATE 40001, which Prisma 6.12 reports as P2034, measured): MongoDB's write conflict, so the
 * loop below does on PostgreSQL what it does on MongoDB. Never set globally: every other transaction and every
 * read outside one keeps READ COMMITTED. Only the isolation level is passed: Prisma's maxWait and timeout stay its
 * defaults, as they are today. On MongoDB the call is exactly what it was, with no options.
 */
const POSTGRES_MONEY_TRANSACTION: TransactionOptions = { isolationLevel: "RepeatableRead" };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The pause before re-run `attempt + 1`, in ms: a random part of 20 ms per attempt made. */
const linearPause = (attempt: number) => Math.random() * 20 * attempt;

/**
 * A pause that doubles with each attempt, from `first` ms up to `cap` ms, and takes a random part of it
 * ("full jitter"), so that two writers that met once do not meet again on the next attempt.
 */
export const doublingPause =
  (first: number, cap: number) =>
  (attempt: number): number =>
    Math.random() * Math.min(cap, first * 2 ** (attempt - 1));

/**
 * Run `work` (business record + postCashAndBank) in one database transaction,
 * re-running it when the database aborts it for a write conflict with a concurrent
 * posting (MongoDB's write conflict; on PostgreSQL a serialization failure or a
 * deadlock), at most `maxAttempts` times in all. `work` must do nothing outside `tx`
 * that cannot be repeated. `pause` is the wait before each re-run, given the number
 * of attempts made so far; by default a random part of 20 ms per attempt.
 */
export async function withCashAndBankTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { client?: TransactionRunner; maxAttempts?: number; pause?: (attempt: number) => number } = {},
): Promise<T> {
  const client = options.client ?? (prisma as unknown as TransactionRunner);
  const maxAttempts = options.maxAttempts ?? 5;
  const pause = options.pause ?? linearPause;
  for (let attempt = 1; ; attempt++) {
    try {
      return await (usePostgres ? client.$transaction(work, POSTGRES_MONEY_TRANSACTION) : client.$transaction(work));
    } catch (err) {
      if (attempt >= maxAttempts || !isRetryableWriteConflict(err)) throw err;
      await sleep(pause(attempt));
    }
  }
}
