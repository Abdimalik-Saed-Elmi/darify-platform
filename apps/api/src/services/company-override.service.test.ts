import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * OVERRIDES, AND THE ONE CALCULATION OF WHAT A COMPANY PAYS (item 3; the owner, PLATFORM.md section
 * 2, built 16 November 2026).
 *
 *   "An Override is what we give this one company on top of their plan: a discount, extra buildings,
 *    a module they did not buy, a trial end date. It is a record with a reason and a date, never an
 *    edited plan."
 *
 * The money here is the PLATFORM's own - what Darify charges a company - and his section 1 rule 1 is
 * the thing to keep in view while reading it: "The platform's billing is not the companies'
 * accounting. Do not post it through the company ledger... If you find yourself reusing the books
 * engine for this, stop and tell me." Nothing in these cases posts anything: it is arithmetic over
 * platform records, and the last case proves no books model is touched by any of it.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  companyBillingPicture,
  grantOverride,
  listOverrides,
  overrideIsLive,
  OverrideRuleError,
  revokeOverride,
} from "./company-override.service";

const C = "665f0000000000000000c001";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/**
 * The moment every picture below is asked about. An override granted without a `startsOn` starts
 * NOW - which is later in this same day than midnight - so the cases that expect an override to
 * count grant it from a date before AT. That is the code behaving correctly: an override does not
 * apply before it starts.
 */
const AT = d("2026-11-16");

function seedPlanAndCompany(opts: { monthlyPrice?: number; maxBuildings?: number; perExtra?: number; buildings?: number; pin?: boolean } = {}) {
  const plan = h.db.seed("subscriptionPlan", {
    id: "plan1",
    name: "Growth",
    monthlyPrice: opts.monthlyPrice ?? 100,
    setupPrice: 250,
    pricePerExtraBuilding: opts.perExtra ?? 20,
    maxBuildings: opts.maxBuildings ?? 5,
    maxUnits: -1,
    maxStaffUsers: -1,
    currentVersion: 1,
    retiredAt: null,
    isActive: true,
    isDeleted: false,
    sortOrder: 1,
  });
  const version = h.db.seed("subscriptionPlanVersion", {
    id: "v1",
    planId: plan.id,
    version: 1,
    monthlyPrice: opts.monthlyPrice ?? 100,
    setupPrice: 250,
    pricePerExtraBuilding: opts.perExtra ?? 20,
    maxBuildings: opts.maxBuildings ?? 5,
    maxStaffUsers: -1,
    effectiveFrom: d("2026-01-01"),
    reason: "The first price list",
  });
  const membership = h.db.seed("companyMembership", {
    id: "m1",
    companyId: C,
    planId: plan.id,
    planVersionId: opts.pin === false ? null : version.id,
    startDate: d("2026-01-01"),
    endDate: d("2027-01-01"),
    status: "ACTIVE",
  });
  h.db.seed("company", { id: C, name: "Hamar Homes", currentPlanId: plan.id, currentMembershipId: membership.id, isDeleted: false });
  for (let i = 0; i < (opts.buildings ?? 0); i += 1) {
    h.db.seed("building", { id: `b${i}`, companyId: C, name: `Block ${i}`, isDeleted: false, isActive: true });
  }
  return { plan, version, membership };
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
});

