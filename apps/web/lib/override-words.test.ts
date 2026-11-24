import { describe, expect, it } from "vitest";
import { overrideWords, type CompanyOverride } from "@/app/dashboard/global/(pages)/companies/_components/overrides-api";

/**
 * How an override reads to a person (item 3; the owner, PLATFORM.md section 2). The arithmetic lives
 * in the API, where it is tested against the plan versions; what is tested here is the sentence,
 * because a discount nobody can read out is a discount somebody will mis-state to a client.
 */
const o = (p: Partial<CompanyOverride>): CompanyOverride =>
  ({ id: "o1", kind: "discount_amount", amount: null, percent: null, buildings: null, startsOn: "2026-01-01T00:00:00.000Z", endsOn: null, reason: "x", createdAt: "2026-01-01T00:00:00.000Z", revokedAt: null, revokedReason: null, ...p }) as CompanyOverride;

describe("an override in words", () => {
  it("says money off, per cent off, and extra buildings", () => {
    expect(overrideWords(o({ kind: "discount_amount", amount: 30 }))).toBe("30 off every month");
    expect(overrideWords(o({ kind: "discount_percent", percent: 10 }))).toBe("10% off every month");
    expect(overrideWords(o({ kind: "extra_buildings", buildings: 3 }))).toBe("3 extra buildings");
  });

  it("says one building, not one buildings", () => {
    expect(overrideWords(o({ kind: "extra_buildings", buildings: 1 }))).toBe("1 extra building");
  });
});
