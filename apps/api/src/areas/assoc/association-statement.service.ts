import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyCurrency } from "@/services/company-currency";
import { InternalError, NotFoundError } from "@/utils/errors";

/**
 * The association's OWN statement for a period (brief 11 S11, round 7 R7-AS-1): the document the
 * committee reads, beside the per-owner statements of owner-statement.service.ts. Until now the
 * fund's position lived only in the Journal and on each run's record; an excluded Unit's shortfall
 * (R6-B-1: levied on nobody, so the fund receives budget - excluded) was visible nowhere a committee
 * would look. Round 7's ruling: the association bears it, and it MUST appear here, with why.
 *
 * One section per levy run whose period starts in [from, to]: the budget, what was levied, and
 * each exclusion as its own SHORTFALL line (Unit, days, reason, who recorded it, the amount). Then
 * the totals: budgeted, levied, the shortfall, what is not yet issued, and the payments received in
 * the period (counted by paidAt; a cancelled payment is left out). Read-only: LevyRun, Levy,
 * LevyPayment, Unit, nothing else. Money in integer minor units.
 *
 * Ledger review D4: the shortfall is the SUM OF THE RECORDED EXCLUSIONS, never a remainder. A run
 * left ISSUING (interrupted; the ASSOC_LEVY_RUN_INCOMPLETE alarm names it) has Levies not yet
 * posted: that remainder is shown as its own "not yet issued" line, marked incomplete, with a note
 * that it is not a shortfall and the run must be called again. The identity
 *   budgeted = levied + shortfall (Σ exclusions) + not yet issued
 * is asserted per run; a run whose record and Levies cannot be made to satisfy it (an ISSUED run
 * with a remainder, or a negative remainder) is REFUSED rather than stated with a guessed number.
 */

export type AssocStatementShortfall = {
  kind: "EXCLUSION_SHORTFALL";
  runId: string;
  periodStart: string;
  unitId: string;
  unitNumber: string | null;
  reason: string;
  excludedById: string;
  excludedAt: string;
  days: Array<{ fromDay: string; toDay: string }>;
  amountMinor: number;
  description: string;
};

/** Ledger D4: a run still ISSUING has planned Levies not yet posted. Not a shortfall. */
export type AssocStatementUnissued = {
  kind: "NOT_YET_ISSUED";
  runId: string;
  periodStart: string;
  status: string;
  plannedCount: number;
  issuedCount: number;
  amountMinor: number;
  description: string;
};

export type AssocStatementRun = {
  runId: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  budgetMinor: number;
  leviedMinor: number;
  levyCount: number;
  excludedMinor: number;
  /** budget - levied - excluded: planned Levies not yet posted (an ISSUING run). 0 for an ISSUED run. */
  unissuedMinor: number;
  /** True when the run has Levies still to issue: its figures are not final. */
  incomplete: boolean;
  shortfalls: AssocStatementShortfall[];
};

export type AssociationStatement = {
  association: { id: string; name: string };
  period: { from: string; to: string };
  currency: string;
  runs: AssocStatementRun[];
  totals: {
    budgetedMinor: number;
    leviedMinor: number;
    /** Σ of the recorded exclusions: what the fund did not receive, and why (the shortfall lines). */
    shortfallMinor: number;
    /** Σ of the runs' unissued remainders: not received YET, by runs still issuing. */
    notYetIssuedMinor: number;
    receivedMinor: number;
  };
  shortfall: {
    totalMinor: number;
    lines: AssocStatementShortfall[];
    /** One sentence for the committee, or null when nothing was excluded. */
    note: string | null;
  };
  notYetIssued: {
    totalMinor: number;
    lines: AssocStatementUnissued[];
    /** One sentence for the committee, or null when every run on the statement is complete. */
    note: string | null;
  };
  generatedAt: string;
};

type StoredExclusion = {
  exclusionId: string;
  unitId: string;
  reason: string;
  excludedById: string;
  excludedAt: string;
  days: Array<{ fromDay: string; toDay: string }>;
  amountMinor: number;
};

