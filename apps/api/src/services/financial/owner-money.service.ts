import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planOwnerPayoutJournal, planOwnerTopUpJournal } from "@/services/books/rent-posting-plans";
import { getOwnerBalance, postOwnerLedgerEntry } from "@/services/owner-ledger.service";
import { usePostgres } from "@/lib/db-provider";
import { companyCurrency } from "@/services/company-currency";
import { formatMoney } from "@/utils/money";
import { postCashAndBank } from "./cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, planOwnerPayoutEntries, planOwnerTopUpEntries } from "./cash-and-bank-rules";

/**
 * Owner Top-up and Payout: Owner Ledger entry + cash + Journal Entry, in the
 * caller's transaction (ticket 12). Moved from the books' `owner-postings
 * .service` by P2-1 slice 3: the Owner Ledger row is pm's record (indirect
 * write path 2), so pm writes it and posts in the same transaction.
 */

type Db = Prisma.TransactionClient;

export type OwnerMoneyInput = {
  companyId: string;
  ownerId: string;
  ownerName: string;
  accountId: string;
  amount: number;
  note: string;
  recordedById?: string | null;
  now?: Date;
};

/** Owner Top-up: Owner Ledger credit, money into the Cash & Bank Account, Owner Funds Payable up. */
export async function recordOwnerTopUp(tx: Db, input: OwnerMoneyInput) {
  const entry = await postOwnerLedgerEntry(
    {
      companyId: input.companyId,
      ownerId: input.ownerId,
      type: OwnerLedgerType.OWNER_TOP_UP,
      amount: input.amount,
      note: input.note,
      referenceType: CASH_AND_BANK_REFERENCE.OWNER_TOP_UP,
      recordedById: input.recordedById,
    },
    tx,
  );
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planOwnerTopUpEntries(input),
    description: `Owner Top-up: ${input.ownerName}`,
    referenceType: CASH_AND_BANK_REFERENCE.OWNER_TOP_UP,
    referenceId: entry.id,
    requireActive: true,
  });
  const lines = planOwnerTopUpJournal(input);
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.now ?? new Date(),
      source: { type: JOURNAL_SOURCE.OWNER_TOP_UP, id: entry.id },
      memo: `Owner Top-up: ${input.ownerName}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return entry;
}

/** A payout of more than the Owner Ledger holds for the Owner, found inside the payout's own transaction. */
export class OwnerBalanceShort extends Error {
  readonly statusCode = 409;
  constructor(message: string, readonly balance: number) {
    super(message);
    this.name = "OwnerBalanceShort";
  }
}

/** The Owner's login row is gone (deleted between the request's read and its transaction). */
export class OwnerNotFound extends Error {
  readonly statusCode = 404;
  constructor() {
    super("Owner not found");
    this.name = "OwnerNotFound";
  }
}

/**
 * Inside the transaction: write the Owner's own row, so that two payouts of one Owner cannot both commit. The UPDATE
 * writes `id` and `updatedAt`, each to the value it already holds (`updatedAt` is given, or Prisma would set it), so
 * the row's values do not change. On PostgreSQL it takes the row lock, and the later of two REPEATABLE READ
 * transactions fails with a serialization error. `withCashAndBankTransaction` retries it on a fresh snapshot, which
 * reads the balance the first payout left. Should another transaction have changed the row since it was read here, this
 * UPDATE fails and is retried the same way. The row keeps its values on both databases, so they give the same output.
 * On MongoDB (`updatedAt` only) a write of identical values may not conflict: there, two payouts from one Cash & Bank
 * Account still conflict on that account, and two from different accounts are not guarded.
 */
async function claimOwner(tx: Db, companyId: string, ownerId: string): Promise<void> {
  const row = await tx.user.findFirst({ where: { id: ownerId, companyId }, select: { updatedAt: true } });
  if (!row) throw new OwnerNotFound();
  const where = { id: ownerId, companyId };
  if (usePostgres) {
    // PostgreSQL's types allow the id in an update; MongoDB's do not.
    await tx.user.updateMany({ where, data: { id: ownerId, updatedAt: row.updatedAt } as unknown as Prisma.UserUpdateManyMutationInput });
  } else {
    await tx.user.updateMany({ where, data: { updatedAt: row.updatedAt } });
  }
}

/** Owner Payout: Owner Ledger debit, money out of the Cash & Bank Account (never overdrawn), Owner Funds Payable down. */
export async function recordOwnerPayout(tx: Db, input: OwnerMoneyInput) {
  // Never below nothing: the balance is read under the Owner's claim, in this transaction, not before it.
  await claimOwner(tx, input.companyId, input.ownerId);
  const balance = await getOwnerBalance(input.ownerId, input.companyId, tx);
  if (Math.round(input.amount * 100) > Math.round(balance * 100)) {
    throw new OwnerBalanceShort(`Insufficient balance. Current balance is ${formatMoney(balance, await companyCurrency(input.companyId, tx))}`, balance);
  }
  const entry = await postOwnerLedgerEntry(
    {
      companyId: input.companyId,
      ownerId: input.ownerId,
      type: OwnerLedgerType.OWNER_PAYOUT,
      amount: input.amount,
      note: input.note,
      referenceType: CASH_AND_BANK_REFERENCE.OWNER_PAYOUT,
      recordedById: input.recordedById,
    },
    tx,
  );
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planOwnerPayoutEntries(input),
    description: `Owner Payout: ${input.ownerName}`,
    referenceType: CASH_AND_BANK_REFERENCE.OWNER_PAYOUT,
    referenceId: entry.id,
    requireActive: true,
    requireFunds: true,
  });
  const lines = planOwnerPayoutJournal(input);
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.now ?? new Date(),
      source: { type: JOURNAL_SOURCE.OWNER_PAYOUT, id: entry.id },
      memo: `Owner Payout: ${input.ownerName}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return entry;
}
