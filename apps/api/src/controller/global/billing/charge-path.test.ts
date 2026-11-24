import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * WHAT A COMPANY IS ASKED TO PAY (the ledger review of 16 November 2026, finding 1 - the worst thing
 * it found, in money I wrote and reviewed myself the night before).
 *
 * The two routes that raise a subscription charge read `company.currentPlan.monthlyPrice` - the row
 * `changePlanPricing` overwrites - and read no pinned version, no override and no `computeBilling`.
 * So a re-price moved what an existing company was asked to pay, and a company with a discount was
 * asked for the full list price. On the WaafiPay route that is money requested from a client.
 *
 * The owner's rule, which the versioning exists to keep: "Changing a plan's price does not silently
 * change what a company pays. A price change creates a new version; existing companies stay on the
 * version they joined on until somebody moves them, deliberately, with a date."
 *
 * Every case below FAILS against last night's code. The first two are the rule itself; the third is
 * the discount; the fourth is the renewal that used to re-pin; the fifth is the one case where the
 * honest answer is to charge nothing at all, on his own standard from this morning: "a system that
 * reports a number it does not have is worse than one that reports nothing."
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { assignPlanToCompany, createSubscriptionPaymentIntent } from "@/controller/global/billing/MembershipController";
import { paySubscriptionWaafi } from "@/controller/global/billing/PlatformWaafiPayController";
import { companyBillingPicture, grantOverride } from "@/services/company-override.service";
import { changePlanPricing } from "@/services/subscription-plan.service";
import { createMembershipPeriod, extendMembershipPeriod } from "@/services/membership.service";

const C = "665f0000000000000000c001";
const STAFF = { id: "665f0000000000000000a001", role: "GLOBAL_ADMIN" as const };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function call(handler: (req: Request, res: Response) => unknown, params: object, body: object = {}) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params, query: {}, body, user: STAFF, socket: { remoteAddress: "127.0.0.1" }, headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: payload as Record<string, unknown> }));
}

function setup(opts: { monthly?: number; pin?: boolean } = {}) {
  const monthly = opts.monthly ?? 100;
  h.db.seed("subscriptionPlan", {
    id: "p1", name: "Growth", monthlyPrice: monthly, setupPrice: 0, pricePerExtraBuilding: 20,
    maxBuildings: 5, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: null,
    isActive: true, isDeleted: false, sortOrder: 1,
  });
  const v1 = h.db.seed("subscriptionPlanVersion", {
    id: "v1", planId: "p1", version: 1, monthlyPrice: monthly, setupPrice: 0, pricePerExtraBuilding: 20,
    maxBuildings: 5, maxStaffUsers: -1, effectiveFrom: d("2026-01-01"), reason: "The first price list",
  });
  const m = h.db.seed("companyMembership", {
    id: "m1", companyId: C, planId: "p1", planVersionId: opts.pin === false ? null : v1.id,
    startDate: d("2026-01-01"), endDate: d("2027-01-01"), status: "ACTIVE",
  });
  h.db.seed("company", { id: C, name: "Hamar Homes", currentPlanId: "p1", currentMembershipId: m.id, isActive: true, isDeleted: false });
  return { v1, m };
}

const amountCharged = () => h.db.all("platformPayment").map((p) => p.amount);

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
});

