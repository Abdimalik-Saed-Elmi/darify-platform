import { describe, expect, it } from "vitest";
import {
  canChargeUsageToOwner,
  planUsageOwnerCharge,
  resolveUsageUnit,
} from "./supply-usage-rules";

describe("resolveUsageUnit", () => {
  it("uses the Maintenance Request's Unit when the request has one", () => {
    expect(resolveUsageUnit({ chosenUnitId: null, requestUnitId: "u1" })).toBe("u1");
    expect(resolveUsageUnit({ chosenUnitId: "u1", requestUnitId: "u1" })).toBe("u1");
  });

  it("refuses a different Unit from the request's", () => {
    expect(() => resolveUsageUnit({ chosenUnitId: "u2", requestUnitId: "u1" })).toThrow(
      "Maintenance Request's Unit",
    );
  });

  it("takes the chosen Unit otherwise, or none", () => {
    expect(resolveUsageUnit({ chosenUnitId: " u3 ", requestUnitId: null })).toBe("u3");
    expect(resolveUsageUnit({ chosenUnitId: "", requestUnitId: null })).toBeNull();
    expect(resolveUsageUnit({ chosenUnitId: undefined, requestUnitId: undefined })).toBeNull();
  });
});

describe("canChargeUsageToOwner", () => {
  it("only for a Unit with an Owner", () => {
    expect(canChargeUsageToOwner({ unitId: "u1", ownerId: "o1" })).toBe(true);
    expect(canChargeUsageToOwner({ unitId: "u1", ownerId: null })).toBe(false);
    expect(canChargeUsageToOwner({ unitId: null, ownerId: null })).toBe(false);
  });
});

describe("planUsageOwnerCharge", () => {
  const draw = { totalCost: 26, hasMissingCost: false };

  it("posts nothing when not asked to charge the Owner", () => {
    expect(
      planUsageOwnerCharge({ chargeToOwner: false, unitId: "u1", ownerId: "o1", draw }),
    ).toBeNull();
  });

  it("charges the usage's batch cost to the Unit's Owner", () => {
    expect(
      planUsageOwnerCharge({ chargeToOwner: true, unitId: "u1", ownerId: "o1", draw }),
    ).toEqual({ ownerId: "o1", unitId: "u1", amount: 26 });
  });

  it("refuses without a Unit, or on a Unit with no Owner", () => {
    expect(() =>
      planUsageOwnerCharge({ chargeToOwner: true, unitId: null, ownerId: null, draw }),
    ).toThrow("Choose the Unit");
    expect(() =>
      planUsageOwnerCharge({ chargeToOwner: true, unitId: "u1", ownerId: null, draw }),
    ).toThrow("no Owner");
  });

  it("refuses when part of the stock has no cost yet (the charge would be too low)", () => {
    expect(() =>
      planUsageOwnerCharge({
        chargeToOwner: true,
        unitId: "u1",
        ownerId: "o1",
        draw: { totalCost: 4, hasMissingCost: true },
      }),
    ).toThrow("cost is missing");
  });

  it("refuses a usage that cost nothing", () => {
    expect(() =>
      planUsageOwnerCharge({
        chargeToOwner: true,
        unitId: "u1",
        ownerId: "o1",
        draw: { totalCost: 0, hasMissingCost: false },
      }),
    ).toThrow("nothing to charge");
  });
});
