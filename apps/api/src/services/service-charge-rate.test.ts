import { describe, expect, it } from "vitest";
import { resolveServiceChargeRate } from "./service-charge-rate.service";

const twoPlusOne = { serviceChargeRate: 50 };

describe("resolveServiceChargeRate", () => {
  it("uses the Unit Type rate when the Unit has no override", () => {
    expect(
      resolveServiceChargeRate({
        unitTypeId: "t1",
        serviceChargeOverride: null,
        unitTypeCatalog: twoPlusOne,
      }),
    ).toEqual({ amount: 50, source: "UNIT_TYPE" });
  });

  it("lets a Unit override win over its Unit Type rate", () => {
    expect(
      resolveServiceChargeRate({
        unitTypeId: "t1",
        serviceChargeOverride: 35,
        unitTypeCatalog: twoPlusOne,
      }),
    ).toEqual({ amount: 35, source: "OVERRIDE" });
  });

  it("treats a 0 override as a real rate", () => {
    expect(
      resolveServiceChargeRate({
        unitTypeId: "t1",
        serviceChargeOverride: 0,
        unitTypeCatalog: twoPlusOne,
      }),
    ).toEqual({ amount: 0, source: "OVERRIDE" });
  });

  it("resolves Units without a Unit Type to NONE", () => {
    expect(
      resolveServiceChargeRate({ unitTypeId: null, unitTypeCatalog: null }),
    ).toEqual({ amount: null, source: "NONE" });
  });

  it("resolves to NONE when the Unit Type has no rate", () => {
    expect(
      resolveServiceChargeRate({
        unitTypeId: "t1",
        unitTypeCatalog: { serviceChargeRate: null },
      }),
    ).toEqual({ amount: null, source: "NONE" });
  });
});
