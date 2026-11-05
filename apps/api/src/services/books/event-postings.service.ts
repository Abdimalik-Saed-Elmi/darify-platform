import { OwnerLedgerType, SalaryAdvanceStatus, type Prisma } from "@prisma/client";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planAdvanceCancellationEntries,
  planAdvanceDisbursementEntries,
  planExpenseAccountEntries,
  planSalaryPaymentEntries,
  planTransferEntries,
  reverseEntries,
  type MoneyOutState,
} from "@/services/financial/cash-and-bank-rules";
import {
  OWNER_CHARGE_EXPENSE_REFERENCE,
  syncExpenseOwnerCharge,
} from "@/services/owner-charge.service";
import {
  assertBooksOpenFor,
  ensureCashAndBankLedgerAccount,
  getBooksStartDate,
  postJournalEntry,
  reverseJournalEntry,
  syncJournalEntry,
} from "./books.service";
import { catchUpCashOpeningAfterOpening } from "./opening-catch-up.service";
import {
  JOURNAL_SOURCE,
  planAdvanceCancellationJournal,
  planAdvanceDisbursementJournal,
  planAdvanceRecoveryJournal,
  planCashAndBankOpeningJournal,
  planExpenseJournal,
  planSalaryPaymentJournal,
  planTransferJournal,
} from "./posting-plans";

/**
 * Record + Cash & Bank + Journal Entry, together, for the events ticket 11
 * wires into the books. Each runs inside the caller's
 * `withCashAndBankTransaction`, after (or around) the business record write, so
 * all three commit or none do.
 *
 * Why explicit calls rather than the `onCashAndBankPosted` hook: the hook only
 * sees the cash side, not the other Ledger Account (an Expense's category, an
 * Owner Charge, Salary Advances), and some events post with no cash at all
 * (advance recovery, a credit-only Shop void). One call per event keeps the
 * mapping in one readable place and cannot double-post.
 */

type Db = Prisma.TransactionClient;

// ---------------------------------------------------------------- Expense

/** What of an Expense the books need. */
export type ExpenseBooksState = {
  id: string;
  title: string;
  amount: number;
  accountId: string | null;
  categoryId: string;
  /** The day the money was spent (null on old rows → createdAt). */
  expenseDate: Date | null;
  createdAt: Date;
  buildingId: string | null;
  unitId: string | null;
  isOwnerChargeable: boolean;
};

export const expenseDateOf = (e: { expenseDate: Date | null; createdAt: Date }) =>
  e.expenseDate ?? e.createdAt;

/** Does going from `before` to `after` touch money or the books (not just the title or notes)? */
export function expenseMoneyChanged(
  before: ExpenseBooksState | null,
  after: ExpenseBooksState | null,
): boolean {
  if (!before || !after) return true;
  return (
    Math.round(before.amount * 100) !== Math.round(after.amount * 100) ||
    before.accountId !== after.accountId ||
    before.categoryId !== after.categoryId ||
    expenseDateOf(before).getTime() !== expenseDateOf(after).getTime() ||
    before.buildingId !== after.buildingId ||
    before.unitId !== after.unitId ||
    before.isOwnerChargeable !== after.isOwnerChargeable
  );
}

/**
 * Bring Cash & Bank, the Owner Ledger and the books in line with an Expense
 * that was created (`before: null`), changed, or deleted (`after: null`).
 * Expenses dated before the Books Start Date are locked (they are part of the
 * Opening Balances).
 */
