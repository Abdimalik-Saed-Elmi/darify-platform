import { describe, expect, it } from "vitest";

import { associationCreateSchema, membershipChangeSchema, quotaBasisSchema, quotaPreviewSchema } from "./AssociationValidation";
import { attachAssocBuildingSchema } from "./BuildingAttachmentValidation";
import { unitHandoverSchema } from "@/validation/admin/unit/UnitHandoverValidation";
import { quotaScheduleFailures } from "@/business/assoc/quota-rules";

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

  /*
   * 18 November 2026 (the quota tool, stage one, item 4). This case used to read "zero is allowed: a
   * unit may hold no share at all" and asserted that 0 PARSED. The schema did allow it; the service
   * refuses it (`basisPoints < 1`), so the test was pinning a promise the system does not keep. The
   * service wins and the schema now says so. Whether a Unit MAY hold no share is still the owner's
   * open question and is not settled here: the last case in this block is what moves if he rules.
   */
  it("zero is refused at the edge, because the service refuses it", () => {
    const r = associationCreateSchema.safeParse({
      name: "Hodan Towers Owners",
      effectiveFrom: "2026-01-01",
      quotas: [
        { unitId: unit(2), basisPoints: 0 },
        { unitId: unit(3), basisPoints: 10000 },
      ],
    });
    expect(r.success, "a zero quota must not parse while the service refuses it").toBe(false);
    if (!r.success) expect(JSON.stringify(r.error.flatten())).toMatch(/cannot be negative or zero/);
  });
});

/**
 * THE THREE REQUEST SCHEMAS AGREE WITH THE SERVICE (18 November 2026, item 4).
 *
 * Four doors carry a typed quota: association create, the membership change, the building tick and
 * the unit handover. The 17 November pass bounded two at `.min(0)` and MISSED the handover, which had
 * `.int()` and nothing else. The service's rule is `basisPoints < 1` is refused. Each door is held to
 * the same three figures, and each figure is compared with what the SERVICE says about it, so this
 * fails if either side moves without the other.
 */
describe("every door's lower bound is the service's lower bound", () => {
  const other = unit(3);
  const serviceAccepts = (basisPoints: number) =>
    !quotaScheduleFailures([{ unitId: unit(2), basisPoints }, { unitId: other, basisPoints: 10_000 - basisPoints }], [unit(2), other]).some((f) => f.includes(unit(2)));
  const pair = (basisPoints: number) => [
    { unitId: unit(2), basisPoints },
    { unitId: other, basisPoints: 10_000 - basisPoints },
  ];
  const doors: Array<[string, (basisPoints: number) => { success: boolean; error?: { flatten: () => unknown } }]> = [
    ["association create", (bp) => associationCreateSchema.safeParse({ name: "Hodan Towers Owners", effectiveFrom: "2026-01-01", quotas: pair(bp) })],
    ["membership change", (bp) => membershipChangeSchema.safeParse({ effectiveFrom: "2026-01-01", quotas: pair(bp) })],
    ["building tick", (bp) => attachAssocBuildingSchema.safeParse({ effectiveFrom: "2026-01-01", associationId: unit(9), votingRule: "BY_QUOTA", quotas: pair(bp) })],
    ["unit handover", (bp) => unitHandoverSchema.safeParse({ saleRef: "deal-1", to: "assoc", associationId: unit(9), transferDate: "2026-01-01", quotas: pair(bp) })],
  ];

  for (const [door, parse] of doors) {
    it(`${door}: -1 and 0 are refused, 1 is accepted, exactly as the service rules`, () => {
      for (const basisPoints of [-1, 0, 1]) {
        const r = parse(basisPoints);
        expect(r.success, `${door} with ${basisPoints}: ${JSON.stringify(r.success ? {} : r.error?.flatten())}`).toBe(serviceAccepts(basisPoints));
      }
    });
  }

  it("and the service's answers are the ones this block assumes: below 1 refused, 1 accepted", () => {
    expect([-1, 0, 1].map(serviceAccepts)).toEqual([false, false, true]);
  });

  it("the handover names the quota as what is wrong, in the same words as the other doors", () => {
    const r = unitHandoverSchema.safeParse({ saleRef: "deal-1", to: "assoc", associationId: unit(9), transferDate: "2026-01-01", quotas: [{ unitId: unit(2), basisPoints: -2000 }, { unitId: other, basisPoints: 12_000 }] });
    expect(r.success, "-2000 beside 12000 sums to 10000 and must still not parse").toBe(false);
    const errs = r.success ? {} : r.error.flatten().fieldErrors;
    expect(Object.keys(errs)).toEqual(["quotas"]);
    expect(JSON.stringify(errs)).toMatch(/cannot be negative or zero/);
  });
});

