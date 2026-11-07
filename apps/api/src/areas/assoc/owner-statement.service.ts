import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyCurrency } from "@/services/company-currency";
import { NotFoundError } from "@/utils/errors";
import { assembleStatement, sortStatementEntries, type StatementEntry } from "@/utils/statement-lines";
import { allocationsAsOf, openLeviesAsOf, ownerRegisterAsOf, paymentCountsFrom } from "./owner-balances";
import { levyReopeningsOf } from "./levy-run.service";

/**
 * An association owner's statement for one period: PM's owner statement with
 * levies, payments, arrears and credit in place of rent and management charges.
 * Lines and balances come from the lifted `assembleStatement` (src/utils/statement-lines.ts),
 * debit-normal (the balance is what the owner owes) in integer minor units.
 *
 * - Opening balance: levies counted before `from` less payments before `from`.
 * - Lines: each levy (debit, on its periodStart) and each payment (credit, on
 *   paidAt), in date order, levies before payments on the same instant.
 * - Each payment line lists its LevyAllocations in `sequence` order (section D's
 *   application order, shown rather than implied), and what it left as credit.
 * - Credit from an earlier payment applied to a levy in this period is a
 *   CREDIT_APPLIED line (0 / 0: no money moves) listing those allocations.
 * - Closing balance = arrears - credit as at `to`, both listed; the statement
 *   says so and `ties` is false if the documents ever disagree with the lines.
 */

export type AssocStatementAllocation = {
  sequence: number;
  levyId: string;
  levyNumber: string;
  levyPeriodStart: string;
  amountMinor: number;
};

export type AssocStatementLine = {
  date: string;
  /** brief 9 AS (A2 E-1): PAYMENT_CANCELLED is the cancellation of an earlier payment line (a debit). */
  kind: "LEVY" | "PAYMENT" | "CREDIT_APPLIED" | "PAYMENT_CANCELLED";
  description: string;
  reference: string;
  debitMinor: number;
  creditMinor: number;
  balanceMinor: number;
  levyId?: string;
  paymentId?: string;
  dueDate?: string;
  allocations?: AssocStatementAllocation[];
  /** The part of a payment applied to no levy by `to`: owner credit. */
  unappliedMinor?: number;
};

export type AssocOwnerStatement = {
  association: { id: string; name: string };
  owner: { personId: string; name: string; email: string | null; phone: string | null };
  period: { from: string; to: string };
  currency: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  totalLeviedMinor: number;
  totalPaidMinor: number;
  lines: AssocStatementLine[];
  arrears: {
    totalMinor: number;
    levies: {
      levyId: string;
      levyNumber: string;
      periodStart: string;
      dueDate: string;
      amountMinor: number;
      paidMinor: number;
      outstandingMinor: number;
      /** brief 9 AS (R6-D-1 addition): reopened by a cancelled payment, and when (the latest). */
      reopened: boolean;
      reopenedOn: string | null;
    }[];
  };
  creditMinor: number;
  /** closing balance = arrears - credit, from the documents. */
  ties: boolean;
  generatedAt: string;
};

type Entry = StatementEntry & Omit<AssocStatementLine, "date" | "description" | "reference" | "debitMinor" | "creditMinor" | "balanceMinor">;

