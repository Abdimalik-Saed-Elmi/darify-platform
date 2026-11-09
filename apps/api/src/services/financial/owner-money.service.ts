import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { postJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planOwnerPayoutJournal, planOwnerTopUpJournal } from "@/services/books/rent-posting-plans";
import { postOwnerLedgerEntry } from "@/services/owner-ledger.service";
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

/** Owner Payout: Owner Ledger debit, money out of the Cash & Bank Account (never overdrawn), Owner Funds Payable down. */
export async function recordOwnerPayout(tx: Db, input: OwnerMoneyInput) {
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
