import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used (as owner-charge.b17.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { guardRentPaymentUnit, handEnteredRentUnitId } from "./rent-payment-unit.service";

/**
 * Brief 20, ruling G: a rent Payment typed in by hand against a Unit is judged on the day it was PAID
 * (paidAt), not today, with the lease's refusal sentence. The worlds are those of
 * business/pm/owner-charge-guard.b19.test.ts: Dayax has a Property Management period from 10 August
 * 2026; flat 7 holds an open role; flat 8's role ended on 1 October 2026; flat 1 never had one;
 * Waberi has no period. Every name and number is invented.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function world() {
  const db = new FakePrisma();
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("building", { id: "dayax", companyId: C, name: "Dayax", isDeleted: false });
  db.seed("building", { id: "waberi", companyId: C, name: "Waberi Heights", isDeleted: false });
  for (const [id, buildingId, unitNumber] of [
    ["flat1", "dayax", "1"],
    ["flat7", "dayax", "7"],
    ["flat8", "dayax", "8"],
    ["w1", "waberi", "W1"],
  ] as const) db.seed("unit", { id, companyId: C, buildingId, unitNumber, isDeleted: false });
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
  db.seed("rentalUnit", { id: "role8", companyId: C, unitId: "flat8", effectiveFrom: day("2026-08-10"), effectiveTo: day("2026-10-01") });
  return db;
}

const guard = (db: FakePrisma, unitId: string, paidAt: string) =>
  db.runner.$transaction((tx) => guardRentPaymentUnit(tx, { companyId: C, unitId, paidAt: new Date(paidAt) }));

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

describe("brief 20 G: a hand-entered rent payment and the Property Management role", () => {
  it("refuses a unit outside Property Management, by name, with the lease's code and wording", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat1", "2026-11-05T10:00:00Z"))).toEqual({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      status: 409,
      message:
        "Unit 1 is not in Property Management on the day this payment was made, so rent cannot be recorded on it here. Add the unit to Property Management on its building's page for that day first. Nothing was changed.",
    });
  });

  it("accepts a unit inside Property Management on the day paid", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat7", "2026-11-05T10:00:00Z"))).code).toBe("OK");
  });

  it("judges the day the money was paid, not today: paid inside the role's days is accepted although the unit is outside it today", async () => {
    const db = world();
    // Flat 8's role ended on 1 October; today is 13 November.
    expect((await refusal(guard(db, "flat8", "2026-09-15T10:00:00Z"))).code).toBe("OK");
    expect(await refusal(guard(db, "flat8", "2026-11-05T10:00:00Z"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
  });

  it("refuses a payment dated before the unit's role began, although the unit holds a role today", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat7", "2026-07-20T10:00:00Z"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
  });

  it("leaves a building that was never ticked in as it was, and writes nothing for it", async () => {
    const db = world();
    expect((await refusal(guard(db, "w1", "2026-11-05T10:00:00Z"))).code).toBe("OK");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  it("claims the unit's letting guard inside its own transaction when the building has a period", async () => {
    const db = world();
    await guard(db, "flat7", "2026-11-05T10:00:00Z");
    expect(db.all("unitLettingGuard").map((g) => `${g.id}:${g.version}`)).toEqual(["flat7:1"]);
  });

  // Ledger review F6: every date above is 10:00Z, where Mogadishu (UTC+3) and UTC are the same day.
  // These are not, so a regression from the Company's business day to the UTC day fails here.
  it("reads the Company's business day, not the UTC day: 01:00 local on 1 October is outside a role that ended that day", async () => {
    const db = world();
    // 22:00Z on 30 September is 01:00 on 1 October in Mogadishu: flat 8's role no longer holds. The UTC day, 30 September, would pass.
    expect(await refusal(guard(db, "flat8", "2026-09-30T22:00:00Z"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
    // 20:59Z is still 30 September in Mogadishu (23:59): in the role.
    expect((await refusal(guard(db, "flat8", "2026-09-30T20:59:00Z"))).code).toBe("OK");
  });

  it("reads the business day at the start too: 01:00 local on 10 August is inside a role that began that day", async () => {
    const db = world();
    // 22:00Z on 9 August is 01:00 on 10 August in Mogadishu: in. The UTC day, 9 August, would be refused.
    expect((await refusal(guard(db, "flat7", "2026-08-09T22:00:00Z"))).code).toBe("OK");
  });

  it("rolls the letting-guard claim back when it refuses: nothing is left written", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat1", "2026-11-05T10:00:00Z"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  it("names the unit as the lease's own refusal does when it has no number: 'This unit'", async () => {
    const db = world();
    db.seed("unit", { id: "flatX", companyId: C, buildingId: "dayax", unitNumber: null, isDeleted: false });
    expect((await refusal(guard(db, "flatX", "2026-11-05T10:00:00Z"))).message).toMatch(/^This unit is not in Property Management on the day this payment was made/);
  });

  it("judges by its own date only a payment typed in with a unit and NO invoice", () => {
    expect(handEnteredRentUnitId({ unitId: "flat1", invoice: null })).toBe("flat1");
    expect(handEnteredRentUnitId({ unitId: "flat1", invoice: { id: "inv1", unitId: "flat1" } })).toBeNull();
    expect(handEnteredRentUnitId({ unitId: undefined, invoice: null })).toBeNull();
  });
});
