import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { assertBooksOpenFor, reverseJournalEntry, syncJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE, planExpenseJournal } from "@/services/books/posting-plans";
import { OWNER_CHARGE_EXPENSE_REFERENCE, syncExpenseOwnerCharge } from "@/services/owner-charge.service";
import { postCashAndBank } from "./cash-and-bank-posting.service";
import {
  bankOverBalanceMessage,
  CASH_AND_BANK_REFERENCE,
  CashAndBankRuleError,
  expenseOverBalanceRule,
  isBelowZero,
  overBalanceRefusalMessage,
  planExpenseAccountEntries,
  type MoneyOutState,
} from "./cash-and-bank-rules";
import type { PostedCashAndBankEntry } from "./cash-and-bank-posting.service";

/**
 * An Expense's money: Cash & Bank, the Owner Charge on the Owner Ledger and
 * the Journal Entry, kept in step with the record in one transaction (ticket
 * 11). Moved from the books' `event-postings.service` by P2-1 slice 2: the
 * Expense and the Owner Ledger are pm's records, so pm owns this path and the
 * books only post what it hands them.
 *
 * Runs inside the caller's `withCashAndBankTransaction`, after (or around)
 * the Expense write, so all of it commits or none does.
 */

type Db = Prisma.TransactionClient;

/** The day an Expense's money was spent (null on old rows → createdAt). pm's date rule; the catch-up's Expense scan reads it here too (P2-1 slice 5, moved from the books' event-postings). */
export const expenseDateOf = (e: { expenseDate: Date | null; createdAt: Date }) => e.expenseDate ?? e.createdAt;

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

// ----- expense over the balance (owner rulings, 21 Dec 2026) -----
/** The answer's `warning` when an Expense took an account that warns (a bank, or a legacy kind) below zero. */
export type ExpenseOverBalanceWarning = {
  code: "ACCOUNT_BELOW_ZERO";
  message: string;
  accountId: string;
  accountName: string;
  /** The account's balance after this Expense. */
  balance: number;
};

/**
 * The rule, judged on what `postCashAndBank` wrote: each account this Expense took money from, at its balance after
 * the atomic increment. That increment is the lock: on PostgreSQL the second of two transactions writing the account
 * row waits for the first and is re-run (40001, `withCashAndBankTransaction`); on MongoDB it is aborted and re-run
 * (write conflict). So the balance judged here is the account's at the moment of posting, never one read before.
 * A CASH or MOBILE_MONEY account below zero throws (400), and the whole transaction rolls back; a BANK account (or a
 * legacy kind) gives a warning. Only money taken out is judged: an edit that posts nothing (a new title) passes, even on
 * an account already below zero. `sameAccountEdit`: the Expense stayed on its account, so what was taken is the increase.
 */
async function judgeOverBalance(
  tx: Db,
  companyId: string,
  posted: PostedCashAndBankEntry[],
  sameAccountEdit: boolean,
): Promise<ExpenseOverBalanceWarning | null> {
  let warning: ExpenseOverBalanceWarning | null = null;
  for (const entry of posted) {
    if (entry.type !== "DEBIT" || !isBelowZero(entry.balanceAfter)) continue;
    const account = await tx.account.findFirstOrThrow({
      where: { id: entry.accountId, companyId },
      select: { id: true, name: true, type: true },
    });
    if (expenseOverBalanceRule(account.type) === "REFUSE") {
      throw new CashAndBankRuleError(
        overBalanceRefusalMessage({
          accountName: account.name,
          accountType: account.type,
          balanceAfter: entry.balanceAfter,
          taken: entry.amount,
          change: sameAccountEdit ? "INCREASE" : "EXPENSE",
        }),
      );
    }
    const balance = Math.round(entry.balanceAfter * 100) / 100;
    warning = { code: "ACCOUNT_BELOW_ZERO", message: bankOverBalanceMessage(account.name, balance), accountId: account.id, accountName: account.name, balance };
  }
  return warning;
}
// ----- end expense over the balance -----

/**
 * Bring Cash & Bank, the Owner Ledger and the books in line with an Expense
 * that was created (`before: null`), changed, or deleted (`after: null`).
 * Expenses dated before the Books Start Date are locked (they are part of the
 * Opening Balances).
 *
 * Money taken from a CASH or MOBILE_MONEY account beyond what it holds is refused (CashAndBankRuleError, a 400); from a
 * BANK account (or a legacy kind) it is allowed and returned as `warning` (owner rulings, 21 Dec 2026). The check is here, not in a route,
 * so every caller of this service meets it.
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
): Promise<{ warning: ExpenseOverBalanceWarning | null }> {
  const { companyId, before, after } = input;
  if (expenseMoneyChanged(before, after)) {
    if (before) await assertBooksOpenFor(tx, companyId, expenseDateOf(before), "This Expense");
    if (after) await assertBooksOpenFor(tx, companyId, expenseDateOf(after), "The expense date");
  }

  const money = (e: ExpenseBooksState | null): MoneyOutState | null =>
    e ? { accountId: e.accountId, amount: e.amount } : null;
  const title = (after ?? before)?.title ?? "";
  const posted = await postCashAndBank(tx, {
    companyId,
    entries: planExpenseAccountEntries(money(before), money(after)),
    description: !before ? `Expense: ${title}` : after ? `Expense updated: ${title}` : `Expense cancelled: ${title}`,
    referenceType: CASH_AND_BANK_REFERENCE.EXPENSE,
    referenceId: input.expenseId,
  });
  const sameAccountEdit = !!before && !!after && !!before.accountId && before.accountId === after.accountId;
  const warning = await judgeOverBalance(tx, companyId, posted, sameAccountEdit);

  await syncExpenseOwnerCharge(tx, {
    companyId,
    expenseId: input.expenseId,
    expense: after
      ? { title: after.title, amount: after.amount, unitId: after.unitId, isOwnerChargeable: after.isOwnerChargeable, date: expenseDateOf(after) }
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
    return { warning };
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
  return { warning };
}
