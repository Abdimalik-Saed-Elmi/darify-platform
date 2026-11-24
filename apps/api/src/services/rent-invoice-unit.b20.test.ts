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

/**
 * Ruling J: a hand-made invoice trusts a running lease the way a payment trusts its invoice. Flat 8's
 * role ran from 10 August to 1 October 2026 (exclusive); today is 13 November. An invoice for November
 * on flat 8 is refused by the role unless it is raised against a lease that began while the flat was
 * in the role, is still ACTIVE or PENDING, belongs to this flat and this Company, and whose own days
 * cover every day of the invoice. The automatic makers bill such a lease; the hand screen now does too.
 */
describe("ruling J: an invoice raised against a lease the system already allowed", () => {
  const lease = (db: FakePrisma, extra: Record<string, unknown> = {}) =>
    db.seed("lease", { id: "l8", companyId: C, unitId: "flat8", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, ...extra });
  const guardL = (db: FakePrisma, unitId: string, from: string, to: string, leaseId: string | null | undefined) =>
    db.runner.$transaction((tx) => guardRentInvoiceUnit(tx, { companyId: C, unitId, periodStartDate: day(from), periodEndDate: day(to), leaseId }));
  const REFUSED = { code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 };

  it("accepts days after the role ended on a running lease that began inside the role", async () => {
    const db = world();
    lease(db);
    expect((await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8"))).code).toBe("OK");
  });

  it("refuses the same days with no lease named, or with the lease left out", async () => {
    const db = world();
    lease(db);
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", undefined))).toMatchObject(REFUSED);
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", null))).toMatchObject(REFUSED);
  });

  it("refuses the same days on a lease that began after the role ended", async () => {
    const db = world();
    lease(db, { startDate: day("2026-10-15") });
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
  });

  it("refuses the same days on a lease that began before the role did (the role was not in force on its first day)", async () => {
    const db = world();
    lease(db, { startDate: day("2026-08-01") });
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
  });

  it("refuses a period running past the lease's own end, and accepts one ending on its last day", async () => {
    const db = world();
    lease(db, { endDate: day("2026-11-15") });
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-16", "l8"))).toMatchObject(REFUSED);
    expect((await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-15", "l8"))).code).toBe("OK");
  });

  it("refuses a period beginning before the lease did, though the lease began inside the role", async () => {
    const db = world();
    lease(db, { startDate: day("2026-09-10") });
    expect(await refusal(guardL(db, "flat8", "2026-09-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
  });

  it("trusts an ACTIVE or a PENDING lease only: an expired, terminated, renewed or cancelled one is refused", async () => {
    for (const status of ["EXPIRED", "TERMINATED", "RENEWED", "CANCELLED"]) {
      const db = world();
      lease(db, { status });
      expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8")), status).toMatchObject(REFUSED);
    }
    const db = world();
    lease(db, { status: "PENDING" });
    expect((await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l8"))).code).toBe("OK");
  });

  it("does not trust an archived or a deleted lease", async () => {
    const archived = world();
    lease(archived, { isArchived: true });
    expect(await refusal(guardL(archived, "flat8", "2026-11-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
    const deleted = world();
    lease(deleted, { isDeleted: true });
    expect(await refusal(guardL(deleted, "flat8", "2026-11-01", "2026-11-30", "l8"))).toMatchObject(REFUSED);
  });

  it("does not trust another unit's lease, or another Company's, or one that does not exist", async () => {
    const db = world();
    // A perfectly good running lease, but of flat 7: it says nothing about flat 8.
    lease(db, { id: "l7", unitId: "flat7", startDate: day("2026-09-01") });
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "l7"))).toMatchObject(REFUSED);
    lease(db, { id: "lx", companyId: "c2" });
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "lx"))).toMatchObject(REFUSED);
    expect(await refusal(guardL(db, "flat8", "2026-11-01", "2026-11-30", "nope"))).toMatchObject(REFUSED);
  });

  it("leaves a unit that never held a role refused, whatever lease is named", async () => {
    const db = world();
    lease(db, { id: "l1", unitId: "flat1", startDate: day("2026-09-01") });
    expect(await refusal(guardL(db, "flat1", "2026-11-01", "2026-11-30", "l1"))).toMatchObject(REFUSED);
  });

  it("changes nothing for an invoice inside the role, or in a building with no period", async () => {
    const db = world();
    expect((await refusal(guardL(db, "flat7", "2026-11-01", "2026-11-30", "nope"))).code).toBe("OK");
    expect((await refusal(guardL(db, "w1", "2026-11-01", "2026-11-30", "nope"))).code).toBe("OK");
    expect(db.all("unitLettingGuard").map((g) => g.id)).toEqual(["flat7"]);
  });
});

/**
 * RULING K (the owner, 15 November 2026), the mirror of ruling J: "rent is genuinely owed, so allow
 * it; the Service Fee is not owed before the role, so refuse it."
 *
 * The case: a lease that began BEFORE its unit's role did — the normal shape when a building is
 * ticked into Property Management in the middle of a letting. Flat 7's role runs from 10 August
 * 2026 and is open, so the unit is managed TODAY (the clock is 13 November). A lease from 1 July
 * covers the arrears being billed. The fee half of this ruling is in `services/ruling-k.b21.test.ts`.
 */
describe("ruling K: arrears of a letting that began before the role, on a unit managed today", () => {
  const earlyLease = (db: FakePrisma, unitId: string, extra: Record<string, unknown> = {}) =>
    db.seed("lease", { id: "lk", companyId: C, unitId, isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-07-01"), endDate: null, rentAmount: 300, ...extra });
  const guardL = (db: FakePrisma, unitId: string, from: string, to: string, leaseId: string | null | undefined) =>
    db.runner.$transaction((tx) => guardRentInvoiceUnit(tx, { companyId: C, unitId, periodStartDate: day(from), periodEndDate: day(to), leaseId }));
  const REFUSED = { code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 };

  it("allows July's arrears, before the role began, on the running lease", async () => {
    const db = world();
    earlyLease(db, "flat7");
    expect((await refusal(guardL(db, "flat7", "2026-07-01", "2026-07-31", "lk"))).code).toBe("OK");
  });

  it("still refuses them with no lease named: the lease is what makes the rent owed", async () => {
    const db = world();
    earlyLease(db, "flat7");
    expect(await refusal(guardL(db, "flat7", "2026-07-01", "2026-07-31", undefined))).toMatchObject(REFUSED);
  });

  it("refuses a unit that never held a role, however early its lease began (ruling G stands)", async () => {
    const db = world();
    earlyLease(db, "flat1");
    expect(await refusal(guardL(db, "flat1", "2026-07-01", "2026-07-31", "lk"))).toMatchObject(REFUSED);
  });

  it("refuses a unit whose role has ENDED, however early its lease began (ruling J stands)", async () => {
    const db = world();
    // flat8's role ran 10 August to 1 October; today is 13 November, so it is not managed now, and
    // the lease began before the role, so ruling J's own question does not lift it either.
    earlyLease(db, "flat8");
    expect(await refusal(guardL(db, "flat8", "2026-07-01", "2026-07-31", "lk"))).toMatchObject(REFUSED);
  });

  it("refuses days the lease itself does not cover", async () => {
    const db = world();
    earlyLease(db, "flat7", { endDate: day("2026-07-20") });
    expect(await refusal(guardL(db, "flat7", "2026-07-01", "2026-07-31", "lk"))).toMatchObject(REFUSED);
  });

  it("trusts a running lease only: an archived or ended one lifts nothing", async () => {
    const db = world();
    earlyLease(db, "flat7", { status: "EXPIRED" });
    expect(await refusal(guardL(db, "flat7", "2026-07-01", "2026-07-31", "lk"))).toMatchObject(REFUSED);
  });
  it("refuses the days of a GAP between two periods, on a lease begun in the gap (nobody ruled on it)", async () => {
    const db = world();
    // Ticked, untickled, ticked again: flat 8's role ran 10 Aug to 1 Oct, and a second role opens
    // on 1 November. A lease begun in the gap, billed for the gap's days: ruling J does not lift
    // it (the role was not in force when the lease began) and ruling K must not either — those are
    // days the company deliberately was not managing. Caught by this ruling's ledger review.
    db.seed("rentalUnit", { id: "role8b", companyId: C, unitId: "flat8", effectiveFrom: day("2026-11-01"), effectiveTo: null });
    db.seed("lease", { id: "lgap", companyId: C, unitId: "flat8", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-10-15"), endDate: null, rentAmount: 300 });
    const guardL = (from: string, to: string) =>
      db.runner.$transaction((tx) => guardRentInvoiceUnit(tx, { companyId: C, unitId: "flat8", periodStartDate: day(from), periodEndDate: day(to), leaseId: "lgap" }));

    expect(await refusal(guardL("2026-10-15", "2026-10-31"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
  });
});
