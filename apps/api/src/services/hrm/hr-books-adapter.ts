import type { Prisma } from "@prisma/client";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import { cashMovementsByReference } from "@/services/books/cash-transactions";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import { registerHrSubledger, type HrSubledger } from "@/services/books/ports/subledger-port";
import {
  JOURNAL_SOURCE,
  planAdvanceCancellationJournal,
  planAdvanceDisbursementJournal,
  planSalaryPaymentJournal,
} from "@/services/books/posting-plans";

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

/**
 * Paid salary lines and disbursed advances waiting for their entry (an advance is dated by its cash
 * movement).
 *
 * `start` and `warn` ARE THE PORT'S, and this function used to drop them (found by the review of 18
 * November 2026). The pm provider five files away warns, by name, on the very shapes this one was
 * silent about - a movement on the wrong side of the start date, a movement whose record is gone.
 * A provider that cannot speak cannot report what it is not posting.
 */
async function listWaitingPayroll(
  db: Db,
  companyId: string,
  start: Date,
  warn: (message: string) => void,
): Promise<CatchUpCandidate[]> {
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
  /*
   * SALARY ADVANCES, BOTH LEGS, AND NOT FILTERED BY `isDeleted` (the owner, 18 November 2026, the
   * second of the five paths).
   *
   * `cancelSalaryAdvance` sets `isDeleted: true` as well as CANCELLED, so the old
   * `where: { isDeleted: false }` dropped a cancelled advance - and with it the DISBURSEMENT, money
   * that left the bank weeks earlier and still owes an entry. Deleting the record does not put the
   * cash back.
   *
   * So the cash movements are the list, and the advance rows are read for the account and the
   * amount. One reference carries both legs: the DEBIT out, and the CREDIT back when it is
   * cancelled. Each is its own kind, each dated by its own movement, so they post in the order they
   * happened.
   */
  const advanceCash = await cashMovementsByReference(db, companyId, CASH_AND_BANK_REFERENCE.SALARY_ADVANCE);
  const advanceIds = [...advanceCash.keys()];
  const advances = advanceIds.length ? await db.salaryAdvance.findMany({ where: { companyId, id: { in: advanceIds } } }) : [];
  const advanceById = new Map(advances.map((a) => [a.id, a]));
  for (const [advanceId, movements] of advanceCash) {
    const a = advanceById.get(advanceId);
    if (!a) {
      // Real money with no record to describe it. Not reachable today (nothing hard-deletes an
      // advance outside the purge script) and said out loud rather than skipped, because a silent
      // `continue` over a cash movement is the thing this whole run has been closing.
      warn(`A Salary advance cash movement has no advance record (${advanceId}); it was not posted.`);
      continue;
    }
    const debit = movements.find((m) => m.type === "DEBIT");
    const credit = movements.find((m) => m.type === "CREDIT");
    /*
     * RECOVERED THROUGH PAYROLL, THEN CANCELLED (the review of 18 November 2026, its first finding).
     *
     * `deleteAdvance` guards only `isDeleted`, so an advance already REPAID can be cancelled - and
     * then `min(remainingBalance 0, disbursed) = 0`, so no money comes back and no CREDIT movement
     * is written. The disbursement below still posts, because the cash really did leave and owes a
     * document; suppressing it to keep a screen tidy is hiding, whatever the field is called.
     *
     * But its RECOVERY has no catch-up kind yet (that is the fourth of the five paths, and it needs
     * a schema change to record the date). So Salary Advances will carry the disbursement with
     * nothing against it, and the Opening Balances will show the difference as an unnamed negative
     * line. That is worth being told before the screen shows it.
     */
    if (debit && !credit && a.isDeleted) {
      /*
       * The status to ask is NOT "REPAID": cancelling overwrites it with CANCELLED, so the recovery
       * leaves no trace on the row at all. What is left is the shape - cancelled, money went out,
       * nothing came back - and the only way to reach it is a recovery that took the balance to
       * nil first, because an advance is created with its balance equal to its amount.
       */
      warn(
        `A Salary advance of ${a.amount} was paid out and then cancelled with nothing to return, which means it had already been recovered through payroll. Its payment out is posted; the recovery has no Journal Entry yet, so the Opening Balances will show the difference under Salary Advances.`,
      );
    }
    for (const cash of movements) {
      if (cash.type === "DEBIT") {
        // The MOVEMENT's figures, not the advance row's: it is the authority on what crossed the
        // account and on which account it crossed. They are equal in every reachable state today -
        // there is no route that edits an advance's amount - and the sibling provider already reads
        // the movement, so this is one fewer place for the two to drift.
        const { accountId, amount } = cash;
        out.push({
          kind: "SALARY_ADVANCE",
          source: { type: JOURNAL_SOURCE.SALARY_ADVANCE, id: a.id },
          date: cash.createdAt,
          memo: "Salary advance",
          lines: async () => planAdvanceDisbursementJournal({ amount, accountId }),
        });
      } else {
        /*
         * THE CANCELLATION ON THE OTHER SIDE OF THE START FROM ITS DISBURSEMENT. The books then
         * credit Salary Advances with nothing debited, because the payment out is before the start
         * and belongs to the Opening Balances. The end state is right once those are confirmed, and
         * wrong until then - and the pm provider warns by name on exactly this shape, so this does.
         */
        if (debit && debit.createdAt.getTime() < start.getTime()) {
          warn(
            `A Salary advance paid out on ${debit.createdAt.toISOString().slice(0, 10)} was cancelled on ${cash.createdAt.toISOString().slice(0, 10)}, after the start. Only the cancellation is posted; the payment out belongs to the Opening Balances, so Salary Advances reads short until they are confirmed.`,
          );
        }
        // The cancellation returns only the part actually disbursed and not yet recovered, so the
        // movement is the only record of how much came back.
        const { accountId, amount } = cash;
        out.push({
          kind: "SALARY_ADVANCE_CANCEL",
          source: { type: JOURNAL_SOURCE.SALARY_ADVANCE_CANCEL, id: a.id },
          date: cash.createdAt,
          memo: "Salary advance cancelled",
          lines: async () => planAdvanceCancellationJournal({ amountReturned: amount, accountId }),
        });
      }
    }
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
    kinds: ["PAYROLL_LINE", "SALARY_ADVANCE", "SALARY_ADVANCE_CANCEL"],
    sequence: CATCH_UP_SEQUENCE.PAYROLL,
    listWaiting: (db, companyId, start, warn) => listWaitingPayroll(db, companyId, start, warn),
  });
}
