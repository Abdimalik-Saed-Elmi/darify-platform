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
  planAdvanceRecoveryJournal,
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
    // `!a.recoveredAt` and not `=== null`: on a row written before the field existed it is ABSENT,
    // which reads as undefined, and a strict null comparison missed every one of them. The test for
    // the second path caught it immediately, which is the argument for running the whole suite.
    if (debit && !credit && a.isDeleted && !a.recoveredAt) {
      /*
       * Cancelling overwrites the status with CANCELLED, so the shape is what identifies this:
       * cancelled, money went out, nothing came back - reachable only through a recovery that took
       * the balance to nil, because an advance is created with its balance equal to its amount.
       *
       * AND ONLY WHEN THE RECOVERY WAS NOT RECORDED. This warning used to fire unconditionally and
       * told the admin "the recovery has no Journal Entry yet" in the same run output that now posts
       * one - the fifth path gave the recovery a kind, and this sentence was written when it had
       * none. Caught by the review; the same stale-warning fault as commit 80316cd.
       */
      warn(
        `A Salary advance of ${a.amount} was paid out and then cancelled with nothing to return, so it had already been recovered through payroll - before the recovery was recorded against it. Its payment out is posted; the recovery is not, so the Opening Balances will show the difference under Salary Advances.`,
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
  /*
   * ADVANCES RECOVERED THROUGH PAYROLL (the owner, 18 November 2026, the fifth of the five paths).
   *
   * Grouped by the payroll line that recovered them, because that is the journal source and because
   * one line recovers every outstanding advance for the employee at once. The figures and the day
   * come from what the recovery now writes down - `recoveredAmount` and `recoveredAt` - and not from
   * an inference about `remainingBalance`.
   *
   * Not filtered by `isDeleted`: an advance recovered and then cancelled still had its recovery, and
   * deleting the record does not undo it. Three paths of this run have now needed that sentence.
   */
  const recovered = await db.salaryAdvance.findMany({
    where: { companyId, recoveredByPayrollLineId: { not: null }, recoveredAt: { not: null } },
    select: { recoveredByPayrollLineId: true, recoveredAmount: true, recoveredAt: true },
  });
  const byLine = new Map<string, { raw: number; at: Date }>();
  for (const a of recovered) {
    const lineId = a.recoveredByPayrollLineId as string;
    const at = a.recoveredAt as Date;
    const got = byLine.get(lineId);
    byLine.set(lineId, {
      /*
       * ACCUMULATED RAW AND ROUNDED ONCE, because the live path rounds once on the total. Rounding
       * pairwise inside the accumulation is a DIFFERENT FUNCTION: two advances of 10.005 give 20.01
       * live and gave 20.02 here, and the advance schema has no two-decimal constraint, so it is
       * reachable through the route. The two paths must compute the same cents (the review of this
       * change; the failure ADR-010 predicts for a Float money field).
       */
      raw: (got?.raw ?? 0) + (a.recoveredAmount ?? 0),
      /*
       * The earliest. UNREACHABLE TODAY and said so rather than left implied: one `recoveredAt` is
       * written per call, one call per line, and a second call for the same line finds nothing
       * outstanding. If it ever became reachable, the earliest is right - a date that exists beats
       * no entry.
       */
      at: got && got.at.getTime() <= at.getTime() ? got.at : at,
    });
  }
  for (const [payrollLineId, { raw, at }] of byLine) {
    const amount = Math.round(raw * 100) / 100;
    out.push({
      kind: "ADVANCE_RECOVERY",
      source: { type: JOURNAL_SOURCE.ADVANCE_RECOVERY, id: payrollLineId },
      date: at,
      memo: "Salary advance recovered in payroll",
      lines: async () => planAdvanceRecoveryJournal({ amount }),
    });
  }
  /*
   * AND THE ONES RECOVERED BEFORE THESE FIELDS EXISTED, with the honest reason (the review of this
   * change). I first wrote that their day could not be known. It can: the Payslip the payroll route
   * writes in the same transaction carries `createdAt` and a unique `payrollLineId`. What cannot be
   * worked out is WHICH advances a given line recovered, once an employee has more than one payslip
   * carrying a deduction - and posting the wrong advance against the wrong line is worse than
   * posting neither. So they are named, and the reason named with them.
   *
   * Two shapes, because cancelling OVERWRITES the status: REPAID with no recovery recorded, and
   * CANCELLED whose balance is nil - `cancelSalaryAdvance` writes only `isDeleted` and `status`, so
   * an advance cancelled without being recovered keeps a positive balance and is not this.
   */
  const unrecorded = await db.salaryAdvance.count({
    where: {
      companyId,
      recoveredAt: null,
      OR: [{ status: "REPAID" }, { status: "CANCELLED", remainingBalance: 0 }],
    },
  });
  if (unrecorded > 0) {
    warn(
      `${unrecorded} Salary advance(s) were recovered through payroll before the recovery was recorded against them, so which payroll line recovered which advance cannot be told apart; they are not posted. Check them on the Advances page.`,
    );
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
    kinds: ["PAYROLL_LINE", "SALARY_ADVANCE", "SALARY_ADVANCE_CANCEL", "ADVANCE_RECOVERY"],
    sequence: CATCH_UP_SEQUENCE.PAYROLL,
    listWaiting: (db, companyId, start, warn) => listWaitingPayroll(db, companyId, start, warn),
  });
}