export async function syncExpenseMoney(
  tx: Db,
  input: {
    companyId: string;
    expenseId: string;
    before: ExpenseBooksState | null;
    after: ExpenseBooksState | null;
    recordedById?: string | null;
    /** Why it was cancelled (after: null), kept on the Reversal. */
    reason?: string | null;
    now?: Date;
  },
): Promise<void> {
  const { companyId, before, after } = input;
  if (expenseMoneyChanged(before, after)) {
    if (before) await assertBooksOpenFor(tx, companyId, expenseDateOf(before), "This Expense");
    if (after) await assertBooksOpenFor(tx, companyId, expenseDateOf(after), "The expense date");
  }

  const money = (e: ExpenseBooksState | null): MoneyOutState | null =>
    e ? { accountId: e.accountId, amount: e.amount } : null;
  const title = (after ?? before)?.title ?? "";
  await postCashAndBank(tx, {
    companyId,
    entries: planExpenseAccountEntries(money(before), money(after)),
    description: !before ? `Expense: ${title}` : after ? `Expense updated: ${title}` : `Expense cancelled: ${title}`,
    referenceType: CASH_AND_BANK_REFERENCE.EXPENSE,
    referenceId: input.expenseId,
  });

  await syncExpenseOwnerCharge(tx, {
    companyId,
    expenseId: input.expenseId,
    expense: after
      ? { title: after.title, amount: after.amount, unitId: after.unitId, isOwnerChargeable: after.isOwnerChargeable }
      : null,
    recordedById: input.recordedById,
  });

  const charge = after
    ? await tx.ownerLedgerTransaction.findFirst({
        where: {
          companyId,
          type: OwnerLedgerType.OWNER_CHARGE,
          referenceType: OWNER_CHARGE_EXPENSE_REFERENCE,
          referenceId: input.expenseId,
          isDeleted: false,
        },
        select: { ownerId: true },
      })
    : null;

  if (!after) {
    await reverseJournalEntry(tx, {
      companyId,
      source: { type: JOURNAL_SOURCE.EXPENSE, id: input.expenseId },
      reason: input.reason ?? "Expense cancelled",
      createdById: input.recordedById,
      now: input.now,
    });
    return;
  }
  await syncJournalEntry(tx, {
    companyId,
    date: after ? expenseDateOf(after) : input.now ?? new Date(),
    source: { type: JOURNAL_SOURCE.EXPENSE, id: input.expenseId },
    memo: `Expense: ${title}`,
    lines: after
      ? planExpenseJournal({
          amount: after.amount,
          expenseCategoryId: after.categoryId,
          accountId: after.accountId,
          buildingId: after.buildingId,
          unitId: after.unitId,
          chargedOwnerId: charge?.ownerId ?? null,
        })
      : null,
    createdById: input.recordedById,
    now: input.now,
  });
}

// ---------------------------------------------------------------- Payroll

/** Pay a processed payroll line: mark it PAID, take the net pay out, post Salaries. */
export async function paySalaryLine(
  tx: Db,
  input: {
    companyId: string;
    lineId: string;
    accountId: string;
    netAmount: number;
    staffName: string;
    paidAt?: Date;
    recordedById?: string | null;
  },
): Promise<void> {
  const paidAt = input.paidAt ?? new Date();
  await tx.payrollLine.update({
    where: { id: input.lineId },
    data: { status: "PAID", paidAt, accountId: input.accountId },
  });
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planSalaryPaymentEntries({ accountId: input.accountId, netAmount: input.netAmount }),
    description: `Salary payment: ${input.staffName}`,
    referenceType: CASH_AND_BANK_REFERENCE.PAYROLL_LINE,
    referenceId: input.lineId,
    requireActive: true,
    requireFunds: true,
  });
  const lines = planSalaryPaymentJournal({ netAmount: input.netAmount, accountId: input.accountId });
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: paidAt,
      source: { type: JOURNAL_SOURCE.PAYROLL_LINE, id: input.lineId },
      memo: `Salary: ${input.staffName}`,
      lines,
      createdById: input.recordedById,
    });
  }
}

/**
 * Processing a payroll line recovers the staff member's outstanding lump-sum
 * salary advances: they are marked REPAID and their remaining balance moves
 * from Salary Advances to Salaries. Returns the amount recovered.
 */
