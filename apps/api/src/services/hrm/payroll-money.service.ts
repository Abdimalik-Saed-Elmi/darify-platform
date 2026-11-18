import { SalaryAdvanceStatus, type Prisma } from "@prisma/client";
import { assertBooksOpenFor, postJournalEntry } from "@/services/books/books.service";
import {
  JOURNAL_SOURCE,
  planAdvanceCancellationJournal,
  planAdvanceDisbursementJournal,
  planAdvanceRecoveryJournal,
  planSalaryPaymentJournal,
} from "@/services/books/posting-plans";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planAdvanceCancellationEntries,
  planAdvanceDisbursementEntries,
  planSalaryPaymentEntries,
} from "@/services/financial/cash-and-bank-rules";

/**
 * Payroll money: a salary line paid, a salary advance paid out, recovered in
 * payroll, or cancelled. Record + Cash & Bank + Journal Entry together, inside
 * the caller's `withCashAndBankTransaction`, so all three commit or none do
 * (ticket 11). Moved from the books' `event-postings.service` by P2-1 slice 2:
 * the PayrollLine and SalaryAdvance writes are hr's, so hr makes them, in the
 * same transaction as the posting (P2-1 criterion 7).
 */

type Db = Prisma.TransactionClient;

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
  const recoveredAt = input.date ?? new Date();
  /*
   * THE RECOVERY WRITES ITSELF DOWN (the owner, 18 November 2026, the fifth of the five paths).
   *
   * Each advance carries the day, the figure that came back, and the payroll line that took it -
   * written per advance rather than as one total, because the recovery is a fact about each advance
   * and a sum can be derived from facts while facts cannot be derived from a sum.
   *
   * WHAT THIS IS NOT. I first justified it with "a recovery left no durable trace". That was false
   * and the review caught it: the Payslip this route writes in the SAME transaction, twenty-five
   * lines above the call, carries `createdAt`, `advanceDeduction` and a unique `payrollLineId`. The
   * day, a figure and the attribution were all obtainable. What these fields add is the amount
   * ACTUALLY recovered - the payslip's is the PLANNED deduction, computed when the line was drafted,
   * which differs whenever an advance is raised or cancelled in between - and a record that does not
   * have to be inferred by joining another table.
   *
   * AND THE BOOKS ARE ASSERTED FIRST, which is the fault path 4's review refused to land. The post
   * below is not `strict` and its result is discarded, so a recovery dated before the Books Start
   * Date is SKIPPED in silence while the advance is zeroed and marked REPAID - and the catch-up
   * cannot take it either, because it filters on the same date. Proven reachable through the real
   * route: `planBooksStartDate` allows a start date one day ahead, and processing a line in that
   * window posted nothing and said nothing.
   *
   * `assertBooksOpenFor` and NOT `strict`: it is a no-op when there is no Books Start Date at all,
   * which is the case the whole of this path exists to protect - a company in its first week must
   * still be able to run its payroll. The only state it refuses is one where the start date is still
   * editable, so there is a real action to name.
   */
  await assertBooksOpenFor(
    tx,
    input.companyId,
    recoveredAt,
    "This salary advance recovery",
    "Move the System Start Date to today or earlier on Accounting \u2192 System Start, then process the payroll again.",
  );
  for (const a of advances) {
    await tx.salaryAdvance.update({
      where: { id: a.id },
      data: {
        remainingBalance: 0,
        status: SalaryAdvanceStatus.REPAID,
        recoveredAt,
        recoveredAmount: a.remainingBalance,
        recoveredByPayrollLineId: input.payrollLineId,
      },
    });
  }
  const amount = Math.round(advances.reduce((s, a) => s + a.remainingBalance, 0) * 100) / 100;
  const lines = planAdvanceRecoveryJournal({ amount });
  if (lines) {
    await postJournalEntry(tx, {
      companyId: input.companyId,
      /*
       * THE INSTANT THE ROWS RECORDED, not a second reading of the wall clock after N round trips.
       * The row is meant to be the evidence for this entry; with two readings they differed by a
       * millisecond in a local run and on a slow connection can land on different days.
       *
       * NOT PROVED BY A PLANTED FAILURE, and said so rather than implied: restoring the second
       * reading leaves every case green, because in a fast run the two readings fall in the same
       * millisecond. This is right on reasoning, not on a test.
       */
      date: recoveredAt,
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
