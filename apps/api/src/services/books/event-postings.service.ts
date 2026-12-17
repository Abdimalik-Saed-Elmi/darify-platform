import type { Prisma } from "@prisma/client";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, planTransferEntries, reverseEntries } from "@/services/financial/cash-and-bank-rules";
import {
  assertBooksOpenFor,
  ensureCashAndBankLedgerAccount,
  getBooksStartDate,
  postJournalEntry,
  reverseJournalEntry,
} from "./books.service";
import { catchUpCashOpeningAfterOpening } from "./opening-catch-up.service";
import { JOURNAL_SOURCE, planCashAndBankOpeningJournal, planTransferJournal } from "./posting-plans";

/**
 * Record + Cash & Bank + Journal Entry, together, for the books' own events
 * (ticket 11): a Cash & Bank Account's Opening Balance and Transfers between
 * Cash & Bank Accounts. Each runs inside the caller's
 * `withCashAndBankTransaction`, after (or around) the business record write, so
 * all three commit or none do.
 *
 * The Expense path lives in pm (`financial/expense-money.service`) and the
 * payroll and salary-advance paths in hr (`hrm/payroll-money.service`) since
 * P2-1 slice 2: their records are the modules', and the module makes its own
 * write in the same transaction as its posting.
 *
 * Why explicit calls rather than the `onCashAndBankPosted` hook: the hook only
 * sees the cash side, not the other Ledger Account, and some events post with
 * no cash at all. One call per event keeps the mapping in one readable place
 * and cannot double-post.
 */

type Db = Prisma.TransactionClient;

// ------------------------------------------------- Cash & Bank Opening Balance

/**
 * A Cash & Bank Account's Opening Balance changed its balance by `amount`: give
 * the account its Ledger Account and, when the opening date is on or after the
 * Books Start Date, post the amount against Opening Balances (earlier ones are
 * part of the opening entry, ticket 15).
 */
export async function postCashAndBankOpening(
  tx: Db,
  input: { companyId: string; accountId: string; accountName: string; amount: number; openingDate: Date; recordedById?: string | null },
): Promise<void> {
  await ensureCashAndBankLedgerAccount(tx, input.companyId, input.accountId);
  const lines = planCashAndBankOpeningJournal({ accountId: input.accountId, amount: input.amount });
  if (!lines) return;
  const start = await getBooksStartDate(tx, input.companyId);
  if (start && input.openingDate.getTime() < start.getTime()) {
    // Part of the Opening Balances; if those are already confirmed, catch up on the start date.
    await catchUpCashOpeningAfterOpening(tx, {
      companyId: input.companyId,
      accountId: input.accountId,
      accountName: input.accountName,
      lines,
      createdById: input.recordedById,
    });
    return;
  }
  await postJournalEntry(tx, {
    companyId: input.companyId,
    date: input.openingDate,
    source: { type: JOURNAL_SOURCE.CASH_AND_BANK_OPENING, id: input.accountId },
    memo: `Opening Balance: ${input.accountName}`,
    lines,
    createdById: input.recordedById,
  });
}

// --------------------------------------------------------------- Transfer

export type TransferBooksState = {
  id: string;
  amount: number;
  depositedAt: Date;
  fromAccountId: string | null;
  toAccountId: string;
  referenceNumber?: string | null;
};

/** A Transfer just created: both Cash & Bank Accounts move and the books follow. */
export async function postTransfer(
  tx: Db,
  input: { companyId: string; transfer: TransferBooksState; recordedById?: string | null },
): Promise<void> {
  const { transfer, companyId } = input;
  const lines = planTransferJournal(transfer); // refuses a Transfer without a "from" account
  await assertBooksOpenFor(tx, companyId, transfer.depositedAt, "The Transfer date");
  await postCashAndBank(tx, {
    companyId,
    entries: planTransferEntries(transfer),
    description: `Transfer ${transfer.referenceNumber ?? transfer.id}`,
    referenceType: CASH_AND_BANK_REFERENCE.TRANSFER,
    referenceId: transfer.id,
    requireActive: true,
  });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: transfer.depositedAt,
      source: { type: JOURNAL_SOURCE.TRANSFER, id: transfer.id },
      memo: `Transfer${transfer.referenceNumber ? ` ${transfer.referenceNumber}` : ""}`,
      lines,
      createdById: input.recordedById,
    });
  }
}

/**
 * Delete (undo) a Transfer: reverse what it moved on both accounts and its Journal Entry.
 *
 * #211: the Transfer is claimed FIRST, inside the transaction - a conditional retire (`isDeleted: false` ->
 * `true`) whose count says whether this call is the one that undoes it. The caller's live read runs outside the
 * transaction, and a retried transaction reuses it, so two DELETEs of one Transfer at once both passed it and both
 * reversed the accounts. Now the second one's claim waits on the first's row (PostgreSQL) or conflicts with it
 * (MongoDB), is re-run, finds the Transfer retired and changes nothing: `false`, which the controller answers as
 * the sequential second DELETE is answered (404).
 */
export async function undoTransfer(
  tx: Db,
  input: { companyId: string; transfer: TransferBooksState; recordedById?: string | null; now?: Date },
): Promise<boolean> {
  const { transfer, companyId } = input;
  const claimed = await tx.bankDeposit.updateMany({
    where: { id: transfer.id, companyId, isDeleted: false },
    data: { isDeleted: true },
  });
  if (claimed.count === 0) return false;
  await assertBooksOpenFor(tx, companyId, transfer.depositedAt, "This Transfer");
  const posted = await tx.accountTransaction.findMany({
    where: { companyId, referenceType: CASH_AND_BANK_REFERENCE.TRANSFER, referenceId: transfer.id },
    select: { accountId: true, type: true, amount: true },
  });
  await postCashAndBank(tx, {
    companyId,
    entries: reverseEntries(posted),
    description: `Transfer deleted ${transfer.referenceNumber ?? transfer.id}`,
    referenceType: CASH_AND_BANK_REFERENCE.TRANSFER_REVERSAL,
    referenceId: transfer.id,
  });
  await reverseJournalEntry(tx, {
    companyId,
    source: { type: JOURNAL_SOURCE.TRANSFER, id: transfer.id },
    reason: "Transfer deleted",
    createdById: input.recordedById,
    now: input.now,
  });
  return true;
}
