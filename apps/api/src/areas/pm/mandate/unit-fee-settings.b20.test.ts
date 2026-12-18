import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { feeWriteRaisesCharge, saveUnitFeeSettings } from "./unit-fee-settings.service";
import { unitFeeSettingsUpsertSchema } from "@/validation/admin/owner/OwnerFinanceValidation";

/**
 * Brief 20, ruling G: setting or changing a fee on a Unit outside Property Management is refused with
 * the lease's code and wording; the same write on a Unit inside it is accepted. Dayax has a period from
 * 10 August 2026; flat 7 holds an open role, flat 1 none; Waberi has no period. The request carries no
 * effective date, so today in the Company's zone decides. Every name and number is invented.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const TERMS = { serviceFeeType: "PERCENTAGE" as const, serviceFeeValue: 10, additionalFees: [] };

function world() {
  const db = new FakePrisma();
  db.defaults.unitFeeSettings = { isDeleted: false };
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("building", { id: "dayax", companyId: C, name: "Dayax", isDeleted: false });
  db.seed("building", { id: "waberi", companyId: C, name: "Waberi Heights", isDeleted: false });
  for (const [id, buildingId, unitNumber] of [
    ["flat1", "dayax", "1"],
    ["flat7", "dayax", "7"],
    ["w1", "waberi", "W1"],
  ] as const) {
    db.seed("unit", { id, companyId: C, buildingId, unitNumber, isDeleted: false });
    // An open Mandate each, so no Mandate has to be opened here (ensureOpenMandate finds it).
    db.seed("managementMandate", { id: `m-${id}`, companyId: C, unitId: id, isActive: true, isDeleted: false });
  }
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
  return db;
}

const save = (db: FakePrisma, unitId: string, terms = TERMS) => db.runner.$transaction((tx) => saveUnitFeeSettings(tx, { companyId: C, unitId, terms }));

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; message: string };
    return { code: err.code, status: err.statusCode, message: err.message };
  }
  return { code: "OK", status: 200, message: "" };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 20 G: the fee-settings write and the Property Management role", () => {
  it("refuses a unit outside Property Management with the lease's code and wording, and writes no fee row", async () => {
    const db = world();
    expect(await refusal(save(db, "flat1"))).toEqual({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      status: 409,
      message: "Unit 1 is not in Property Management, so a fee cannot be set on it. Add the unit to Property Management on its building's page first. Nothing was changed.",
    });
    expect(db.all("unitFeeSettings")).toEqual([]);
  });

  it("accepts a unit inside Property Management and writes the fee row under its Mandate", async () => {
    const db = world();
    const out = await save(db, "flat7");
    expect(out.existing).toBeNull();
    expect(db.all("unitFeeSettings")).toMatchObject([{ unitId: "flat7", mandateId: "m-flat7", serviceFeeType: "PERCENTAGE", serviceFeeValue: 10 }]);
  });

  it("changes an existing fee row on a unit inside, and refuses the same change outside", async () => {
    const db = world();
    db.seed("unitFeeSettings", { id: "fee7", companyId: C, unitId: "flat7", mandateId: "m-flat7", serviceFeeType: "PERCENTAGE", serviceFeeValue: 5, additionalFees: [] });
    db.seed("unitFeeSettings", { id: "fee1", companyId: C, unitId: "flat1", mandateId: "m-flat1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 5, additionalFees: [] });
    expect((await refusal(save(db, "flat7"))).code).toBe("OK");
    expect(await refusal(save(db, "flat1"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    const rows = Object.fromEntries(db.all("unitFeeSettings").map((r) => [r.id as string, r.serviceFeeValue]));
    expect(rows).toEqual({ fee7: 10, fee1: 5 });
  });

  it("leaves a building that was never ticked in as it was", async () => {
    const db = world();
    expect((await refusal(save(db, "w1"))).code).toBe("OK");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  // Ledger review F5: a write that lowers or clears a charge on a unit outside the role is allowed.
  describe("on a unit outside the role that already carries a fee row", () => {
    const withRow = (value = 5, additionalFees: unknown[] = []) => {
      const db = world();
      db.seed("unitFeeSettings", { id: "fee1", companyId: C, unitId: "flat1", mandateId: "m-flat1", serviceFeeType: "PERCENTAGE", serviceFeeValue: value, additionalFees });
      return db;
    };
    const fee1 = (db: FakePrisma) => db.all("unitFeeSettings").find((r) => r.id === "fee1")!;

    it("allows lowering the service fee and clearing it to nothing", async () => {
      const db = withRow(5);
      expect((await refusal(save(db, "flat1", { ...TERMS, serviceFeeValue: 3 }))).code).toBe("OK");
      expect(fee1(db).serviceFeeValue).toBe(3);
      expect((await refusal(save(db, "flat1", { ...TERMS, serviceFeeValue: 0 }))).code).toBe("OK");
      expect(fee1(db).serviceFeeValue).toBe(0);
    });

    it("refuses raising the service fee, changing its kind, or adding a named fee", async () => {
      expect(await refusal(save(withRow(5), "flat1", { ...TERMS, serviceFeeValue: 8 }))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
      expect(await refusal(save(withRow(5), "flat1", { ...TERMS, serviceFeeType: "FIXED", serviceFeeValue: 5 }))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
      const added = { ...TERMS, serviceFeeValue: 5, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 20 }] };
      expect(await refusal(save(withRow(5), "flat1", added))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
    });

    it("reads named fees one by one: lowering one while keeping another is allowed, raising either is refused", async () => {
      const stored = [{ name: "Cleaning", type: "FIXED", value: 20 }, { name: "Security", type: "FIXED", value: 10 }];
      const db = withRow(5, stored);
      const lowered = { ...TERMS, serviceFeeValue: 5, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 15 }, { name: "Security", type: "FIXED", value: 10 }] };
      expect((await refusal(save(db, "flat1", lowered))).code).toBe("OK");
      const raisedOne = { ...TERMS, serviceFeeValue: 1, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 15 }, { name: "Security", type: "FIXED", value: 11 }] };
      expect(await refusal(save(db, "flat1", raisedOne))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
    });

    it("leaves the row as it was when the write is refused", async () => {
      const db = withRow(5);
      await refusal(save(db, "flat1", { ...TERMS, serviceFeeValue: 8 }));
      expect(fee1(db).serviceFeeValue).toBe(5);
    });
  });

  it("allows a write that creates no charge on a unit with no row (all zero)", async () => {
    const db = world();
    expect((await refusal(save(db, "flat1", { ...TERMS, serviceFeeValue: 0 }))).code).toBe("OK");
  });

  it("rolls the letting-guard claim back when it refuses: nothing is left written", async () => {
    const db = world();
    expect((await refusal(save(db, "flat1"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  it("names the unit as the lease's own refusal does when it has no number: 'This unit'", async () => {
    const db = world();
    db.seed("unit", { id: "flatX", companyId: C, buildingId: "dayax", unitNumber: null, isDeleted: false });
    db.seed("managementMandate", { id: "m-flatX", companyId: C, unitId: "flatX", isActive: true, isDeleted: false });
    expect((await refusal(save(db, "flatX"))).message).toMatch(/^This unit is not in Property Management, so a fee cannot be set on it/);
  });

  it("feeWriteRaisesCharge: no row and a positive fee raises; an equal write raises nothing", () => {
    expect(feeWriteRaisesCharge(null, TERMS)).toBe(true);
    expect(feeWriteRaisesCharge({ serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] }, TERMS)).toBe(false);
  });

  // Ledger re-check N2: one OTHER_FEE is posted per entry, so entries sharing a name charge their sum.
  it("feeWriteRaisesCharge sums entries of one name: doubling a fee raises it, and two of forty replacing one of fifty raises it", () => {
    const stored = (fees: unknown[]) => ({ serviceFeeType: "PERCENTAGE", serviceFeeValue: 0, additionalFees: fees });
    const fee = (value: number) => ({ name: "Cleaning", type: "FIXED", value });
    const terms = (fees: unknown[]) => ({ ...TERMS, serviceFeeValue: 0, additionalFees: fees as never });
    expect(feeWriteRaisesCharge(stored([fee(50)]), terms([fee(50), fee(50)]))).toBe(true);
    expect(feeWriteRaisesCharge(stored([fee(50)]), terms([fee(40), fee(40)]))).toBe(true);
    expect(feeWriteRaisesCharge(stored([fee(50)]), terms([fee(30), fee(20)]))).toBe(false);
    expect(feeWriteRaisesCharge(stored([fee(50), fee(50)]), terms([fee(60)]))).toBe(false);
    expect(feeWriteRaisesCharge(stored([fee(50), fee(50)]), terms([fee(101)]))).toBe(true);
  });

  it("refuses, on a unit outside the role, a write that doubles a named fee", async () => {
    const db = world();
    db.seed("unitFeeSettings", { id: "fee1", companyId: C, unitId: "flat1", mandateId: "m-flat1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 0, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 50 }] });
    const doubled = { ...TERMS, serviceFeeValue: 0, additionalFees: [{ name: "Cleaning", type: "FIXED", value: 50 }, { name: "Cleaning", type: "FIXED", value: 50 }] };
    expect(await refusal(save(db, "flat1", doubled))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
  });

  it("refuses two fees of one name in the request itself, in plain words", () => {
    const dup = { additionalFees: [{ name: "Cleaning", type: "FIXED", value: 40 }, { name: "Cleaning", type: "FIXED", value: 40 }] };
    const out = unitFeeSettingsUpsertSchema.safeParse(dup);
    expect(out.success).toBe(false);
    expect(out.error?.issues[0].message).toBe('"Cleaning" is listed more than once. Give each fee its own name, or add the amounts into one fee.');
    expect(unitFeeSettingsUpsertSchema.safeParse({ additionalFees: [{ name: "Cleaning", type: "FIXED", value: 40 }, { name: "Security", type: "FIXED", value: 40 }] }).success).toBe(true);
  });

  // Owner ruling 6 (batch 2, 17 December 2026, #207): the request refuses what PostgreSQL's CHECK refuses, as a 400.
  it("refuses a percentage Service Fee above 100, and only a percentage", () => {
    for (const v of [100.01, 150, "150"]) {
      const out = unitFeeSettingsUpsertSchema.safeParse({ serviceFeeType: "PERCENTAGE", serviceFeeValue: v });
      expect(out.success).toBe(false);
      expect(out.error?.issues[0]).toMatchObject({ path: ["serviceFeeValue"], message: "A percentage Service Fee cannot be more than 100." });
    }
    expect(unitFeeSettingsUpsertSchema.safeParse({ serviceFeeValue: 101 }).success).toBe(false); // the type defaults to PERCENTAGE
    expect(unitFeeSettingsUpsertSchema.safeParse({ serviceFeeType: "PERCENTAGE", serviceFeeValue: 100 }).success).toBe(true);
    expect(unitFeeSettingsUpsertSchema.safeParse({ serviceFeeType: "FIXED", serviceFeeValue: 150 }).success).toBe(true);
  });

  // Ledger re-check F6: the day the guard judges is today in the Company's zone.
  it("judges today in the Company's zone: a role beginning today (local) is in, one beginning later is not, one that has ended is not", async () => {
    const db = world();
    for (const [id, from, to] of [["flat9", "2026-11-13", null], ["flat10", "2026-12-01", null], ["flat8", "2026-08-10", "2026-10-01"]] as const) {
      db.seed("unit", { id, companyId: C, buildingId: "dayax", unitNumber: id, isDeleted: false });
      db.seed("managementMandate", { id: `m-${id}`, companyId: C, unitId: id, isActive: true, isDeleted: false });
      db.seed("rentalUnit", { id: `role-${id}`, companyId: C, unitId: id, effectiveFrom: day(from), effectiveTo: to ? day(to) : null });
    }
    // 22:00Z on 12 November is 01:00 on 13 November in Mogadishu: a role dated 13 November is in force; the UTC day would refuse it.
    vi.setSystemTime(new Date("2026-11-12T22:00:00Z"));
    expect((await refusal(save(db, "flat9"))).code).toBe("OK");
    expect((await refusal(save(db, "flat10"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
    expect((await refusal(save(db, "flat8"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
  });
});
