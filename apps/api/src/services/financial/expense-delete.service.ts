import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { OWNER_CHARGE_EXPENSE_REFERENCE } from "@/services/owner-charge.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { CASH_AND_BANK_REFERENCE } from "./cash-and-bank-rules";

/**
 * Deleting an Expense for good — only when that leaves the books exactly as
 * they are: it was cancelled (its money, Owner Charge and Journal Entry were
 * already undone), or it never moved anything (an old Expense with no Cash &
 * Bank Account). Anything still in the books must be cancelled first.
 *
 * Only the Expense row goes. What the books already recorded — a Journal Entry
 * and its Reversal, a Cash & Bank movement and its return — stays, netting to
 * zero, so Cash & Bank statements and the audit trail keep their history.
 */

type Db = Prisma.TransactionClient;

export class ExpenseDeleteError extends Error {
  readonly statusCode = 409;
}

/** Why an Expense cannot be deleted for good, or null when it can (pure). */
export function expenseDeleteBlocker(state: {
  cancelled: boolean;
  activeJournalEntries: number;
  cashStillOut: number;
  activeOwnerCharges: number;
}): string | null {
  const inBooks = state.activeJournalEntries > 0 || Math.round(state.cashStillOut * 100) !== 0 || state.activeOwnerCharges > 0;
  if (!inBooks) return null;
  return state.cancelled
    ? "This expense still has money in the books. Contact support: its cancellation did not complete."
    : "This expense is in the books. Cancel it first (its money goes back to its Cash & Bank Account), then delete it.";
}

export async function deleteExpensePermanently(tx: Db, input: { companyId: string; expenseId: string }) {
  const expense = await tx.expense.findFirst({ where: { id: input.expenseId, companyId: input.companyId } });
  if (!expense) throw Object.assign(new ExpenseDeleteError("Expense not found"), { statusCode: 404 });

  const [entries, cash, charges] = await Promise.all([
    tx.journalEntry.findMany({ where: { companyId: input.companyId, sourceType: JOURNAL_SOURCE.EXPENSE, sourceId: expense.id } }),
    tx.accountTransaction.findMany({
      where: { companyId: input.companyId, referenceType: CASH_AND_BANK_REFERENCE.EXPENSE, referenceId: expense.id },
    }),
    tx.ownerLedgerTransaction.count({
      where: {
        companyId: input.companyId,
        type: OwnerLedgerType.OWNER_CHARGE,
        referenceType: OWNER_CHARGE_EXPENSE_REFERENCE,
        referenceId: expense.id,
        isDeleted: false,
      },
    }),
  ]);
  const blocker = expenseDeleteBlocker({
    cancelled: !!expense.cancelledAt,
    activeJournalEntries: entries.filter((e) => !e.reversedAt && !e.reversalOfId).length,
    // DEBIT = money out of the account, CREDIT = back in.
    cashStillOut: cash.reduce((s, t) => s + (t.type === "DEBIT" ? t.amount : -t.amount), 0),
    activeOwnerCharges: charges,
  });
  if (blocker) throw new ExpenseDeleteError(blocker);

  await tx.expense.delete({ where: { id: expense.id } });
  return { id: expense.id, title: expense.title };
}