describe("an override is a record with a reason and a date", () => {
  it("grants a discount, and refuses one with no reason or no value", async () => {
    seedPlanAndCompany();
    await expect(grantOverride({ companyId: C, kind: "discount_amount", amount: 30, reason: "  " })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(grantOverride({ companyId: C, kind: "discount_amount", amount: 0, reason: "Goodwill" })).rejects.toMatchObject({ code: "BAD_VALUE" });
    await expect(grantOverride({ companyId: C, kind: "discount_percent", amount: 10, percent: 120, reason: "Goodwill" })).rejects.toMatchObject({ code: "BAD_VALUE" });
    await expect(grantOverride({ companyId: C, kind: "free_forever" as never, reason: "x" })).rejects.toMatchObject({ code: "UNKNOWN_KIND" });

    const row = await grantOverride({ companyId: C, kind: "discount_amount", amount: 30, reason: "Signed three buildings at once" });
    expect(row).toMatchObject({ kind: "discount_amount", amount: 30, percent: null, buildings: null, reason: "Signed three buildings at once", revokedAt: null });
    expect(row.startsOn).toBeTruthy();
  });

  it("refuses an override that ends before it starts", async () => {
    seedPlanAndCompany();
    await expect(
      grantOverride({ companyId: C, kind: "extra_buildings", buildings: 2, startsOn: d("2026-06-01"), endsOn: d("2026-05-01"), reason: "x" }),
    ).rejects.toMatchObject({ code: "BAD_DATES" });
  });

  it("is never edited: revoking is its own record, with its own reason, and only once", async () => {
    seedPlanAndCompany();
    const row = await grantOverride({ companyId: C, kind: "discount_percent", percent: 10, reason: "Introductory" });
    await expect(revokeOverride({ overrideId: row.id, reason: "" })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    const revoked = await revokeOverride({ overrideId: row.id, reason: "Introductory period over" });
    expect(revoked).toMatchObject({ revokedReason: "Introductory period over" });
    expect(revoked.revokedAt).toBeTruthy();
    // The original terms are still readable: nothing was overwritten.
    expect(revoked).toMatchObject({ kind: "discount_percent", percent: 10, reason: "Introductory" });
    await expect(revokeOverride({ overrideId: row.id, reason: "again" })).rejects.toMatchObject({ code: "ALREADY_REVOKED" });
    expect(await listOverrides(C)).toHaveLength(0);
    expect(await listOverrides(C, { includeRevoked: true })).toHaveLength(1);
  });

  it("knows when one is in force: before it starts, after it ends, and once revoked, it is not", () => {
    const base = { startsOn: d("2026-06-01"), endsOn: null as Date | null, revokedAt: null as Date | null };
    expect(overrideIsLive(base, d("2026-05-31"))).toBe(false);
    expect(overrideIsLive(base, d("2026-06-01"))).toBe(true);
    expect(overrideIsLive({ ...base, endsOn: d("2026-09-01") }, d("2026-09-01"))).toBe(false);
    expect(overrideIsLive({ ...base, revokedAt: d("2026-07-01") }, d("2026-08-01"))).toBe(false);
    expect(overrideIsLive({ ...base, revokedAt: d("2026-07-01") }, d("2026-06-15"))).toBe(true);
  });
});

describe("what a company pays, worked out in one place", () => {
  it("is the pinned version's price when nothing is over the allowance and nothing is granted", async () => {
    seedPlanAndCompany({ buildings: 3 });
    const p = await companyBillingPicture(C, AT);
    expect(p).toMatchObject({
      companyName: "Hamar Homes",
      buildingsUsed: 3,
      buildingAllowance: 5,
      buildingsOverAllowance: 0,
      extraBuildingCharge: 0,
      discountAmount: 0,
      effectiveMonthly: 100,
    });
    expect(p.plan).toMatchObject({ name: "Growth", version: 1, retired: false });
  });

  it("charges the pinned per-building rate for every building over the allowance", async () => {
    seedPlanAndCompany({ buildings: 8, maxBuildings: 5, perExtra: 20 });
    const p = await companyBillingPicture(C, AT);
    expect(p).toMatchObject({ buildingsOverAllowance: 3, extraBuildingCharge: 60, effectiveMonthly: 160 });
  });

  it("extra buildings granted raise the allowance instead of the bill", async () => {
    seedPlanAndCompany({ buildings: 8, maxBuildings: 5, perExtra: 20 });
    await grantOverride({ companyId: C, kind: "extra_buildings", buildings: 3, startsOn: d("2026-11-01"), reason: "Agreed at signing" });
    const p = await companyBillingPicture(C, AT);
    expect(p).toMatchObject({ extraBuildingsGranted: 3, buildingAllowance: 8, buildingsOverAllowance: 0, extraBuildingCharge: 0, effectiveMonthly: 100 });
  });

  it("applies a percentage first and then money off, and never takes a bill below zero", async () => {
    seedPlanAndCompany({ buildings: 6, maxBuildings: 5, perExtra: 20, monthlyPrice: 100 });
    await grantOverride({ companyId: C, kind: "discount_percent", percent: 50, startsOn: d("2026-11-01"), reason: "Half price for a year" });
    let p = await companyBillingPicture(C, AT);
    // (100 + 20) less 50% = 60
    expect(p).toMatchObject({ extraBuildingCharge: 20, discountPercent: 50, effectiveMonthly: 60 });

    await grantOverride({ companyId: C, kind: "discount_amount", amount: 500, startsOn: d("2026-11-01"), reason: "A very large goodwill" });
    p = await companyBillingPicture(C, AT);
    expect(p.effectiveMonthly).toBe(0);
  });

  it("ignores an override that has not started, has ended, or was revoked", async () => {
    seedPlanAndCompany({ buildings: 5 });
    await grantOverride({ companyId: C, kind: "discount_amount", amount: 10, startsOn: d("2027-01-01"), reason: "Next year" });
    await grantOverride({ companyId: C, kind: "discount_amount", amount: 20, startsOn: d("2026-01-01"), endsOn: d("2026-06-01"), reason: "First half only" });
    const revoked = await grantOverride({ companyId: C, kind: "discount_amount", amount: 40, reason: "Mistake" });
    await revokeOverride({ overrideId: revoked.id, reason: "Granted in error" });

    const p = await companyBillingPicture(C, AT);
    expect(p.discountAmount).toBe(0);
    expect(p.effectiveMonthly).toBe(100);
    expect(p.overrides).toHaveLength(0);
  });

  it("an unlimited building allowance is never over, whatever the company holds", async () => {
    seedPlanAndCompany({ buildings: 40, maxBuildings: -1, perExtra: 20 });
    const p = await companyBillingPicture(C, AT);
    expect(p).toMatchObject({ unlimitedBuildings: true, buildingAllowance: -1, buildingsOverAllowance: 0, extraBuildingCharge: 0, effectiveMonthly: 100 });
  });

  it("A PRICE CHANGE DOES NOT MOVE THIS COMPANY'S BILL - the pinned version is what it pays", async () => {
    const { plan } = seedPlanAndCompany({ buildings: 3, monthlyPrice: 100 });
    // The plan's list price doubles - as a re-price would do - and the pinned version does not move.
    h.db.all("subscriptionPlan").find((p) => p.id === plan.id)!.monthlyPrice = 200;
    h.db.all("subscriptionPlan").find((p) => p.id === plan.id)!.currentVersion = 2;

    const p = await companyBillingPicture(C, AT);
    expect(p.pinned!.monthlyPrice).toBe(100);
    expect(p.effectiveMonthly).toBe(100);
    // And the list price is still readable, for the one conversation that needs it.
    expect(p.listPrice).toMatchObject({ monthlyPrice: 200 });
  });

  it("falls back to the plan's own prices when a membership has no pinned version, and says so", async () => {
    seedPlanAndCompany({ buildings: 3, pin: false });
    const p = await companyBillingPicture(C, AT);
    expect(p.plan!.version).toBeNull();
    expect(p.pinned!.monthlyPrice).toBe(100);
    expect(p.effectiveMonthly).toBe(100);
  });

  it("is a 404-shaped rule error for an unknown company, and touches no books model", async () => {
    seedPlanAndCompany({ buildings: 3 });
    await expect(companyBillingPicture("665f0000000000000000c0ff", AT)).rejects.toBeInstanceOf(OverrideRuleError);
    await grantOverride({ companyId: C, kind: "discount_amount", amount: 10, reason: "x" });
    await companyBillingPicture(C, AT);
    // His section 1, rule 1: the platform's billing is not the companies' accounting.
    for (const model of ["journalEntry", "journalLine", "ledgerAccount", "account", "invoice", "payment"]) {
      expect(h.db.all(model), model).toEqual([]);
    }
  });
});

/**
 * FINDING 1 OF THE SIXTH LEDGER VERDICT ON THE CHARGE PATH (17 November 2026). It FAILED on this.
 *
 * `{kind: "extra_buildings", buildings: -6}` - a plausible typo for 6 - was accepted with a 201. The
 * allowance became `included + (-6)`, so a company holding three buildings was four "over" its
 * allowance, and a 100-a-month plan was charged 180. `-600` charged 12,060. I reproduced both before
 * changing anything.
 *
 * It had been harmless until the charge path landed, because both charging routes read the plan's
 * mirror price and ignored overrides. Wiring overrides into the charge is what turned it into money
 * requested from a client's phone, which is why the verdict blocked on it.
 *
 * The tell was in the schema: `amount` and `percent` both carried `.min(0)`. `buildings` did not.
 *
 * Three layers, and the third is the one that matters: a negative row may ALREADY have been written,
 * and `companyBillingPicture` is what the charge reads.
 */
describe("a negative extra-buildings grant is not a smaller allowance, it is a bigger bill", () => {
  it("THE WRITER REFUSES IT - the door the typo came through", async () => {
    seedPlanAndCompany({ buildings: 3, maxBuildings: 5, perExtra: 20 });
    await expect(grantOverride({ companyId: C, kind: "extra_buildings", buildings: -6, reason: "Typed 6 and meant it" })).rejects.toMatchObject({ code: "BAD_VALUE" });
    await expect(grantOverride({ companyId: C, kind: "extra_buildings", buildings: -1, reason: "One fewer" })).rejects.toMatchObject({ code: "BAD_VALUE" });
    await expect(grantOverride({ companyId: C, kind: "extra_buildings", buildings: -600, reason: "A fat finger" })).rejects.toMatchObject({ code: "BAD_VALUE" });
    expect(h.db.all("companyOverride")).toEqual([]);
    // A real grant still works, or the fix would have closed the feature instead of the hole.
    const ok = await grantOverride({ companyId: C, kind: "extra_buildings", buildings: 6, reason: "Six on the house" });
    expect(ok.buildings).toBe(6);
  });

  it("THE READER CLAMPS IT - because a negative row may already be in the database", async () => {
    seedPlanAndCompany({ buildings: 3, maxBuildings: 5, perExtra: 20 });
    // Seeded straight past the writer, which is exactly the case the clamp exists for: a row written
    // before the refusal existed. Three buildings held, five included, minus six granted.
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: -6, amount: null, percent: null,
      startsOn: d("2026-01-01"), endsOn: null, revokedAt: null, reason: "Written before the fix",
    });
    const picture = await companyBillingPicture(C, AT);
    expect(picture.buildingAllowance, "an allowance can never be negative").toBeGreaterThanOrEqual(0);
    expect(picture.buildingsOverAllowance, "a company holding 3 of 5 included is over by nothing").toBe(0);
    expect(picture.extraBuildingCharge).toBe(0);
    expect(picture.effectiveMonthly, "the pinned price, and not a penny more").toBe(100);
  });

  it("and -1 never leaks out as the sentinel that means UNLIMITED", async () => {
    seedPlanAndCompany({ buildings: 3, maxBuildings: 5, perExtra: 20 });
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: -6, amount: null, percent: null,
      startsOn: d("2026-01-01"), endsOn: null, revokedAt: null, reason: "Written before the fix",
    });
    const picture = await companyBillingPicture(C, AT);
    // -1 is "unlimited" to every other reader in this codebase, while unlimitedBuildings is derived
    // from the PINNED value and would still say false. An unclamped sum could hand out -1 meaning
    // "nothing allowed" to a reader that takes it as "everything allowed".
    expect(picture.buildingAllowance).not.toBe(-1);
    expect(picture.unlimitedBuildings).toBe(false);
  });
});

