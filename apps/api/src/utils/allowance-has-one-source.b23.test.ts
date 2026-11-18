import { describe, expect, it } from "vitest";

import { computeBilling, grantedExtraBuildings, type LiveOverride } from "@/services/company-override.service";
import { resolvePlanLimits } from "./plan-limit-rules";

/**
 * THE BUILDING ALLOWANCE HAS ONE SOURCE (the owner, 18 November 2026, 14:00, item 2).
 *
 *   "It is not a field on a company - it is the plan's included count plus overrides, and an
 *    override carries a reason, a date and who granted it. ... Two doors to a price means the one
 *    that asks for a reason gets skipped."
 *
 * He asked whether the company edit form writes that number directly. It does:
 * `COMPANY_UPDATE_PRISMA_KEYS` carries `maxBuildings` and `CompanyController.ts` coerces it on the
 * way in. But taking that write away uncovered something worse, which is what this file is for.
 *
 * THERE WERE TWO NUMBERS, NOT TWO DOORS TO ONE NUMBER.
 *
 *   - What a company is BILLED reads the plan's pinned `maxBuildings` PLUS its live
 *     `extra_buildings` grants (`computeBilling`). That is his model, and it was already right.
 *   - What a company is ALLOWED reads the plan's `maxBuildings` alone, or `Company.maxBuildings`
 *     when there is no plan (`resolvePlanLimits`). It never read an override at all: before this
 *     change `extra_buildings` appeared in exactly two non-test files, both of them billing.
 *
 * So a grant of three buildings, with its reason and its date and the name of whoever gave it, moved
 * the BILL and not the LIMIT. The company was charged as though it had eight included and refused
 * the sixth building. The override was the door that asked for a reason, and it was the door that
 * did nothing - which is how `maxBuildings` on the Company stayed the only thing that worked, and
 * why taking its write away without this would have left platform staff no way at all to widen an
 * allowance.
 *
 * These cases pin the two together. Each one was run against the code before the fix and failed.
 */

const PLAN = { monthlyPrice: 200, setupPrice: 0, pricePerExtraBuilding: 5, maxBuildings: 5, maxStaffUsers: 10 };
const plan = (maxBuildings: number, isActive = true) => ({
  name: "Growth",
  maxBuildings,
  maxUnits: -1,
  maxStaffUsers: 10,
  isActive,
});
const grant = (buildings: number): LiveOverride => ({ kind: "extra_buildings", amount: null, percent: null, buildings });

describe("the building allowance is the plan's included count plus its live grants", () => {
  it("PLANTED: a grant of 3 on a plan of 5 allows 8, and the bill agrees", () => {
    const granted = [grant(3)];
    const billing = computeBilling(PLAN, granted, 8);
    const limits = resolvePlanLimits({ maxBuildings: 999, currentPlan: plan(5) }, grantedExtraBuildings(granted));

    expect(billing.buildingAllowance, "the bill's allowance").toBe(8);
    expect(limits.maxBuildings, "and the limit's allowance, which used to say 5").toBe(8);
    expect(billing.buildingsOverAllowance, "eight buildings on an allowance of eight is nothing over").toBe(0);
    expect(billing.extraBuildingCharge).toBe(0);
  });

  it("PLANTED: the ninth building is over the allowance on both sides", () => {
    const granted = [grant(3)];
    const billing = computeBilling(PLAN, granted, 9);
    const limits = resolvePlanLimits({ maxBuildings: 999, currentPlan: plan(5) }, grantedExtraBuildings(granted));

    expect(limits.maxBuildings).toBe(8);
    expect(billing.buildingsOverAllowance, "one over").toBe(1);
    expect(billing.extraBuildingCharge, "at the pinned rate").toBe(5);
  });

  it("PLANTED: with no grant the limit is the plan's own count, and the Company field is ignored", () => {
    /*
     * `Company.maxBuildings` is deliberately NOT consulted while a plan is active, and this case is
     * here so that the field's removal from the edit form cannot be mistaken for a behaviour change
     * on this path: 999 on the Company has never widened a planned company's allowance.
     */
    const limits = resolvePlanLimits({ maxBuildings: 999, currentPlan: plan(5) }, grantedExtraBuildings([]));
    expect(limits.maxBuildings).toBe(5);
    expect(computeBilling(PLAN, [], 5).buildingAllowance).toBe(5);
  });

  it("PLANTED: a negative grant is not a smaller allowance, on the limit side too", () => {
    /*
     * The clamp `computeBilling` already carries, now on the limit as well. A row written before the
     * writer refused negatives must not be able to REDUCE what a company may hold - that would
     * refuse a building the company already has, which is the uglier half of the 17 November defect.
     */
    const granted = [grant(-6)];
    expect(computeBilling(PLAN, granted, 3).buildingAllowance, "the bill clamps per row").toBe(5);
    expect(resolvePlanLimits({ maxBuildings: 999, currentPlan: plan(5) }, grantedExtraBuildings(granted)).maxBuildings).toBe(5);
  });

  it("PLANTED: a raw negative handed straight to the limit is clamped", () => {
    /*
     * `grantedExtraBuildings` clamps per row, so every case above reaches `resolvePlanLimits`
     * through a number that is already >= 0 - which left the clamp inside it unproved: planting it
     * away reddened nothing. The parameter is exported and public, so a caller that sums its own
     * figure can still hand it a negative, and a negative there would REFUSE a building the company
     * already holds. Reached directly, as that caller would.
     */
    expect(resolvePlanLimits({ maxBuildings: 999, currentPlan: plan(5) }, -6).maxBuildings).toBe(5);
    expect(resolvePlanLimits({ maxBuildings: 5, currentPlan: null }, -6).maxBuildings).toBe(5);
  });

  it("PLANTED: unlimited stays unlimited, and a grant cannot turn it into a number", () => {
    const granted = [grant(3)];
    const billing = computeBilling({ ...PLAN, maxBuildings: -1 }, granted, 400);
    const limits = resolvePlanLimits({ maxBuildings: 5, currentPlan: plan(-1) }, grantedExtraBuildings(granted));

    expect(billing.unlimitedBuildings).toBe(true);
    expect(billing.buildingAllowance).toBe(-1);
    expect(billing.buildingsOverAllowance).toBe(0);
    expect(limits.maxBuildings, "-1 is the sentinel every reader takes as unlimited").toBe(-1);
  });

  it("PLANTED: without an active plan a grant still widens the fallback", () => {
    /*
     * A company with no plan falls back to `Company.maxBuildings` (default 5). A grant has to reach
     * that too, or the one case where the Company field is still the source is the one case where
     * the override cannot help - and platform staff would be sent back to the write being removed.
     */
    const granted = [grant(2)];
    const limits = resolvePlanLimits({ maxBuildings: 5, currentPlan: null }, grantedExtraBuildings(granted));
    expect(limits.maxBuildings).toBe(7);
    expect(limits.hasActivePlan).toBe(false);
  });
});
