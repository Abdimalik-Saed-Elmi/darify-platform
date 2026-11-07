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
 */

/** 100% in basis points. */
export const QUOTA_WHOLE = 10_000;

export type QuotaInput = { unitId: string; basisPoints: number };

/** One line per broken rule; empty when the schedule may be written. */
export function quotaScheduleFailures(quotas: readonly QuotaInput[], attachedUnitIds: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let sum = 0;
  for (const q of quotas) {
    if (seen.has(q.unitId)) out.push(`Unit ${q.unitId} has more than one quota.`);
    seen.add(q.unitId);
    if (!Number.isInteger(q.basisPoints) || q.basisPoints < 1 || q.basisPoints > QUOTA_WHOLE) {
      out.push(`Unit ${q.unitId} has a quota of ${q.basisPoints}; a quota is a whole number of basis points from 1 to ${QUOTA_WHOLE}.`);
    }
    sum += q.basisPoints;
  }
  const attached = new Set(attachedUnitIds);
  for (const id of attached) if (!seen.has(id)) out.push(`Unit ${id} is attached to the Association but has no quota.`);
  for (const id of seen) if (!attached.has(id)) out.push(`Unit ${id} has a quota but is not attached to the Association on that date.`);
  if (!quotas.length) out.push("An Association's quota schedule needs at least one Unit.");
  else if (sum !== QUOTA_WHOLE) out.push(`Quotas sum to ${sum} basis points; they must sum to exactly ${QUOTA_WHOLE}.`);
  return out;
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
