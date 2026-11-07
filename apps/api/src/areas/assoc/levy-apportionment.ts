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

export const QUOTA_WHOLE = 10_000;

export type LevyPlanUnit = {
  unitId: string;
  /** Participation Quota in basis points. */
  basisPoints: number;
  /** The Unit's Owners for the period and their integer weights (section B's function). */
  owners: { personId: string; weight: number }[];
};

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
};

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
}): { units: PlannedUnit[]; levies: PlannedLevy[]; residualHistory: ResidualHistory } {
  const quotaSum = input.units.reduce((s, u) => s + u.basisPoints, 0);
  if (input.units.length === 0) throw new LevyPlanError("The association has no Units with a Participation Quota for this period");
  if (quotaSum !== QUOTA_WHOLE) {
    throw new LevyPlanError(`Participation Quotas for this period sum to ${quotaSum} basis points, not ${QUOTA_WHOLE}`);
  }
  const ownerless = input.units.filter((u) => !u.owners.some((o) => o.weight > 0)).map((u) => u.unitId);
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
  const ownerHistory: Record<string, string[]> = {};
  input.units.forEach((u, i) => {
    const stage2 = apportionLargestRemainderDetailed(
      units[i].amountMinor,
      u.owners.map((o) => ({ key: o.personId, weight: o.weight })),
      { lastResidualKeys: input.history?.owners?.[u.unitId] },
    );
    // A Unit with no residual this period keeps its last record, so the rotation resumes from it.
    const kept = stage2.residualKeys.length ? stage2.residualKeys : input.history?.owners?.[u.unitId];
    if (kept?.length) ownerHistory[u.unitId] = kept;
    for (const s of stage2.shares) {
      levies.push({ unitId: u.unitId, personId: s.key, amountMinor: s.amountMinor, residualMinor: s.residualMinor });
    }
  });

  const unitHistory = stage1.residualKeys.length ? stage1.residualKeys : (input.history?.units ?? []);
  return { units, levies, residualHistory: { units: unitHistory, owners: ownerHistory } };
}