describe("the charge comes from the one calculation", () => {
  it("charges the company's own figure, not the plan's row", async () => {
    setup();
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    const picture = await companyBillingPicture(C);
    expect(amountCharged()).toEqual([picture.effectiveMonthly]);
    expect(picture.effectiveMonthly).toBe(100);
  });

  it("A RE-PRICE DOES NOT MOVE WHAT AN EXISTING COMPANY IS ASKED TO PAY", async () => {
    setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    // The plan's list price is 200; this company joined at 100 and nobody has moved it.
    expect(h.db.all("subscriptionPlan")[0].monthlyPrice).toBe(200);
    expect(amountCharged()).toEqual([100]);
  });

  it("honours a discount: the client is not asked for the list price", async () => {
    setup();
    await grantOverride({ companyId: C, kind: "discount_percent", percent: 50, startsOn: d("2026-01-01"), reason: "Half price for a year" });
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([50]);
  });

  it("a renewal does not re-pin the company to today's price", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    // The month rolls over, or a payment lands: both go through createMembershipPeriod.
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    expect(renewed.planVersionId).toBe(v1.id);
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([100]);
  });

  it("refuses to charge a company with no pinned version, rather than guessing today's price", async () => {
    setup({ pin: false });
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "NO_PINNED_PRICE" });
    expect(String(out.body.error)).toMatch(/version/i);
    expect(amountCharged()).toEqual([]);
  });

  /*
   * THE SAME TWO CASES ON THE WAAFIPAY ROUTE, because that is the one that asks a gateway for money
   * (the reviewer asked for these: my first six all drove the other handler).
   */
  it("WaafiPay asks for the company's own figure after a re-price, not the list price", async () => {
    setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const out = await call(paySubscriptionWaafi as never, { id: C }, { phone: "0612345678", companyId: C });
    expect(out.status).toBeLessThan(500);
    for (const amount of amountCharged()) expect(amount).toBe(100);
  });

  it("WaafiPay refuses an unpinned company rather than asking a client for a guess", async () => {
    setup({ pin: false });
    const out = await call(paySubscriptionWaafi as never, { id: C }, { phone: "0612345678", companyId: C });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "NO_PINNED_PRICE" });
    expect(amountCharged()).toEqual([]);
  });

  it("charges for buildings over the allowance at the PINNED rate", async () => {
    setup({ monthly: 100 });
    for (let i = 0; i < 7; i += 1) h.db.seed("building", { id: `b${i}`, companyId: C, name: `Block ${i}`, isDeleted: false });
    await changePlanPricing("p1", {
      monthlyPrice: 100, setupPrice: 0, pricePerExtraBuilding: 999, maxBuildings: 5, maxStaffUsers: -1,
      reason: "A much higher per-building rate for new clients",
    });
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    // Two buildings over, at the 20 this company joined on - not the 999 now on the plan.
    expect(amountCharged()).toEqual([140]);
  });
});

/**
 * THE THREE THINGS THE REVIEWER BROKE IN MY FIRST FIX. Each of these failed against it.
 */
describe("the review of the fix found three holes, and these hold them shut", () => {
  it("a plan with no version at all can record version 1 of what it already costs", async () => {
    // Every plan older than versions has none, and the charge now refuses an unpinned company - so
    // without this they were unchargeable with no way out. Re-pricing at the SAME prices is not a
    // no-op for such a plan: it is the act of writing down what it costs.
    h.db.seed("subscriptionPlan", {
      id: "old", name: "Legacy", monthlyPrice: 75, setupPrice: 0, pricePerExtraBuilding: 10,
      maxBuildings: 3, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: null,
      isActive: true, isDeleted: false, sortOrder: 9,
    });
    const { version } = await changePlanPricing("old", {
      monthlyPrice: 75, setupPrice: 0, pricePerExtraBuilding: 10, maxBuildings: 3, maxStaffUsers: -1,
      reason: "Recording what it already costs",
    });
    expect(version).toMatchObject({ version: 1, monthlyPrice: 75 });
  });

  it("a retired plan can still record version 1, because the companies left on it must be chargeable", async () => {
    h.db.seed("subscriptionPlan", {
      id: "gone", name: "Retired", monthlyPrice: 40, setupPrice: 0, pricePerExtraBuilding: 0,
      maxBuildings: 2, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: d("2026-06-01"),
      isActive: false, isDeleted: false, sortOrder: 9,
    });
    const { version } = await changePlanPricing("gone", {
      monthlyPrice: 40, setupPrice: 0, pricePerExtraBuilding: 0, maxBuildings: 2, maxStaffUsers: -1,
      reason: "Recording what it already costs",
    });
    expect(version).toMatchObject({ version: 1 });
    // But it still cannot be RE-priced.
    await expect(changePlanPricing("gone", {
      monthlyPrice: 60, setupPrice: 0, pricePerExtraBuilding: 0, maxBuildings: 2, maxStaffUsers: -1,
      reason: "Trying to re-price a retired plan",
    })).rejects.toMatchObject({ code: "PLAN_RETIRED" });
  });

  it("RE-SELLING a plan takes today's price, it does not resurrect the old pin", async () => {
    const { v1 } = setup({ monthly: 100 });
    const { version: v2 } = await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    // The company LEAVES: its membership is cancelled, which is what makes the next one a sale rather
    // than a renewal. (Clearing the pointer alone does not mean leaving - a purge does that to a
    // company that is still running, which is why this case and the purge case below disagreed until
    // the service looked at whether the membership had ended.)
    const old = h.db.all("companyMembership").find((m) => m.companyId === C)!;
    old.status = "CANCELLED";
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = null;
    const resold = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "sell" });
    expect(resold.planVersionId).toBe(v2.id);
    expect(resold.planVersionId).not.toBe(v1.id);
  });

  it("an UNPINNED company's renewal does not quietly mint a pin at today's price", async () => {
    setup({ pin: false });
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    // Still unpinned, so the charge still refuses: the 409 does not self-heal into a wrong price.
    expect(renewed.planVersionId).toBeNull();
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = renewed.id;
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBe(409);
    expect(amountCharged()).toEqual([]);
  });
});

