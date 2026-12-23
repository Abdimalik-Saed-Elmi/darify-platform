/**
 * Participation Quota rules (brief 8 B; ADR-042, ADR-004's basis-points amendment). Pure.
 *
 * A Participation Quota is a Unit's slice of an Association's building, in integer basis points
 * (10000 = 100%), so the quotas can be proved to sum exactly with integer arithmetic, as
 * Owner's Share is (ADR-004) and money is (ADR-010).
 *
 * The rule the quota service enforces on every write: on any date, the quotas in force for an
 * Association
 *   - cover exactly the Units attached to it on that date (no attached Unit without a quota, no
 *     quota for a Unit that is not attached), one quota per Unit;
 *   - are each a whole number of basis points from 1 to 10000;
 *   - sum to exactly 10000.
 *
 * Thirds cannot be held as 3333 x 3 (= 9999): that is refused, not rounded. Three equal Units are
 * held as 3334 + 3333 + 3333, with the caller choosing which Unit carries the extra basis point
 * (ADR-004's thirds note, and largest-remainder apportionment, section C, for the same reason).
 *
 * The refusal speaks in percent and names a Unit by its number (round 10 H4): the web shows the
 * API's sentence verbatim (catalogue pattern 16), and a person types percent, not basis points.
 */

import { formatBasisPointsPercent } from "@/business/core/basis-points";

/** 100% in basis points. */
export const QUOTA_WHOLE = 10_000;

export type QuotaInput = { unitId: string; basisPoints: number };

/** Names a Unit for a sentence: its number when known, otherwise its id. */
export type UnitLabel = (unitId: string) => string;
const byId: UnitLabel = (id) => id;

/** One line per broken rule; empty when the schedule may be written. */
export function quotaScheduleFailures(quotas: readonly QuotaInput[], attachedUnitIds: readonly string[], unitLabel: UnitLabel = byId): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let sum = 0;
  for (const q of quotas) {
    const name = `Unit ${unitLabel(q.unitId)}`;
    if (seen.has(q.unitId)) out.push(`${name} has two quotas. Give it one.`);
    seen.add(q.unitId);
    if (!Number.isInteger(q.basisPoints)) {
      out.push(`${name}'s quota must be a percentage with at most two decimals.`);
    } else if (q.basisPoints < 1 || q.basisPoints > QUOTA_WHOLE) {
      out.push(`${name}'s quota must be more than 0% and no more than 100%.`);
    }
    sum += q.basisPoints;
  }
  const attached = new Set(attachedUnitIds);
  for (const id of attached) if (!seen.has(id)) out.push(`Unit ${unitLabel(id)} is in the Association but has no quota.`);
  for (const id of seen) if (!attached.has(id)) out.push(`Unit ${unitLabel(id)} has a quota but is not in the Association on that date.`);
  if (!quotas.length) out.push("An Association's quota schedule needs at least one Unit.");
  else if (sum !== QUOTA_WHOLE) out.push(`The quotas add up to ${formatBasisPointsPercent(sum)}. They must add up to exactly 100%.`);
  return out;
}

/**
 * How many points rounding leaves over for a schedule computed from these weights: 10000 less the sum
 * of floor(10000 x weight / total). It is what `changeMembership` re-proves a stored schedule against
 * (the number of rows marked `tookRemainder` must be exactly this), and it is deliberately its OWN
 * arithmetic, from the stored integers: it does not call the function that handed the points out.
 */
export function quotaLeftoverPoints(thousandths: readonly bigint[]): number {
  const whole = BigInt(QUOTA_WHOLE);
  const total = thousandths.reduce((sum, t) => sum + t, 0n);
  if (total <= 0n) return 0;
  return Number(whole - thousandths.reduce((sum, t) => sum + (whole * t) / total, 0n));
}

/** Effective-dated row: in force on `at` when effectiveFrom <= at < effectiveTo (or no end). */
export type EffectiveDated = { effectiveFrom: Date; effectiveTo?: Date | null };

export function inForceOn<T extends EffectiveDated>(rows: readonly T[], at: Date): T[] {
  const t = at.getTime();
  return rows.filter((r) => r.effectiveFrom.getTime() <= t && (r.effectiveTo == null || t < r.effectiveTo.getTime()));
}

/** The quota sum on a date (for the read side and the tests). */
export function quotaSumOn(rows: readonly (EffectiveDated & { basisPoints: number })[], at: Date): number {
  return inForceOn(rows, at).reduce((s, r) => s + r.basisPoints, 0);
}