export async function getAssocOwnerStatement(
  input: { companyId: string; associationId: string; personId: string; from: Date; to: Date; now?: Date },
  db: Prisma.TransactionClient = prisma,
): Promise<AssocOwnerStatement> {
  const { companyId, associationId, personId, from, to } = input;
  const [association, person] = await Promise.all([
    db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true, name: true } }),
    db.person.findFirst({ where: { id: personId, companyId }, select: { id: true, name: true, email: true, phone: true } }),
  ]);
  if (!association) throw new NotFoundError("Association not found");
  if (!person) throw new NotFoundError("Owner not found");

  const [levies, payments] = await Promise.all([
    db.levy.findMany({
      where: { companyId, associationId, personId },
      select: { id: true, personId: true, levyNumber: true, amountMinor: true, periodStart: true, dueDate: true },
      orderBy: [{ periodStart: "asc" }, { levyNumber: "asc" }],
    }),
    db.levyPayment.findMany({
      where: { companyId, associationId, personId },
      // brief 9 AS (A2 E-1, E-6): a cancelled payment stops counting when it was cancelled; a replacement counts from then.
      select: { id: true, personId: true, amountMinor: true, receiptNumber: true, paidAt: true, cancelledAt: true, replacesLevyPaymentId: true },
      orderBy: [{ paidAt: "asc" }, { receiptNumber: "asc" }],
    }),
  ]);
  // Allocations of this owner's payments (to any levy), and of any payment to this owner's levies.
  const allocations = await db.levyAllocation.findMany({
    where: {
      companyId,
      OR: [{ levyPaymentId: { in: payments.map((p) => p.id) } }, { levyId: { in: levies.map((l) => l.id) } }],
    },
    select: { id: true, levyPaymentId: true, levyId: true, amountMinor: true, sequence: true },
    orderBy: [{ levyPaymentId: "asc" }, { sequence: "asc" }],
  });

  const before = new Date(from.getTime() - 1);
  const opening = ownerRegisterAsOf(levies, payments, allocations, before);
  const closing = ownerRegisterAsOf(levies, payments, allocations, to);
  const mine = (r: typeof opening) => r.owners.find((o) => o.personId === personId);
  const openingBalanceMinor = mine(opening)?.balanceMinor ?? 0;

  const inPeriod = (d: Date) => d.getTime() >= from.getTime() && d.getTime() <= to.getTime();
  const levyById = new Map(levies.map((l) => [l.id, l]));
  const counted = allocationsAsOf(levies, payments, allocations, to);

  const entries: Entry[] = [];
  for (const l of levies) {
    if (!inPeriod(l.periodStart)) continue;
    entries.push({
      date: l.periodStart,
      kind: "LEVY",
      description: `Levy ${l.periodStart.toISOString().slice(0, 7)}`,
      reference: l.levyNumber,
      debit: l.amountMinor,
      credit: 0,
      levyId: l.id,
      dueDate: l.dueDate.toISOString(),
    });
  }
  const paymentsById = new Map(payments.map((p) => [p.id, p]));
  for (const p of payments) {
    const from = paymentCountsFrom(p, paymentsById);
    // A cancellation in the period is its own debit line, dated when it was cancelled (E-1).
    if (p.cancelledAt && inPeriod(p.cancelledAt) && from.getTime() < p.cancelledAt.getTime()) {
      entries.push({
        date: p.cancelledAt,
        kind: "PAYMENT_CANCELLED",
        description: `Payment ${p.receiptNumber} cancelled`,
        reference: p.receiptNumber,
        debit: p.amountMinor,
        credit: 0,
        paymentId: p.id,
      });
    }
    if (!inPeriod(from) || (p.cancelledAt && p.cancelledAt.getTime() <= from.getTime())) continue;
    // Its allocations as they stood when it counted (a cancelled payment's rows stay, and are shown).
    const allocs = allocationsAsOf(levies, payments, allocations, p.cancelledAt && p.cancelledAt.getTime() <= to.getTime() ? new Date(p.cancelledAt.getTime() - 1) : to)
      .filter((a) => a.levyPaymentId === p.id)
      .sort((a, b) => a.sequence - b.sequence)
      .map((a) => {
        const levy = levyById.get(a.levyId);
        return {
          sequence: a.sequence,
          levyId: a.levyId,
          levyNumber: levy?.levyNumber ?? a.levyId,
          levyPeriodStart: levy?.periodStart.toISOString() ?? "",
          amountMinor: a.amountMinor,
        };
      });
    entries.push({
      date: from,
      kind: "PAYMENT",
      description: from.getTime() === p.paidAt.getTime() ? "Payment received" : `Payment received ${p.paidAt.toISOString().slice(0, 10)} (recorded as a correction)`,
      reference: p.receiptNumber,
      debit: 0,
      credit: p.amountMinor,
      paymentId: p.id,
      allocations: allocs,
      unappliedMinor: p.amountMinor - allocs.reduce((s, a) => s + a.amountMinor, 0),
    });
  }
  // Credit from an earlier payment applied to a levy in this period: no money moves, so the
  // line is 0 / 0, but the application (and its order) is shown, never implied.
  const paymentById = new Map(payments.map((p) => [p.id, p]));
  const applied = new Map<string, AssocStatementAllocation[]>();
  for (const a of counted) {
    const pay = paymentById.get(a.levyPaymentId);
    const levy = levyById.get(a.levyId);
    if (!pay || !levy || inPeriod(pay.paidAt)) continue;
    const when = new Date(Math.max(pay.paidAt.getTime(), levy.periodStart.getTime()));
    if (!inPeriod(when)) continue;
    const key = `${pay.id}|${when.getTime()}`;
    applied.set(key, [
      ...(applied.get(key) ?? []),
      { sequence: a.sequence, levyId: levy.id, levyNumber: levy.levyNumber, levyPeriodStart: levy.periodStart.toISOString(), amountMinor: a.amountMinor },
    ]);
  }
  for (const [key, allocs] of applied) {
    const [paymentId, when] = key.split("|");
    const pay = paymentById.get(paymentId)!;
    entries.push({
      date: new Date(Number(when)),
      kind: "CREDIT_APPLIED",
      description: `Credit from ${pay.receiptNumber} applied`,
      reference: pay.receiptNumber,
      debit: 0,
      credit: 0,
      paymentId,
      allocations: allocs.sort((a, b) => a.sequence - b.sequence),
    });
  }
  // Levies were pushed first, so on the same instant a levy precedes the payment against it.
  sortStatementEntries(entries);
  const statement = assembleStatement(openingBalanceMinor, entries);

  const open = openLeviesAsOf(levies, payments, allocations, to);
  const reopenings = await levyReopeningsOf(db, companyId, open.map((l) => l.id));
  const arrearsMinor = mine(closing)?.arrearsMinor ?? 0;
  const creditMinor = mine(closing)?.creditMinor ?? 0;

  return {
    association,
    owner: { personId: person.id, name: person.name ?? "Owner", email: person.email, phone: person.phone },
    period: { from: from.toISOString(), to: to.toISOString() },
    currency: await companyCurrency(companyId, db),
    openingBalanceMinor,
    closingBalanceMinor: statement.closingBalance,
    totalLeviedMinor: statement.totalDebit,
    totalPaidMinor: statement.totalCredit,
    lines: statement.lines.map(({ date, debit, credit, balance, ...rest }) => ({
      ...rest,
      date: date.toISOString(),
      debitMinor: debit,
      creditMinor: credit,
      balanceMinor: balance,
    })),
    arrears: {
      totalMinor: arrearsMinor,
      levies: open.map((l) => ({
        levyId: l.id,
        levyNumber: l.levyNumber,
        periodStart: l.periodStart.toISOString(),
        dueDate: l.dueDate.toISOString(),
        amountMinor: l.amountMinor,
        paidMinor: l.paidMinor,
        outstandingMinor: l.outstandingMinor,
        reopened: (reopenings.get(l.id)?.length ?? 0) > 0,
        reopenedOn: reopenings.get(l.id)?.at(-1)?.reopenedAt.toISOString() ?? null,
      })),
    },
    creditMinor,
    ties: statement.closingBalance === arrearsMinor - creditMinor,
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}
