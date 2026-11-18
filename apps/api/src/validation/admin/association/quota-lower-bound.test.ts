import { describe, expect, it } from "vitest";

import { associationCreateSchema } from "./AssociationValidation";
import { attachAssocBuildingSchema } from "./BuildingAttachmentValidation";

/**
 * A NEGATIVE PARTICIPATION QUOTA (the owner, 17 November 2026, 01:20).
 *
 *   "Every money and quantity input gets a minimum, and I want the audit. `extra_buildings: -6`
 *    charging 180 on a 100 plan, and `-600` asking a client's phone for 12,060, was one missing `min`
 *    beside two fields that had one."
 *
 * The audit found 227 numeric fields in the schemas: 215 carried a lower bound and 12 did not. Five of
 * the twelve were money. `basisPoints` was the worst, and it is the same shape as the defect that
 * prompted the ruling — `.int()` present, so it looked guarded, and no `.min()`.
 *
 * WHY THE SUM CHECK DOES NOT COVER IT, which is the whole reason this needed its own bound: a
 * Participation Quota is a unit's share of the association's money in basis points, 10000 = 100%, and
 * the service checks that the quotas SUM to 10000. **-2000 and 12000 sum to 10000.** A negative share
 * would be credited by every levy the association raised, with another unit paying for them. That is
 * other people's money.
 *
 * AND THE CLAIM THIS HEADER USED TO MAKE, corrected 18 November 2026: it said "a negative quota
 * passed every check there was". That was false, and it was mine. `quotaScheduleFailures` refuses
 * `basisPoints < 1` and has since 7 November (83201f1); running the pair above through the service
 * rule returns two failures. What this bound adds is a refusal AT THE EDGE, in the request's own
 * words, before the service is reached - worth having, and not the only thing standing in the way.
 */
const unit = (n: number) => `665f00000000000000000${String(n).padStart(3, "0")}`;

describe("a participation quota cannot be negative", () => {
  it("PLANTED: the pair that sums to 10000 with one negative share is refused", () => {
    const r = associationCreateSchema.safeParse({
      name: "Hodan Towers Owners",
      effectiveFrom: "2026-01-01",
      quotas: [
        { unitId: unit(2), basisPoints: -2000 },
        { unitId: unit(3), basisPoints: 12000 },
      ],
    });
    expect(r.success, "a negative quota must not parse, even when the sum is exactly 10000").toBe(false);
    if (!r.success) {
      expect(JSON.stringify(r.error.flatten())).toMatch(/cannot be negative/);
    }
  });

  it("PLANTED: the same on the building attachment, which is the other door to a quota", () => {
    // `.strict()`, and its dates are `day` strings (YYYY-MM-DD), so the payload is read off the
    // schema rather than guessed - the first attempt guessed and the case failed on `effectiveFrom`
    // instead of on the quota, which would have proved nothing.
    const r = attachAssocBuildingSchema.safeParse({
      effectiveFrom: "2026-01-01",
      associationId: unit(9),
      votingRule: "BY_QUOTA",
      quotas: [
        { unitId: unit(2), basisPoints: -1 },
        { unitId: unit(3), basisPoints: 10001 },
      ],
    });
    expect(r.success).toBe(false);
    // The ONLY error must be the quota. The first version of this case sent an invalid votingRule and
    // passed on a message zod happened to include beside it - a green light from the wrong field.
    const errs = r.success ? {} : r.error.flatten().fieldErrors;
    expect(Object.keys(errs), "the quota must be the only thing wrong").toEqual(["quotas"]);
    expect(JSON.stringify(errs)).toMatch(/cannot be negative/);
  });

  it("and an honest split still passes, so the bound closed the hole and not the feature", () => {
    const r = associationCreateSchema.safeParse({
      name: "Hodan Towers Owners",
      effectiveFrom: "2026-01-01",
      quotas: [
        { unitId: unit(2), basisPoints: 5000 },
        { unitId: unit(3), basisPoints: 5000 },
      ],
    });
    expect(r.success, JSON.stringify(r.success ? {} : r.error.flatten())).toBe(true);
  });

  it("zero is allowed: a unit may hold no share at all", () => {
    const r = associationCreateSchema.safeParse({
      name: "Hodan Towers Owners",
      effectiveFrom: "2026-01-01",
      quotas: [
        { unitId: unit(2), basisPoints: 0 },
        { unitId: unit(3), basisPoints: 10000 },
      ],
    });
    expect(r.success, JSON.stringify(r.success ? {} : r.error.flatten())).toBe(true);
  });
});
