import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { saveUnitFeeSettings } from "./unit-fee-settings.service";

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
});