/**
 * THE SEVENTH LEDGER VERDICT'S TWO NOTES (17 November 2026). The verdict was PASS; these hold the two
 * choices it asked about, so a later change cannot quietly reverse either.
 *
 * The first is the one that matters: the mixed-row case is the ONLY case that distinguishes clamping
 * per ROW from clamping the SUM, and nothing covered it. Per sum, a junk `-6` beside a real `+6`
 * would cancel a grant a person recorded with a reason and overcharge the company by 80.
 */
describe("a junk override row cannot cancel a real one, and cannot make a charge NaN", () => {
  it("THE MIXED ROWS: a real +6 grant stands even with a junk -6 row beside it", async () => {
    seedPlanAndCompany({ buildings: 9, maxBuildings: 5, perExtra: 20 });
    await grantOverride({ companyId: C, kind: "extra_buildings", buildings: 6, startsOn: d("2026-11-01"), reason: "Six agreed at signing" });
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: -6, amount: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "Junk, written before the refusal existed",
    });
    const p = await companyBillingPicture(C, AT);
    // Per row: granted 6, allowance 11, nine buildings is over by nothing -> the pinned price.
    // Per sum it would be granted 0, allowance 5, four over, and 180 - overcharging by 80 and
    // silently taking away a grant somebody recorded with a reason.
    expect(p.extraBuildingsGranted).toBe(6);
    expect(p.buildingAllowance).toBe(11);
    expect(p.effectiveMonthly).toBe(100);
  });

  it("...and the clamp does not hide a REAL overage: nine buildings on a five allowance is still 180", async () => {
    seedPlanAndCompany({ buildings: 9, maxBuildings: 5, perExtra: 20 });
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: -6, amount: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "Junk only",
    });
    const p = await companyBillingPicture(C, AT);
    expect(p.buildingsOverAllowance).toBe(4);
    expect(p.effectiveMonthly).toBe(180);
  });

  it("a negative stored discount does not become a surcharge", async () => {
    seedPlanAndCompany({ buildings: 0, maxBuildings: 5 });
    h.db.seed("companyOverride", {
      companyId: C, kind: "discount_amount", amount: -40, buildings: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "Unwritable today; read defensively",
    });
    h.db.seed("companyOverride", {
      companyId: C, kind: "discount_percent", percent: -50, buildings: null, amount: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "Unwritable today; read defensively",
    });
    const p = await companyBillingPicture(C, AT);
    expect(p.effectiveMonthly, "100, not 140 and not 150").toBe(100);
  });

  it("NOTHING UNNUMBERED REACHES A PAYMENT GATEWAY: a junk value is not NaN, it is none", async () => {
    seedPlanAndCompany({ buildings: 3, maxBuildings: 5, perExtra: 20 });
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: Number.NaN, amount: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "A non-numeric value",
    });
    h.db.seed("companyOverride", {
      companyId: C, kind: "discount_amount", amount: Number.NaN, buildings: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "A non-numeric value",
    });
    const p = await companyBillingPicture(C, AT);
    expect(Number.isFinite(p.effectiveMonthly), "a charge is always a number").toBe(true);
    expect(p.effectiveMonthly).toBe(100);
  });

  it("and a fractional building count is truncated, because half a building was never granted", async () => {
    seedPlanAndCompany({ buildings: 9, maxBuildings: 5, perExtra: 20 });
    h.db.seed("companyOverride", {
      companyId: C, kind: "extra_buildings", buildings: 2.5, amount: null, percent: null,
      startsOn: d("2026-11-01"), endsOn: null, revokedAt: null, reason: "A fraction",
    });
    const p = await companyBillingPicture(C, AT);
    expect(p.extraBuildingsGranted).toBe(2);
    expect(p.buildingsOverAllowance, "nine over an allowance of seven").toBe(2);
    expect(p.effectiveMonthly).toBe(140);
  });
});
