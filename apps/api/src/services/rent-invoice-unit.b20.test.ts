import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used (as rent-payment-unit.b20.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { guardRentInvoiceUnit } from "./rent-invoice-unit.service";
import { invoiceCreateSchema, invoiceUpdateSchema } from "@/validation/admin/financial/FinancialValidation";

/**
 * Brief 20, the third door of ruling G: a hand-made tenant rent Invoice is judged on its OWN days
 * (periodStartDate to periodEndDate), with the lease's code and wording. Dayax has a Property
 * Management period from 10 August 2026; flat 7 holds an open role; flat 8's role ended on 1 October
 * 2026; flat 1 never had one; Waberi has no period. Every name and number is invented.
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

const guard = (db: FakePrisma, unitId: string, from: string, to: string) =>
  db.runner.$transaction((tx) => guardRentInvoiceUnit(tx, { companyId: C, unitId, periodStartDate: day(from), periodEndDate: day(to) }));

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

describe("brief 20 G: a hand-made rent invoice and the Property Management role", () => {
  it("refuses a unit outside Property Management, by name, with the lease's code and wording", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat1", "2026-11-01", "2026-11-30"))).toEqual({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      status: 409,
      message:
        "Unit 1 is not in Property Management for the days of this invoice, so rent cannot be invoiced on it. Add the unit to Property Management on its building's page for those days first. Nothing was changed.",
    });
  });

  it("accepts a unit inside Property Management for the invoice's days", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat7", "2026-11-01", "2026-11-30"))).code).toBe("OK");
  });

  it("judges the invoice's days, not today: a period wholly inside the role's days is accepted although the unit is outside the role today", async () => {
    const db = world();
    // Flat 8's role ended on 1 October; today is 13 November.
    expect((await refusal(guard(db, "flat8", "2026-09-01", "2026-09-30"))).code).toBe("OK");
  });

  it("refuses a period running past the role's end", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat8", "2026-09-15", "2026-10-15"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
  });

  it("refuses a period beginning before the role began, although the unit holds a role today", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat7", "2026-07-15", "2026-08-14"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
  });

  it("leaves a building that was never ticked in as it was, and writes nothing for it", async () => {
    const db = world();
    expect((await refusal(guard(db, "w1", "2026-11-01", "2026-11-30"))).code).toBe("OK");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  // Ledger review F6.
  it("pins the inclusive last day exactly: a period ending on the role's last day is accepted, one day more is refused", async () => {
    const db = world();
    // Flat 8's role ends on 1 October (exclusive), so 30 September is its last day in force.
    expect((await refusal(guard(db, "flat8", "2026-09-30", "2026-09-30"))).code).toBe("OK");
    expect((await refusal(guard(db, "flat8", "2026-09-01", "2026-09-30"))).code).toBe("OK");
    expect(await refusal(guard(db, "flat8", "2026-09-01", "2026-10-01"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
    expect(await refusal(guard(db, "flat8", "2026-10-01", "2026-10-01"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
  });

  it("rolls the letting-guard claim back when it refuses: nothing is left written", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat1", "2026-11-01", "2026-11-30"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  it("names the unit as the lease's own refusal does when it has no number: 'This unit'", async () => {
    const db = world();
    db.seed("unit", { id: "flatX", companyId: C, buildingId: "dayax", unitNumber: null, isDeleted: false });
    expect((await refusal(guard(db, "flatX", "2026-11-01", "2026-11-30"))).message).toMatch(/^This unit is not in Property Management for the days of this invoice/);
  });

  // Ledger review F3: the period dates are calendar days, whatever offset or time of day was sent.
  it("reads an invoice's period dates as the calendar date written, on create and on update", () => {
    const base = { tenantId: "t1", unitId: "u1", dueDate: "2026-11-05", includeRent: true, rentAmount: 100 };
    const created = invoiceCreateSchema.parse({ ...base, periodStartDate: "2026-11-01T00:00:00+03:00", periodEndDate: "2026-11-30" });
    expect(created.periodStartDate.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(created.periodEndDate.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    const updated = invoiceUpdateSchema.parse({ periodStartDate: "2026-11-01T00:00:00.000Z", periodEndDate: "2026-11-30T23:30:00-05:00" });
    expect(updated.periodStartDate?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(updated.periodEndDate?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(invoiceUpdateSchema.safeParse({ periodStartDate: "2026-02-30" }).success).toBe(false);
    // Date.UTC maps years 0 to 99 into the 1900s; that must not pass as a real date.
    expect(invoiceUpdateSchema.safeParse({ periodStartDate: "0099-01-01" }).success).toBe(false);
    expect(invoiceUpdateSchema.parse({ notes: "x" }).periodStartDate).toBeUndefined();
  });
});
