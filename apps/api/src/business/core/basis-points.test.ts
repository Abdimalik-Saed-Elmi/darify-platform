import { describe, expect, it } from "vitest";
import { formatBasisPointsPercent } from "./basis-points";
import { plainStateLabel } from "@/business/sales/state-labels";

describe("formatBasisPointsPercent (round 10 H4)", () => {
  it("shows percent with up to two decimals", () => {
    expect(formatBasisPointsPercent(10_000)).toBe("100%");
    expect(formatBasisPointsPercent(7000)).toBe("70%");
    expect(formatBasisPointsPercent(3333)).toBe("33.33%");
    expect(formatBasisPointsPercent(9999)).toBe("99.99%");
    expect(formatBasisPointsPercent(10_001)).toBe("100.01%");
    expect(formatBasisPointsPercent(1250)).toBe("12.5%");
    expect(formatBasisPointsPercent(1)).toBe("0.01%");
    expect(formatBasisPointsPercent(0)).toBe("0%");
    expect(formatBasisPointsPercent(Number.NaN)).toBe("0%");
  });
});

describe("plainStateLabel (round 10 H4)", () => {
  it("names a listing or deal state in words", () => {
    expect(plainStateLabel("UNDER_OFFER")).toBe("Under offer");
    expect(plainStateLabel("SOLD")).toBe("Sold");
    expect(plainStateLabel("FALLEN_THROUGH")).toBe("Fallen through");
    expect(plainStateLabel("")).toBe("");
  });
});