/** The quota tool, stage one: the request by BASIS. */
describe("a schedule by basis: the person types what they know, never a percentage", () => {
  const units = (value?: number) => [{ unitId: unit(2), ...(value === undefined ? {} : { value }) }, { unitId: unit(3), ...(value === undefined ? {} : { value }) }];

  it("AREA and EQUAL take the Units alone; VALUE takes a value for each", () => {
    for (const basis of ["AREA", "EQUAL"]) expect(quotaBasisSchema.safeParse({ basis, units: units() }).success, basis).toBe(true);
    expect(quotaBasisSchema.safeParse({ basis: "VALUE", units: units(150_000.5) }).success).toBe(true);
  });

  it("VALUE refuses a missing, zero or negative value; AREA and EQUAL refuse a typed one", () => {
    expect(quotaBasisSchema.safeParse({ basis: "VALUE", units: units() }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "VALUE", units: units(0) }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "VALUE", units: units(-1) }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "AREA", units: units(80) }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "EQUAL", units: units(1) }).success).toBe(false);
  });

  it("an unknown basis, an unknown key (a percentage, say) and an empty list are refused", () => {
    expect(quotaBasisSchema.safeParse({ basis: "FLOOR", units: units() }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "EQUAL", units: [{ unitId: unit(2), percent: 50 }] }).success).toBe(false);
    expect(quotaBasisSchema.safeParse({ basis: "EQUAL", units: [] }).success).toBe(false);
  });

  it("create and the membership change take figures OR a basis: neither and both are refused", () => {
    const basis = { basis: "EQUAL", units: units() };
    const figures = [{ unitId: unit(2), basisPoints: 5000 }, { unitId: unit(3), basisPoints: 5000 }];
    const create = (extra: object) => associationCreateSchema.safeParse({ name: "Hodan Towers Owners", effectiveFrom: "2026-01-01", ...extra }).success;
    const change = (extra: object) => membershipChangeSchema.safeParse({ effectiveFrom: "2026-01-01", ...extra }).success;
    for (const parse of [create, change]) {
      expect(parse({ quotaBasis: basis })).toBe(true);
      expect(parse({ quotas: figures })).toBe(true);
      expect(parse({})).toBe(false);
      expect(parse({ quotas: [] })).toBe(false);
      expect(parse({ quotas: figures, quotaBasis: basis })).toBe(false);
    }
  });

  it("the building tick takes a basis in place of figures, and refuses both", () => {
    const tick = (extra: object) => attachAssocBuildingSchema.safeParse({ effectiveFrom: "2026-01-01", associationId: unit(9), votingRule: "BY_QUOTA", ...extra }).success;
    expect(tick({ quotaBasis: { basis: "EQUAL", units: units() } })).toBe(true);
    expect(tick({ quotas: [{ unitId: unit(2), basisPoints: 10_000 }], quotaBasis: { basis: "EQUAL", units: units() } })).toBe(false);
  });

  it("the preview needs a basis and refuses an unknown key", () => {
    expect(quotaPreviewSchema.safeParse({ quotaBasis: { basis: "EQUAL", units: units() } }).success).toBe(true);
    expect(quotaPreviewSchema.safeParse({ associationId: unit(9), attach: [unit(2)], quotaBasis: { basis: "EQUAL", units: units() } }).success).toBe(true);
    expect(quotaPreviewSchema.safeParse({}).success).toBe(false);
    expect(quotaPreviewSchema.safeParse({ quotaBasis: { basis: "EQUAL", units: units() }, effectiveFrom: "2026-01-01" }).success).toBe(false);
  });
});