export async function recoverSalaryAdvances(
  tx: Db,
  input: {
    companyId: string;
    employeeId: string;
    payrollLineId: string;
    staffName?: string;
    date?: Date;
    recordedById?: string | null;
  },
): Promise<number> {
  const advances = await tx.salaryAdvance.findMany({
    where: {
      companyId: input.companyId,
      employeeId: input.employeeId,
      isDeleted: false,
      repaymentType: "LUMP_SUM",
      status: { in: [SalaryAdvanceStatus.APPROVED, SalaryAdvanceStatus.PAID] },
      remainingBalance: { gt: 0 },
    },
    select: { id: true, remainingBalance: true },
  });
  if (advances.length === 0) return 0;
  await tx.salaryAdvance.updateMany({
    where: { id: { in: advances.map((a) => a.id) } },
    data: { remainingBalance: 0, status: SalaryAdvanceStatus.REPAID },
  });
  const amount = Math.round(advances.reduce((s, a) => s + a.remainingBalance, 0) * 100) / 100;
  const lines = planAdvanceRecoveryJournal({ amount });
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.date ?? new Date(),
      source: { type: JOURNAL_SOURCE.ADVANCE_RECOVERY, id: input.payrollLineId },
      memo: `Salary advance recovered in payroll${input.staffName ? `: ${input.staffName}` : ""}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return amount;
}

/** Pay out a salary advance just created: cash out (refused if it cannot cover it) and Salary Advances up. */
export async function disburseSalaryAdvance(
  tx: Db,
  input: {
    companyId: string;
    advance: { id: string; accountId: string; amount: number };
    staffName: string;
    date?: Date;
    recordedById?: string | null;
  },
): Promise<void> {
  const { advance } = input;
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planAdvanceDisbursementEntries({ accountId: advance.accountId, amount: advance.amount }),
    description: `Salary advance: ${input.staffName}`,
    referenceType: CASH_AND_BANK_REFERENCE.SALARY_ADVANCE,
    referenceId: advance.id,
    requireActive: true,
    requireFunds: true,
  });
  const lines = planAdvanceDisbursementJournal({ amount: advance.amount, accountId: advance.accountId });
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      date: input.date ?? new Date(),
      source: { type: JOURNAL_SOURCE.SALARY_ADVANCE, id: advance.id },
      memo: `Salary advance: ${input.staffName}`,
      lines,
      createdById: input.recordedById,
    });
  }
}

/** Cancel a salary advance: its unrecovered, actually-paid part comes back to cash; marked CANCELLED. */
export async function cancelSalaryAdvance(
  tx: Db,
  input: {
    companyId: string;
    advance: { id: string; accountId: string; remainingBalance: number };
    date?: Date;
    recordedById?: string | null;
  },
): Promise<void> {
  const { advance, companyId } = input;
  // Legacy advances were recorded without an AccountTransaction: nothing to give back.
  const disbursed = await tx.accountTransaction.aggregate({
    where: {
      companyId,
      referenceType: CASH_AND_BANK_REFERENCE.SALARY_ADVANCE,
      referenceId: advance.id,
      type: "DEBIT",
    },
    _sum: { amount: true },
  });
  const entries = planAdvanceCancellationEntries({
    accountId: advance.accountId,
    remainingBalance: advance.remainingBalance,
    disbursedAmount: disbursed._sum?.amount ?? 0,
  });
  await postCashAndBank(tx, {
    companyId,
    entries,
    description: "Salary advance cancelled",
    referenceType: CASH_AND_BANK_REFERENCE.SALARY_ADVANCE,
    referenceId: advance.id,
  });
  await tx.salaryAdvance.update({
    where: { id: advance.id },
    data: { isDeleted: true, status: SalaryAdvanceStatus.CANCELLED },
  });
  const returned = entries.reduce((s, e) => s + e.amount, 0);
  const lines = planAdvanceCancellationJournal({ amountReturned: returned, accountId: advance.accountId });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: input.date ?? new Date(),
      source: { type: JOURNAL_SOURCE.SALARY_ADVANCE_CANCEL, id: advance.id },
      memo: "Salary advance cancelled",
      lines,
      createdById: input.recordedById,
    });
  }
}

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

/** Delete (undo) a Transfer: reverse what it moved on both accounts and its Journal Entry. */
export async function undoTransfer(
  tx: Db,
  input: { companyId: string; transfer: TransferBooksState; recordedById?: string | null; now?: Date },
): Promise<void> {
  const { transfer, companyId } = input;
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
  await tx.bankDeposit.update({ where: { id: transfer.id }, data: { isDeleted: true } });
}
