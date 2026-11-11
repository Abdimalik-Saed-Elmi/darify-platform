import type { Prisma } from "@prisma/client";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import { cashTransactionsByReference } from "@/services/books/cash-transactions";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import { registerHrSubledger, type HrSubledger } from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE, planAdvanceDisbursementJournal, planSalaryPaymentJournal } from "@/services/books/posting-plans";

/**
 * What the hr area tells the books (P2-1 slice 3): outstanding salary
 * advances for the Opening Balances, and which salary payments and advances
 * are waiting for a Journal Entry. Every read here was a read the books made
 * themselves before the inversion, moved line for line.
 */

type Db = Prisma.TransactionClient;

export const hrSubledger: HrSubledger = {
  async outstandingSalaryAdvances(db, companyId) {
    return db.salaryAdvance.findMany({
      where: { companyId, isDeleted: false, status: { in: ["APPROVED", "PAID"] }, remainingBalance: { gt: 0 } },
      select: { id: true, employeeId: true, remainingBalance: true, requestDate: true },
    });
  },
  // The Opening Balances' staff names (was the books' `namesOf(db, "employee", ...)`, P2-1 slice 5).
  async employeeNames(db, employeeIds) {
    const unique = [...new Set(employeeIds.filter(Boolean))];
    if (!unique.length) return new Map<string, string>();
    const rows = await db.employee.findMany({ where: { id: { in: unique } } });
    return new Map(rows.map((r) => [r.id, String(r.fullName)]));
  },
};

/** Paid salary lines and disbursed advances waiting for their entry (an advance is dated by its cash movement). */
async function listWaitingPayroll(db: Db, companyId: string): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];
  for (const line of await db.payrollLine.findMany({ where: { status: "PAID", payroll: { companyId } } })) {
    if (!line.accountId || !line.paidAt) continue;
    const accountId = line.accountId;
    out.push({
      kind: "PAYROLL_LINE",
      source: { type: JOURNAL_SOURCE.PAYROLL_LINE, id: line.id },
      date: line.paidAt,
      memo: "Salary",
      lines: async () => planSalaryPaymentJournal({ netAmount: line.netSalary, accountId }),
    });
  }
  const advanceCash = await cashTransactionsByReference(db, companyId, CASH_AND_BANK_REFERENCE.SALARY_ADVANCE);
  for (const a of await db.salaryAdvance.findMany({ where: { companyId, isDeleted: false } })) {
    const cash = advanceCash.get(a.id);
    if (!cash || cash.type !== "DEBIT") continue; // legacy advance with no money out
    out.push({
      kind: "SALARY_ADVANCE",
      source: { type: JOURNAL_SOURCE.SALARY_ADVANCE, id: a.id },
      date: cash.createdAt,
      memo: "Salary advance",
      lines: async () => planAdvanceDisbursementJournal({ amount: a.amount, accountId: a.accountId }),
    });
  }
  return out;
}

/** A salary line's (or its advance recovery's) Payroll, for the accounting screens' "View" link (P2-1 slice 7a). */
async function describeHrSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  const lineIds = refs.map((r) => r.id);
  const payrollLines = lineIds.length
    ? await db.payrollLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, payrollId: true } })
    : [];
  const payrollOf = new Map(payrollLines.map((l) => [l.id, l.payrollId] as [string, string]));
  const out = new Map<string, SourceDescription>();
  for (const ref of refs) {
    const payrollId = payrollOf.get(ref.id);
    if (payrollId) out.set(sourceKey(ref), { parentId: payrollId });
  }
  return out;
}

/** Plug the hr area into the books' ports. Idempotent. */
export function registerHrBooksPorts(): void {
  registerHrSubledger(hrSubledger);
  registerSourceDescriber({ area: "hr", types: [JOURNAL_SOURCE.PAYROLL_LINE, JOURNAL_SOURCE.ADVANCE_RECOVERY], describe: describeHrSources });
  registerCatchUpProvider({
    area: "hr",
    kinds: ["PAYROLL_LINE", "SALARY_ADVANCE"],
    sequence: CATCH_UP_SEQUENCE.PAYROLL,
    listWaiting: (db, companyId) => listWaitingPayroll(db, companyId),
  });
}