const iso = (d: Date) => d.toISOString();
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export async function getAssociationStatement(
  input: { companyId: string; associationId: string; from: Date; to: Date; now?: Date },
  db: Prisma.TransactionClient = prisma,
): Promise<AssociationStatement> {
  const { companyId, associationId, from, to } = input;
  const association = await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true, name: true } });
  if (!association) throw new NotFoundError("Association not found");
  const currency = await companyCurrency(companyId, db);

  const runs = await db.levyRun.findMany({
    where: { companyId, associationId, periodStart: { gte: from, lte: to } },
    select: { id: true, periodStart: true, periodEnd: true, status: true, totalMinor: true, levyCount: true, excludedMinor: true, exclusions: true },
    orderBy: [{ periodStart: "asc" }, { id: "asc" }],
  });
  const levies = runs.length
    ? await db.levy.findMany({ where: { companyId, levyRunId: { in: runs.map((r) => r.id) } }, select: { levyRunId: true, amountMinor: true } })
    : [];
  const leviedByRun = new Map<string, number>();
  const issuedCountByRun = new Map<string, number>();
  for (const l of levies) {
    leviedByRun.set(l.levyRunId, (leviedByRun.get(l.levyRunId) ?? 0) + l.amountMinor);
    issuedCountByRun.set(l.levyRunId, (issuedCountByRun.get(l.levyRunId) ?? 0) + 1);
  }

  const exclusionsOf = (r: (typeof runs)[number]): StoredExclusion[] => (Array.isArray(r.exclusions) ? (r.exclusions as unknown as StoredExclusion[]) : []);
  const unitIds = [...new Set(runs.flatMap((r) => exclusionsOf(r).map((x) => x.unitId)))];
  const units = unitIds.length ? await db.unit.findMany({ where: { id: { in: unitIds } }, select: { id: true, unitNumber: true } }) : [];
  const unitNumber = new Map(units.map((u) => [u.id, u.unitNumber]));

  const statementRuns: AssocStatementRun[] = runs.map((r) => {
    const shortfalls: AssocStatementShortfall[] = exclusionsOf(r).map((x) => {
      const label = unitNumber.get(x.unitId) ?? x.unitId;
      const days = (x.days ?? []).map((d) => `${d.fromDay}..${d.toDay}`).join(", ");
      return {
        kind: "EXCLUSION_SHORTFALL",
        runId: r.id,
        periodStart: iso(r.periodStart),
        unitId: x.unitId,
        unitNumber: unitNumber.get(x.unitId) ?? null,
        reason: x.reason,
        excludedById: x.excludedById,
        excludedAt: x.excludedAt,
        days: x.days ?? [],
        amountMinor: x.amountMinor,
        description: `Unit ${label} excluded from the ${dayOf(r.periodStart)} levy run (no Owner ${days || "for the period"}): ${money(x.amountMinor, currency)} levied on nobody. Reason: ${x.reason}`,
      };
    });
    // Ledger D4: the identity, per run. The shortfall is what the exclusion lines say, and the run's
    // own excludedMinor must agree with them; the remainder is what an ISSUING run has not posted yet.
    const leviedMinor = leviedByRun.get(r.id) ?? 0;
    const excludedMinor = shortfalls.reduce((s, x) => s + x.amountMinor, 0);
    const unissuedMinor = r.totalMinor - leviedMinor - excludedMinor;
    const issued = r.status === "ISSUED";
    if ((r.excludedMinor ?? 0) !== excludedMinor || unissuedMinor < 0 || (issued && unissuedMinor !== 0)) {
      throw new InternalError(
        `Levy run ${r.id} (${dayOf(r.periodStart)}, ${r.status}) does not reconcile: budget ${r.totalMinor}, levied ${leviedMinor}, excluded ${excludedMinor} (record says ${r.excludedMinor ?? 0}), remainder ${unissuedMinor} minor units. The statement is refused until the run is put right; see the ASSOC_LEVY_RUN_INCOMPLETE alarm.`,
      );
    }
    return {
      runId: r.id,
      periodStart: iso(r.periodStart),
      periodEnd: iso(r.periodEnd),
      status: r.status,
      budgetMinor: r.totalMinor,
      leviedMinor,
      levyCount: r.levyCount,
      excludedMinor,
      unissuedMinor,
      incomplete: unissuedMinor > 0,
      shortfalls,
    };
  });

  const payments = await db.levyPayment.findMany({
    where: { companyId, associationId, paidAt: { gte: from, lte: to } },
    select: { amountMinor: true, cancelledAt: true },
  });
  const receivedMinor = payments.filter((p) => !p.cancelledAt).reduce((s, p) => s + p.amountMinor, 0);

  const budgetedMinor = statementRuns.reduce((s, r) => s + r.budgetMinor, 0);
  const leviedMinor = statementRuns.reduce((s, r) => s + r.leviedMinor, 0);
  const lines = statementRuns.flatMap((r) => r.shortfalls);
  const shortfallMinor = lines.reduce((s, l) => s + l.amountMinor, 0);
  const unissued: AssocStatementUnissued[] = statementRuns
    .filter((r) => r.incomplete)
    .map((r) => {
      const issuedCount = issuedCountByRun.get(r.runId) ?? 0;
      return {
        kind: "NOT_YET_ISSUED",
        runId: r.runId,
        periodStart: r.periodStart,
        status: r.status,
        plannedCount: r.levyCount,
        issuedCount,
        amountMinor: r.unissuedMinor,
        description: `The ${r.periodStart.slice(0, 10)} levy run is still ${r.status.toLowerCase()}: ${issuedCount} of ${r.levyCount} planned Levies posted, ${money(r.unissuedMinor, currency)} of its budget not yet issued. This is not a shortfall; the run must be called again to finish.`,
      };
    });
  const notYetIssuedMinor = unissued.reduce((s, u) => s + u.amountMinor, 0);
  if (budgetedMinor !== leviedMinor + shortfallMinor + notYetIssuedMinor) {
    throw new InternalError(`The statement does not reconcile: budgeted ${budgetedMinor} != levied ${leviedMinor} + shortfall ${shortfallMinor} + not yet issued ${notYetIssuedMinor} (minor units)`);
  }
  const units_ = new Set(lines.map((l) => l.unitId)).size;
  return {
    association,
    period: { from: iso(from), to: iso(to) },
    currency,
    runs: statementRuns,
    totals: { budgetedMinor, leviedMinor, shortfallMinor, notYetIssuedMinor, receivedMinor },
    shortfall: {
      totalMinor: shortfallMinor,
      lines,
      note: lines.length
        ? `The fund is short of its budget by ${money(shortfallMinor, currency)}: ${lines.length} exclusion${lines.length === 1 ? "" : "s"} of ${units_} Unit${units_ === 1 ? "" : "s"} with no Owner, levied on nobody and borne by the association (round 7, R7-AS-1).`
        : null,
    },
    notYetIssued: {
      totalMinor: notYetIssuedMinor,
      lines: unissued,
      note: unissued.length
        ? `${money(notYetIssuedMinor, currency)} of the budget is not yet issued by ${unissued.length} run${unissued.length === 1 ? "" : "s"} still issuing. This is not a shortfall: the figures above are not final until ${unissued.length === 1 ? "that run has" : "those runs have"} been called again and completed.`
        : null,
    },
    generatedAt: iso(input.now ?? new Date()),
  };
}
