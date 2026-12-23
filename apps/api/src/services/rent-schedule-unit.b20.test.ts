import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used (as rent-payment-unit.b20.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { guardRentScheduleUnit, rentSchedulePeriodMoved } from "./rent-schedule-unit.service";

/**
 * Ruling C (the owner, 14 November 2026): "A hand-made rent schedule on a flat not in Property
 * Management — refuse it. Same rule, same refusal sentence as a lease."
 *
 * The world is the one rulings G and J are tested in (business/pm/owner-charge-guard.b19.test.ts):
 * Dayax has a Property Management period from 10 August 2026; flat 7 holds an open role; flat 8's
 * role ended on 1 October 2026; flat 1 never had one; Waberi has no period at all. Every name and
 * number is invented.
 *
 * A schedule row is judged on THE DAYS OF ITS OWN PERIOD, never today — the clock below is set to
 * November, and the rows are for August, September, October and December.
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

const guard = (db: FakePrisma, unitId: string, start: string, end: string) =>
  db.runner.$transaction((tx) =>
    guardRentScheduleUnit(tx, { companyId: C, unitId, period: { start: day(start), end: day(end) } }),
  );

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

describe("ruling C: a hand-made rent schedule and the Property Management role", () => {
  it("refuses a unit that was never in Property Management, by name, in the lease's words", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat1", "2026-11-01", "2026-11-30"))).toEqual({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      status: 409,
      message:
        "Unit 1 is not in Property Management for the days of this rent period, so a rent schedule cannot be made on it here. Add the unit to Property Management on its building's page for those days first. Nothing was changed.",
    });
  });

  it("accepts a period wholly inside the unit's role", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat7", "2026-11-01", "2026-11-30"))).toEqual({ code: "OK", status: 200, message: "" });
  });

  it("judges the period, not today: a row typed in November for August is accepted", async () => {
    const db = world();
    expect(await refusal(guard(db, "flat8", "2026-08-15", "2026-08-31"))).toEqual({ code: "OK", status: 200, message: "" });
  });

  it("judges the period, not today: a row typed in November for December is refused on a role that ended in October", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat8", "2026-12-01", "2026-12-31"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
  });

  it("refuses a period that begins inside the role and ends after it — the whole period must be covered, as a lease's is", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat8", "2026-09-15", "2026-10-15"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
  });

  it("refuses a period that begins before the building's own period", async () => {
    const db = world();
    expect((await refusal(guard(db, "flat7", "2026-08-01", "2026-08-31"))).code).toBe("UNIT_NOT_IN_PROPERTY_MANAGEMENT");
  });

  it("leaves a building with no Property Management period exactly as it was", async () => {
    const db = world();
    expect(await refusal(guard(db, "w1", "2026-11-01", "2026-11-30"))).toEqual({ code: "OK", status: 200, message: "" });
  });

  it("writes nothing at all for a company that has no period anywhere", async () => {
    const db = new FakePrisma();
    db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
    db.seed("building", { id: "b", companyId: C, name: "B", isDeleted: false });
    db.seed("unit", { id: "u", companyId: C, buildingId: "b", unitNumber: "1", isDeleted: false });
    expect(await refusal(guard(db, "u", "2026-11-01", "2026-11-30"))).toEqual({ code: "OK", status: 200, message: "" });
    expect(db.all("unitLettingGuard")).toEqual([]);
  });

  it("a time of day is never the difference: the same day at 23:00 is the same day", async () => {
    const db = world();
    const late = db.runner.$transaction((tx) =>
      guardRentScheduleUnit(tx, {
        companyId: C,
        unitId: "flat7",
        period: { start: new Date("2026-11-01T23:30:00Z"), end: new Date("2026-11-30T23:30:00Z") },
      }),
    );
    expect(await refusal(late)).toEqual({ code: "OK", status: 200, message: "" });
  });
});

describe("ruling C: only an edit that MOVES the period is judged", () => {
  const before = { periodStartDate: day("2026-11-01"), periodEndDate: day("2026-11-30") };

  it("an edit of the amount, the status or a note moves nothing", () => {
    expect(rentSchedulePeriodMoved(before, {})).toBe(false);
  });

  it("the same days sent back again move nothing", () => {
    expect(rentSchedulePeriodMoved(before, { periodStartDate: day("2026-11-01"), periodEndDate: day("2026-11-30") })).toBe(false);
  });

  it("the same days at another time of day move nothing", () => {
    expect(
      rentSchedulePeriodMoved(before, {
        periodStartDate: new Date("2026-11-01T18:00:00Z"),
        periodEndDate: new Date("2026-11-30T18:00:00Z"),
      }),
    ).toBe(false);
  });

  it("a start moved earlier moves the period", () => {
    expect(rentSchedulePeriodMoved(before, { periodStartDate: day("2026-10-01") })).toBe(true);
  });

  it("an end moved later moves the period", () => {
    expect(rentSchedulePeriodMoved(before, { periodEndDate: day("2026-12-31") })).toBe(true);
  });
});