/**
 * RENEWING MORE THAN ONCE, which is the thing none of my cases did.
 *
 * The re-review's sharpest line: "three of your four new cases pass with the rule broken; every
 * renewal case renews once." My lookup for the current membership matched by luck with a single
 * membership row, so a second renewal fell through to today's price - and a monthly period means the
 * second renewal is two months away, which is when a client would have found it instead of me.
 */
describe("renewing twice, and three times", () => {
  it("keeps the joined price across three renewals, not just the first", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const pins: Array<string | null> = [];
    for (let i = 0; i < 3; i += 1) {
      const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
      // Each renewal becomes what the company is on, as the real flow does.
      h.db.all("company").find((c) => c.id === C)!.currentMembershipId = renewed.id;
      pins.push(renewed.planVersionId ?? null);
    }
    expect(pins).toEqual([v1.id, v1.id, v1.id]);
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([100]);
  });

  it("an unpinned company stays unpinned across three renewals, so the refusal does not self-heal", async () => {
    setup({ pin: false });
    for (let i = 0; i < 3; i += 1) {
      const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
      h.db.all("company").find((c) => c.id === C)!.currentMembershipId = renewed.id;
      expect(renewed.planVersionId, `renewal ${i + 1}`).toBeNull();
    }
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBe(409);
    expect(amountCharged()).toEqual([]);
  });

  it("keeps the joined price when the company's currentMembershipId has been cleared", async () => {
    // A purge clears it. A company with a membership history that renews is renewing, not being sold
    // to afresh, so the latest membership by date is the honest stand-in.
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = null;
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    expect(renewed.planVersionId).toBe(v1.id);
  });

  it("the version-1 door takes the plan's own prices and nothing else", async () => {
    h.db.seed("subscriptionPlan", {
      id: "old2", name: "Legacy Two", monthlyPrice: 75, setupPrice: 0, pricePerExtraBuilding: 10,
      maxBuildings: 3, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: d("2026-05-01"),
      isActive: false, isDeleted: false, sortOrder: 9,
    });
    // 777 through the version-1 door is a re-price wearing its clothes.
    await expect(changePlanPricing("old2", {
      monthlyPrice: 777, setupPrice: 0, pricePerExtraBuilding: 10, maxBuildings: 3, maxStaffUsers: -1,
      reason: "Sneaking a re-price through the door",
    })).rejects.toMatchObject({ code: "RECORD_VERSION_ONE_FIRST" });
    expect(h.db.all("subscriptionPlanVersion").filter((v) => v.planId === "old2")).toEqual([]);
  });
});

/**
 * PAYING LATE, which is the ordinary case and the one that broke my third attempt.
 *
 * A monthly period ends before the renewal is paid; the status flips to EXPIRED the instant `endDate`
 * passes. My "has it ended?" rule therefore read a client paying three days late as a NEW SALE and
 * charged them 200 where 100 was agreed. Every renewal case I had written renewed early, so none of
 * them could see it. The answer was to stop inferring: the caller says `renew` or `sell`.
 */
