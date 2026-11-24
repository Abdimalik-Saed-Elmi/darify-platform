import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PLANS AS DATA, AND THE FOUR RULES THAT CAME WITH THEM (the owner, PLATFORM.md section 3, built
 * 16 November 2026 on his note of 05:10).
 *
 *   1. "A plan in use cannot be deleted, only retired - new companies cannot pick it, existing
 *      companies keep it."
 *   2. "Changing a plan's price does not silently change what a company pays. A price change creates
 *      a new version; existing companies stay on the version they joined on until somebody moves
 *      them, deliberately, with a date. The day someone edits the Growth plan to please one client,
 *      every other Growth client changes too."
 *   3. "Every plan shows how many companies are on it, on the same screen."
 *   4. "Discounts are overrides on a company, never a new secret plan."  (item 3, not this file)
 *
 * Rule 2 is the one worth the most care, so the middle case here does the whole thing: a company
 * joins on version 1, the price doubles, and the company is still on version 1 afterwards - with
 * the plan's own mirror showing the new price, because that is what a NEW company would be sold.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  changePlanPricing,
  createPlan,
  getPlan,
  listPlansWithMatrix,
  listSellablePlans,
  movePlanVersion,
  PlanRuleError,
  retirePlan,
  unretirePlan,
  updatePlanIdentity,
} from "./subscription-plan.service";

const PRICING = { monthlyPrice: 100, setupPrice: 250, pricePerExtraBuilding: 20, maxBuildings: 5, maxStaffUsers: -1 };

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
});

