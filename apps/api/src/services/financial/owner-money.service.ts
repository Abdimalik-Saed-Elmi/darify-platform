import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planOwnerPayoutJournal, planOwnerTopUpJournal } from "@/services/books/rent-posting-plans";
import { claimOwnerLedger, getOwnerBalance, OwnerNotFound, postOwnerLedgerEntry } from "@/services/owner-ledger.service";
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

export { OwnerNotFound };

/**
 * The Cash & Bank Account's row first, then the Owner's (claimOwnerLedger's lock order). The account's balance is moved
 * by postCashAndBank later in this transaction, after the Owner Ledger row whose id it carries; writing the row here with
 * an increment of nothing takes its lock now, so a payout or top-up takes the account before the Owner, as a rent
 * payment does. A missing or inactive account writes nothing here and is refused by postCashAndBank.
 */
async function claimAccountThenOwner(tx: Db, input: OwnerMoneyInput): Promise<void> {
  await tx.account.updateMany({ where: { id: input.accountId, companyId: input.companyId }, data: { balance: { increment: 0 } } });
  await claimOwnerLedger(tx, input.companyId, input.ownerId, { live: true });
}

/** Owner Top-up: Owner Ledger credit, money into the Cash & Bank Account, Owner Funds Payable up. */
export async function recordOwnerTopUp(tx: Db, input: OwnerMoneyInput) {
  // Never to a deleted Owner: the deletion claims the same row (softDeleteSettledOwner).
  await claimAccountThenOwner(tx, input);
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

/** Owner Payout: Owner Ledger debit, money out of the Cash & Bank Account (never overdrawn), Owner Funds Payable down. */
export async function recordOwnerPayout(tx: Db, input: OwnerMoneyInput) {
  // Never below nothing: the balance is read under the Owner's claim, in this transaction, not before it. The ledger
  // write below claims the same row again in this transaction, which changes nothing.
  await claimAccountThenOwner(tx, input);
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

/** A deletion refused by what the Owner still holds (an Ownership row, or money on the Owner Ledger), found inside its transaction. */
export class OwnerDeleteRefused extends Error {
  readonly statusCode = 400;
  constructor(message: string, readonly data: Record<string, unknown>) {
    super(message);
    this.name = "OwnerDeleteRefused";
  }
}

/**
 * Soft-delete an Owner's login, in the caller's transaction: only while no Ownership row remains and the Owner Ledger
 * holds nothing, both read under the Owner's claim (claimOwnerLedger, live). A top-up, payout or credit for the Owner at
 * the same instant claims the same row, so either it commits first and its balance is read here (and the deletion is
 * refused), or this commits first and it finds the Owner deleted (OwnerNotFound) or reads the deletion's balance.
 */
export async function softDeleteSettledOwner(tx: Db, input: { companyId: string; ownerId: string }): Promise<void> {
  const { companyId, ownerId } = input;
  await claimOwnerLedger(tx, companyId, ownerId, { live: true });
  const ownershipCount = await tx.ownership.count({ where: { ownerId, companyId, isDeleted: false } });
  if (ownershipCount > 0) {
    throw new OwnerDeleteRefused("Cannot delete owner while ownership records exist. Remove or delete ownerships first.", { activeOwnershipCount: ownershipCount });
  }
  // Money still on the Owner Ledger (owed to the Owner, or by the Owner) keeps the Owner, with or without a Unit.
  const balance = await getOwnerBalance(ownerId, companyId, tx);
  if (Math.round(balance * 100) !== 0) {
    throw new OwnerDeleteRefused(
      `Cannot delete an owner whose Owner Ledger balance is ${formatMoney(balance, await companyCurrency(companyId, tx))}. Pay it out or settle it first.`,
      { balance },
    );
  }
  await tx.user.update({ where: { id: ownerId }, data: { isDeleted: true } });
}