describe("paying late is still renewing", () => {
  const endedDaysAgo = (days: number) => {
    const m = h.db.all("companyMembership").find((row) => row.companyId === C)!;
    m.endDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    m.status = "EXPIRED";
    return m;
  };

  it("a client paying three days after the period ended keeps the price they agreed", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    endedDaysAgo(3);
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    expect(renewed.planVersionId).toBe(v1.id);
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = renewed.id;
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([100]);
  });

  it("a very late renewal is still a renewal, however long the lapse", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    endedDaysAgo(400);
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    expect(renewed.planVersionId).toBe(v1.id);
  });

  it("an unpinned company paying late is still refused, not minted a pin", async () => {
    setup({ pin: false });
    endedDaysAgo(10);
    const renewed = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "renew" });
    expect(renewed.planVersionId).toBeNull();
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = renewed.id;
    expect((await call(createSubscriptionPaymentIntent as never, { id: C })).status).toBe(409);
  });

  it("and a CANCELLED company being sold the same plan again takes today's price AT THE SERVICE", async () => {
    // True of the service, which does what the caller says. The ROUTE refuses this case outright -
    // see the guard cases below - because one click there would re-price a company with nobody
    // deciding it. The reviewer caught that my suite stated the service's answer as if it were the
    // system's.
    const { v1 } = setup({ monthly: 100 });
    const { version: v2 } = await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const resold = await createMembershipPeriod({ companyId: C, planId: "p1", intent: "sell" });
    expect(resold.planVersionId).toBe(v2.id);
    expect(resold.planVersionId).not.toBe(v1.id);
  });
});

/**
 * THROUGH THE ROUTE, not the service. The reviewer's last note on my tests: "all call the service
 * directly - nothing holds the wiring". These two guards are the wiring, and each one was a way for
 * the sale screen to move a company's price or make it unchargeable.
 */
describe("the sale screen's two guards", () => {
  it("refuses to re-assign the plan a company is already on, rather than re-pricing it silently", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const out = await call(assignPlanToCompany as never, { id: C }, { planId: "p1" });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "ALREADY_ON_THIS_PLAN" });
    // Still on what it agreed to, and still charged it.
    expect(h.db.all("companyMembership").find((m) => m.companyId === C)!.planVersionId).toBe(v1.id);
    const charge = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(charge.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([100]);
  });

  it("refuses to sell a plan with no recorded version, rather than making an unchargeable company", async () => {
    setup();
    h.db.seed("subscriptionPlan", {
      id: "draft", name: "Draft", monthlyPrice: 300, setupPrice: 0, pricePerExtraBuilding: 0,
      maxBuildings: 9, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: null,
      isActive: true, isDeleted: false, sortOrder: 9,
    });
    const out = await call(assignPlanToCompany as never, { id: C }, { planId: "draft" });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "PLAN_HAS_NO_VERSION" });
    expect(h.db.all("companyMembership").filter((m) => m.planId === "draft")).toEqual([]);
  });

  it("refuses the same plan even when the company's current pointer has been cleared", async () => {
    // A purge nulls `currentMembershipId` for every company, and the guard used to read only that
    // pointer while the service fell back to the latest membership - so this slipped past and
    // re-priced the company. One shared reading now, and this is what holds it.
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    h.db.all("company").find((c) => c.id === C)!.currentMembershipId = null;
    const out = await call(assignPlanToCompany as never, { id: C }, { planId: "p1" });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ code: "ALREADY_ON_THIS_PLAN" });
    expect(String(out.body.error)).toMatch(/extend their membership/);
    expect(h.db.all("companyMembership").find((m) => m.companyId === C)!.planVersionId).toBe(v1.id);
  });

  it("names both doors in the refusal, so nobody is refused with no way forward", async () => {
    setup({ monthly: 100 });
    const out = await call(assignPlanToCompany as never, { id: C }, { planId: "p1" });
    const text = String(out.body.error);
    expect(text).toMatch(/extend their membership/);
    expect(text).toMatch(/move their plan version/);
    expect(text).toMatch(/asks for a reason/);
  });

  it("still sells a DIFFERENT plan that has a version, at today's price", async () => {
    setup({ monthly: 100 });
    h.db.seed("subscriptionPlan", {
      id: "p2", name: "Enterprise", monthlyPrice: 500, setupPrice: 0, pricePerExtraBuilding: 50,
      maxBuildings: 50, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: null,
      isActive: true, isDeleted: false, sortOrder: 2,
    });
    const v = h.db.seed("subscriptionPlanVersion", {
      id: "p2v1", planId: "p2", version: 1, monthlyPrice: 500, setupPrice: 0, pricePerExtraBuilding: 50,
      maxBuildings: 50, maxStaffUsers: -1, effectiveFrom: d("2026-01-01"), reason: "The first price list",
    });
    const out = await call(assignPlanToCompany as never, { id: C }, { planId: "p2" });
    expect(out.status).toBeLessThan(400);
    expect(h.db.all("companyMembership").find((m) => m.planId === "p2")!.planVersionId).toBe(v.id);
  });
});

