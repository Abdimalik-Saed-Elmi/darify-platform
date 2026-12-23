/**
 * How a period's budget becomes Levies (pure, no Prisma). Two stages, each the
 * shared largest-remainder method (src/utils/apportion.ts):
 *
 *   1. budget -> Units, by Participation Quota (basis points, summing to 10000);
 *   2. each Unit's amount -> its Owners, by Owner's Share, weighted over the
 *      period by the association's period apportionment (section B's function).
 *
 * Stage 1 first means a Unit's levy never depends on who owns it: an ownership
 * change moves money between the Unit's Owners, never between Units.
 * Both stages sum exactly (integer minor units), so Σ levies = budget.
 *
 * The residual cents are recorded, per stage, in award order (`residualHistory`),
 * and the next period's run passes them back as the tie-break, so tied cents
 * rotate instead of landing on the same Unit or Owner every period.
 */
import { apportionLargestRemainderDetailed } from "@/utils/apportion";
import { formatBasisPointsPercent } from "@/business/core/basis-points";

export const QUOTA_WHOLE = 10_000;

export type LevyPlanUnit = {
  unitId: string;
  /** Participation Quota in basis points. */
  basisPoints: number;
  /** The Unit's Owners for the period and their integer weights (core `ownersForPeriod`). */
  owners: { personId: string; weight: number }[];
  /**
   * brief 9 AS (R6-B-1): weight of the days on which the Unit had no Owner and a recorded
   * exclusion covers it. That part of the Unit's amount is levied on nobody and shown on the run.
   */
  excludedWeight?: number;
};

/** brief 9 AS (R6-B-1): the stage-2 key of an excluded (unowned) part of a Unit. Never a Person id (those are ObjectIds). */
export const EXCLUDED_KEY = "EXCLUDED";

export type ResidualHistory = {
  /** Units that took a stage-1 residual cent, in award order. */
  units: string[];
  /** Per Unit, the Persons that took a stage-2 residual cent, in award order. */
  owners: Record<string, string[]>;
};

export type PlannedLevy = {
  unitId: string;
  personId: string;
  amountMinor: number;
  /** Cents this Levy took at stage 2 (within its Unit). */
  residualMinor: number;
  /** brief 9 AS (A1 C-7): the Unit's stage-1 amount and residual cent, and the stage-2 weight total, so the charge is self-describing. */
  unitAmountMinor: number;
  unitResidualMinor: number;
  ownerWeightTotal: number;
};

/** brief 9 AS (R6-B-1): the part of a Unit's amount levied on nobody, under a recorded exclusion. */
export type ExcludedAmount = { unitId: string; amountMinor: number; residualMinor: number; excludedWeight: number; ownerWeightTotal: number };

export type PlannedUnit = {
  unitId: string;
  basisPoints: number;
  amountMinor: number;
  /** Cents this Unit took at stage 1. */
  residualMinor: number;
};

export class LevyPlanError extends Error {
  readonly statusCode = 400;
  constructor(message: string, readonly details?: unknown) {
    super(message);
    this.name = "LevyPlanError";
  }
}

export function planLevies(input: {
  totalMinor: number;
  units: LevyPlanUnit[];
  history?: ResidualHistory | null;
}): { units: PlannedUnit[]; levies: PlannedLevy[]; excluded: ExcludedAmount[]; residualHistory: ResidualHistory } {
  const quotaSum = input.units.reduce((s, u) => s + u.basisPoints, 0);
  if (input.units.length === 0) throw new LevyPlanError("The association has no Units with a Participation Quota for this period");
  if (quotaSum !== QUOTA_WHOLE) {
    throw new LevyPlanError(`The Participation Quotas for this period add up to ${formatBasisPointsPercent(quotaSum)}. They must add up to exactly 100%.`);
  }
  const ownerless = input.units.filter((u) => !u.owners.some((o) => o.weight > 0) && !((u.excludedWeight ?? 0) > 0)).map((u) => u.unitId);
  if (ownerless.length) throw new LevyPlanError("Some Units have no Owner for this period", { unitIds: ownerless });

  const stage1 = apportionLargestRemainderDetailed(
    input.totalMinor,
    input.units.map((u) => ({ key: u.unitId, weight: u.basisPoints })),
    { lastResidualKeys: input.history?.units },
  );
  const units: PlannedUnit[] = stage1.shares.map((s, i) => ({
    unitId: s.key,
    basisPoints: input.units[i].basisPoints,
    amountMinor: s.amountMinor,
    residualMinor: s.residualMinor,
  }));

  const levies: PlannedLevy[] = [];
  const excluded: ExcludedAmount[] = [];
  const ownerHistory: Record<string, string[]> = {};
  input.units.forEach((u, i) => {
    const excludedWeight = u.excludedWeight ?? 0;
    const weights = [
      ...u.owners.map((o) => ({ key: o.personId, weight: o.weight })),
      ...(excludedWeight > 0 ? [{ key: EXCLUDED_KEY, weight: excludedWeight }] : []),
    ];
    const ownerWeightTotal = weights.reduce((sum, w) => sum + w.weight, 0);
    const stage2 = apportionLargestRemainderDetailed(units[i].amountMinor, weights, { lastResidualKeys: input.history?.owners?.[u.unitId] });
    // A Unit with no residual this period keeps its last record, so the rotation resumes from it.
    const kept = stage2.residualKeys.length ? stage2.residualKeys : input.history?.owners?.[u.unitId];
    if (kept?.length) ownerHistory[u.unitId] = kept;
    for (const s of stage2.shares) {
      if (s.key === EXCLUDED_KEY) {
        excluded.push({ unitId: u.unitId, amountMinor: s.amountMinor, residualMinor: s.residualMinor, excludedWeight, ownerWeightTotal });
        continue;
      }
      levies.push({
        unitId: u.unitId,
        personId: s.key,
        amountMinor: s.amountMinor,
        residualMinor: s.residualMinor,
        unitAmountMinor: units[i].amountMinor,
        unitResidualMinor: units[i].residualMinor,
        ownerWeightTotal,
      });
    }
  });

  const unitHistory = stage1.residualKeys.length ? stage1.residualKeys : (input.history?.units ?? []);
  return { units, levies, excluded, residualHistory: { units: unitHistory, owners: ownerHistory } };
}
