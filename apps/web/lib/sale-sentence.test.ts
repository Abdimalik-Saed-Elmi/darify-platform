import { describe, expect, it } from "vitest";
import { saleSentence, type PlanRow, type SaleOverride } from "@/app/dashboard/global/(pages)/companies/(pages)/new/sale-sentence";

/**
 * THE SENTENCE A CLIENT IS TOLD (the owner, PLATFORM.md section 5): "in one paragraph in plain
 * language, what this company will pay and what they will get - because that is the sentence that
 * will be repeated to the client, and it should come from the system rather than from memory."
 *
 * Which is exactly why it is tested: a sentence read out to a client is a promise, and the one
 * thing worse than no paragraph is a wrong one.
 */
const plan = (p: Partial<PlanRow> = {}): PlanRow => ({
  id: "p1", name: "Growth", monthlyPrice: 100, setupPrice: 250, pricePerExtraBuilding: 20,
  maxBuildings: 5, maxStaffUsers: -1, isActive: true, ...p,
});
const none: SaleOverride = { kind: "", amount: "", percent: "", buildings: "", reason: "" };

describe("what this company will pay, in words", () => {
  it("says the price, the setup, the buildings included and what one more costs", () => {
    const s = saleSentence(plan(), none, "");
    expect(s).toContain("Growth: 100 a month");
    expect(s).toContain("plus 250 once, to set up");
    expect(s).toContain("5 buildings included");
    expect(s).toContain("20 a month for each building after that");
    expect(s).toContain("unlimited staff logins");
  });

  it("works a percentage discount into the figure and says what the list price was", () => {
    const s = saleSentence(plan(), { ...none, kind: "discount_percent", percent: "25", reason: "Introductory" }, "");
    expect(s).toContain("Growth: 75 a month");
    expect(s).toContain("after 25% off the 100 list price");
    expect(s).toContain("Agreed because: Introductory.");
  });

  it("works money off into the figure, and never goes below zero", () => {
    expect(saleSentence(plan(), { ...none, kind: "discount_amount", amount: "30" }, "")).toContain("Growth: 70 a month");
    expect(saleSentence(plan(), { ...none, kind: "discount_amount", amount: "500" }, "")).toContain("Growth: 0 a month");
  });

  it("adds agreed buildings to the allowance and says where they came from", () => {
    const s = saleSentence(plan(), { ...none, kind: "extra_buildings", buildings: "3" }, "");
    expect(s).toContain("8 buildings included");
    expect(s).toContain("5 on the plan and 3 agreed");
  });

  it("says unlimited rather than a negative number", () => {
    const s = saleSentence(plan({ maxBuildings: -1, maxStaffUsers: 3 }), none, "");
    expect(s).toContain("unlimited buildings");
    expect(s).toContain("3 staff logins");
    expect(s).not.toContain("-1");
  });

  it("says a trial end date does not switch anything off", () => {
    const s = saleSentence(plan(), none, "2026-12-01");
    expect(s).toContain("The trial ends on 2026-12-01");
    expect(s).toContain("nothing is switched off on that date");
  });

  it("says plainly when no plan is being assigned", () => {
    expect(saleSentence(undefined, none, "")).toContain("No plan is being assigned");
  });

  it("reads as one sentence, not a list of fragments", () => {
    const s = saleSentence(plan(), { ...none, kind: "discount_percent", percent: "10", reason: "Three at once" }, "");
    expect(s).not.toContain(", and ");
    expect(s).not.toContain(", with ");
    expect(s.endsWith("Agreed because: Three at once.")).toBe(true);
  });
});