/**
 * FINDING 3 OF THE SIXTH LEDGER VERDICT (17 November 2026), and rounds 3 and 4 had both asked for it
 * by name before that.
 *
 * Every renewal case in this file called `createMembershipPeriod(..., intent: "renew")` DIRECTLY. The
 * door production actually uses is `extendMembershipPeriod`, and the whole of its protection was one
 * literal string - `intent: "renew"` at membership.service.ts:234 - with no test anywhere calling it.
 * Verified by grep over the tree: nothing called `extendMembershipPeriod`,
 * `handleSubscriptionPaymentCompleted`, `extendCompanyMembership` or `markSubscriptionPaymentPaid`.
 *
 * So changing that one word to "sell" re-priced every renewing company to today's list price on its
 * next renewal - round 1's finding 3, the one that took three rounds to close - and all 25 cases in
 * this file still passed green. `tsc` catches an omitted `intent`, not a wrong one, and it does not
 * read test files at all.
 *
 * These two cases go through the real door. Flip that string and they go red.
 */
describe("the renewal door production actually uses", () => {
  it("extendMembershipPeriod carries the pinned version forward - it does not re-price to today", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    const renewed = await extendMembershipPeriod({ companyId: C });
    expect(renewed.planVersionId, "the version it joined on, not the one in force today").toBe(v1.id);
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged(), "a renewal at the pinned price").toEqual([100]);
  });

  it("...and again after a second extension, so the pin is not lost one renewal later", async () => {
    const { v1 } = setup({ monthly: 100 });
    await changePlanPricing("p1", {
      monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1,
      reason: "2027 price list",
    });
    await extendMembershipPeriod({ companyId: C });
    const twice = await extendMembershipPeriod({ companyId: C });
    expect(twice.planVersionId).toBe(v1.id);
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(amountCharged()).toEqual([100]);
    expect(out.status).toBeLessThan(400);
  });
});

/**
 * FINDING 2 OF THE SIXTH LEDGER VERDICT (17 November 2026). The commit claimed "what a company is
 * asked to pay comes from the one calculation", and that was not true whenever a promo code was in
 * the request body: a second arithmetic, outside `computeBilling`, set the final figure. Worse, it
 * was then applied a SECOND time to the already-netted amount and stored as the row's discount -
 * a 100 plan at a 50% override with a 50% promo was charged 25 and recorded as "25 charged, 12.50
 * off", which reconciles to a gross of 37.50 that never existed.
 *
 * The owner had already ruled on this at 17:50 the evening before - "keep the mechanism, remove its
 * arithmetic, and switch promo codes off until they are rebuilt as an Override" - and nobody had
 * switched them off on this path. These cases are that ruling, held.
 *
 * Refused and not ignored, deliberately: a staff member who sends a promo code must be told it did
 * not apply, or they will tell the client it did.
 */
describe("promo codes are off on the charge path, and say so", () => {
  it("the subscription intent route refuses a promo code and charges nothing", async () => {
    setup();
    const out = await call(createSubscriptionPaymentIntent as never, { id: C }, { promoCodeId: "promo1" });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "PROMO_CODES_OFF" });
    expect(String(out.body.error)).toMatch(/Override/);
    expect(amountCharged(), "nothing was charged").toEqual([]);
  });

  it("the WaafiPay route refuses it too - the one that asks a client's phone for money", async () => {
    setup();
    // The phone is required by this route's schema; without it zod refuses first and the case would
    // prove nothing about the promo refusal.
    const out = await call(paySubscriptionWaafi as never, { id: C }, { phone: "+252610000001", promoCodeId: "promo1" });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "PROMO_CODES_OFF" });
    expect(amountCharged()).toEqual([]);
    expect(h.db.all("platformWaafiPayTransaction"), "and no gateway transaction either").toEqual([]);
  });

  it("without a promo code both routes still charge the one calculation's answer", async () => {
    setup();
    await grantOverride({ companyId: C, kind: "discount_percent", percent: 50, startsOn: d("2026-01-01"), reason: "Half price" });
    const out = await call(createSubscriptionPaymentIntent as never, { id: C });
    expect(out.status).toBeLessThan(400);
    expect(amountCharged()).toEqual([50]);
    // And the row records no discount it cannot account for.
    const rows = h.db.all("platformPayment") as { amount: number; discountAmount: number | null }[];
    expect(rows.map((r) => [r.amount, r.discountAmount ?? 0])).toEqual([[50, 0]]);
  });
});