describe("plans as data", () => {
  it("a new plan is its own first version, so a priced plan always has a version behind it", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING, reason: "The first price list" });
    expect(plan).toMatchObject({ name: "Growth", monthlyPrice: 100, pricePerExtraBuilding: 20, currentVersion: 1 });
    const versions = h.db.all("subscriptionPlanVersion");
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ planId: plan.id, version: 1, monthlyPrice: 100, reason: "The first price list" });
  });

  it("refuses a second plan with the same name", async () => {
    await createPlan({ name: "Growth", ...PRICING });
    await expect(createPlan({ name: "Growth", ...PRICING })).rejects.toMatchObject({ code: "NAME_TAKEN" });
  });

  it("RULE 2: a price change appends a version and does NOT move what a company already pays", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING, reason: "The first price list" });
    const v1 = h.db.all("subscriptionPlanVersion")[0];
    // A company joins on version 1.
    h.db.seed("company", { id: "c1", name: "Hamar Homes", currentPlanId: plan.id, isDeleted: false });
    const membership = h.db.seed("companyMembership", { id: "m1", companyId: "c1", planId: plan.id, planVersionId: v1.id, status: "active" });

    const { plan: after, version } = await changePlanPricing(plan.id, { ...PRICING, monthlyPrice: 200, reason: "2027 price list" });

    expect(version).toMatchObject({ version: 2, monthlyPrice: 200, reason: "2027 price list" });
    expect(after).toMatchObject({ monthlyPrice: 200, currentVersion: 2 });
    // The company has not moved, and that is the whole rule.
    expect(h.db.all("companyMembership").find((m) => m.id === membership.id)!.planVersionId).toBe(v1.id);
    expect(h.db.all("subscriptionPlanVersion").find((v) => v.id === v1.id)).toMatchObject({ monthlyPrice: 100 });
    expect(h.db.all("subscriptionPlanVersion")).toHaveLength(2);
  });

  it("a price change needs a reason, and an unchanged price is refused rather than versioned", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING });
    await expect(changePlanPricing(plan.id, { ...PRICING, monthlyPrice: 200, reason: "  " })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(changePlanPricing(plan.id, { ...PRICING, reason: "No actual change" })).rejects.toMatchObject({ code: "NO_CHANGE" });
    expect(h.db.all("subscriptionPlanVersion")).toHaveLength(1);
  });

  it("moving one company to another version is deliberate, needs a reason, and cannot cross plans", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING });
    const v1 = h.db.all("subscriptionPlanVersion")[0];
    const { version: v2 } = await changePlanPricing(plan.id, { ...PRICING, monthlyPrice: 200, reason: "2027 price list" });
    const other = await createPlan({ name: "Starter", ...PRICING, monthlyPrice: 40 });
    const otherV1 = h.db.all("subscriptionPlanVersion").find((v) => v.planId === other.id)!;
    h.db.seed("companyMembership", { id: "m1", companyId: "c1", planId: plan.id, planVersionId: v1.id, status: "active" });

    await expect(movePlanVersion({ membershipId: "m1", planVersionId: v2.id, reason: "" })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(movePlanVersion({ membershipId: "m1", planVersionId: otherV1.id, reason: "Wrong plan" })).rejects.toMatchObject({ code: "NOT_THIS_PLANS_VERSION" });
    const moved = await movePlanVersion({ membershipId: "m1", planVersionId: v2.id, reason: "Agreed at renewal" });
    expect(moved.planVersionId).toBe(v2.id);
  });

  it("RULE 1: a plan in use is retired, not deleted - and the companies on it keep it", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING });
    h.db.seed("company", { id: "c1", name: "Hamar Homes", currentPlanId: plan.id, isDeleted: false });

    const { plan: retired, companiesKeepingIt } = await retirePlan(plan.id);
    expect(retired.retiredAt).toBeTruthy();
    expect(companiesKeepingIt).toBe(1);
    // Still there, not deleted, and the company still points at it.
    expect(h.db.all("subscriptionPlan")).toHaveLength(1);
    expect(h.db.all("company")[0].currentPlanId).toBe(plan.id);
    // And it is off the list a new company may be sold.
    expect((await listSellablePlans()).map((p) => p.id)).toEqual([]);
    await expect(retirePlan(plan.id)).rejects.toMatchObject({ code: "NO_CHANGE" });
    // A retired plan's price cannot be changed: make a new plan instead.
    await expect(changePlanPricing(plan.id, { ...PRICING, monthlyPrice: 300, reason: "x" })).rejects.toMatchObject({ code: "PLAN_RETIRED" });
    expect((await unretirePlan(plan.id)).retiredAt).toBeNull();
    expect((await listSellablePlans()).map((p) => p.name)).toEqual(["Growth"]);
  });

  it("RULE 3: the list says how many companies are on each plan", async () => {
    const growth = await createPlan({ name: "Growth", ...PRICING });
    await createPlan({ name: "Starter", ...PRICING, monthlyPrice: 40 });
    h.db.seed("company", { id: "c1", name: "A", currentPlanId: growth.id, isDeleted: false });
    h.db.seed("company", { id: "c2", name: "B", currentPlanId: growth.id, isDeleted: false });
    h.db.seed("company", { id: "c3", name: "C", currentPlanId: growth.id, isDeleted: true }); // deleted: not counted

    const { plans } = await listPlansWithMatrix();
    expect(plans.map((p) => [p.name, p.companiesOnPlan, p.retired])).toEqual([
      ["Growth", 2, false],
      ["Starter", 0, false],
    ]);
    expect((await getPlan(growth.id)).companiesOnPlan).toBe(2);
  });

  it("a company joining after a price change is pinned to the NEW version, not the first", async () => {
    // The other half of rule 2: the ones already on it keep what they joined on, and the next one
    // through the door pays today's price.
    const { createMembershipPeriod } = await import("@/services/membership.service");
    const plan = await createPlan({ name: "Growth", ...PRICING });
    const v1 = h.db.all("subscriptionPlanVersion")[0];
    const { version: v2 } = await changePlanPricing(plan.id, { ...PRICING, monthlyPrice: 200, reason: "2027 price list" });
    h.db.seed("company", { id: "c9", name: "Late Arrival", isDeleted: false });

    // A new company being put on the plan is a SALE, and says so: the parameter became required when
    // three attempts to infer it were all wrong. This call was the one stale signature the type-check
    // measurement found, and it passed because the tests sit outside tsc's project.
    const membership = await createMembershipPeriod({ companyId: "c9", planId: plan.id, intent: "sell" });

    expect(membership.planVersionId).toBe(v2.id);
    expect(membership.planVersionId).not.toBe(v1.id);
  });

  it("the name and the order can be edited without touching a price or making a version", async () => {
    const plan = await createPlan({ name: "Growth", ...PRICING });
    const renamed = await updatePlanIdentity(plan.id, { name: "Growth 2027", sortOrder: 3 });
    expect(renamed).toMatchObject({ name: "Growth 2027", sortOrder: 3, monthlyPrice: 100, currentVersion: 1 });
    expect(h.db.all("subscriptionPlanVersion")).toHaveLength(1);
  });

  it("an unknown plan is a 404-shaped rule error everywhere, not a crash", async () => {
    const id = "665f0000000000000000c0ff";
    for (const call of [
      () => getPlan(id),
      () => updatePlanIdentity(id, { name: "x" }),
      () => changePlanPricing(id, { ...PRICING, reason: "x" }),
      () => retirePlan(id),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(PlanRuleError);
    }
  });
});
