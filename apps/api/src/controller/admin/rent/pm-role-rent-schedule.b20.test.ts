import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Ruling C (the owner, 14 November 2026), through the handlers — the half that matters most,
 * because ruling J's review found three refusals reaching the client as 500s: a guard that throws
 * where nobody turns it into an answer is a guard that says "something went wrong".
 *
 * Harness: that of pm-role-invoice.b20.test.ts (the global prisma client is an in-memory
 * FakePrisma). Dayax (building "b1") has a Property Management period from 10 August 2026; unit
 * "in7" holds an open role, unit "out1" holds none, and each has a running lease. Every name and
 * number is invented.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
// Both handlers recompute the row's status after writing. Without it on the mock the write path
// answers 500 and every "not refused" case passes on a server error (ruling J's review, J2).
vi.mock("@/services/rent-schedule.service", () => ({
  recomputeScheduleStatus: async () => undefined,
  regenerateSchedulesForLease: async () => [],
  withCoveringInvoices: async (_c: string, _l: string, rows: unknown) => rows,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createScheduleForLease, updateRentSchedule } from "./RentScheduleController";

const C = "000000000000000000000c01";
const SCH = "000000000000000000000501";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const CODE = "UNIT_NOT_IN_PROPERTY_MANAGEMENT";

function call(handler: (req: Request, res: Response) => unknown, body: object, params: Record<string, string> = {}) {
  let status = 200;
  let out: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      out = b;
      return res;
    },
  };
  const req = {
    params,
    query: {},
    body,
    user: { id: "a1", companyId: C, role: "ADMIN" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: out as { success: boolean; error?: unknown; code?: string; data?: Record<string, unknown> },
  }));
}

/** Not a role refusal AND not a server error: a 500 must never pass for "the role let it through". */
const notRoleRefused = (out: { status: number; body: { code?: string } }) => {
  expect(out.status).toBeLessThan(500);
  expect(out.status === 409 && out.body.code === CODE).toBe(false);
};

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT", timezone: "Africa/Mogadishu" });
  h.db.seed("building", { id: "b1", companyId: C, name: "Dayax", isDeleted: false });
  for (const [id, unitNumber] of [["in7", "7"], ["out1", "1"]] as const) h.db.seed("unit", { id, companyId: C, buildingId: "b1", unitNumber, isDeleted: false });
  // Running leases on both units: ruling C judges the row's own period, not whether a lease runs.
  h.db.seed("lease", { id: "lin", companyId: C, unitId: "in7", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, securityDeposit: 500 });
  h.db.seed("lease", { id: "lout", companyId: C, unitId: "out1", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, securityDeposit: 500 });
  h.db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "b1", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  h.db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "in7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
});

const row = (leaseId: string, extra: object = {}) => ({
  periodStartDate: "2026-11-01",
  periodEndDate: "2026-11-30",
  dueDate: "2026-11-05",
  expectedAmount: 300,
  ...extra,
  leaseId,
});

describe("ruling C: POST /leases/:leaseId/schedules (the hand-made row)", () => {
  it("refuses a unit outside Property Management: 409 with the code, and no row written", async () => {
    const out = await call(createScheduleForLease as never, row("lout"), { leaseId: "lout" });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(String(out.body.error)).toMatch(/^Unit 1 is not in Property Management for the days of this rent period/);
    expect(h.db.all("rentSchedule")).toHaveLength(0);
    expect(h.db.all("unitLettingGuard")).toEqual([]);
  });

  it("the refusal is an answer, not a server error", async () => {
    const out = await call(createScheduleForLease as never, row("lout"), { leaseId: "lout" });
    expect(out.status).not.toBe(500);
    expect(out.body.success).toBe(false);
  });

  it("accepts the same row on a unit inside Property Management", async () => {
    const out = await call(createScheduleForLease as never, row("lin"), { leaseId: "lin" });
    notRoleRefused(out);
    expect(h.db.all("rentSchedule")).toHaveLength(1);
  });
});

describe("ruling C: PUT /rent-schedules/:scheduleId", () => {
  const seedRow = (leaseId: string, start: string, end: string) =>
    h.db.seed("rentSchedule", {
      id: SCH, companyId: C, leaseId, periodStartDate: day(start), periodEndDate: day(end),
      dueDate: day("2026-11-05"), expectedAmount: 300, paidAmount: 0, status: "PENDING", isDeleted: false,
    });

  it("an edit that does not move the period is not judged, even on a unit outside the role", async () => {
    seedRow("lout", "2026-11-01", "2026-11-30");
    const out = await call(updateRentSchedule as never, { notes: "Spoke to the tenant" }, { scheduleId: SCH });
    notRoleRefused(out);
  });

  it("an amount change alone is not judged either", async () => {
    seedRow("lout", "2026-11-01", "2026-11-30");
    const out = await call(updateRentSchedule as never, { expectedAmount: 320 }, { scheduleId: SCH });
    notRoleRefused(out);
  });

  it("refuses an edit that MOVES the period onto days outside the role: 409, and the row is unchanged", async () => {
    seedRow("lin", "2026-11-01", "2026-11-30");
    h.db.seed("rentSchedule", { id: "s2", companyId: C, leaseId: "lout", periodStartDate: day("2026-11-01"), periodEndDate: day("2026-11-30"), dueDate: day("2026-11-05"), expectedAmount: 300, paidAmount: 0, status: "PENDING", isDeleted: false });
    const out = await call(updateRentSchedule as never, { periodStartDate: "2026-12-01", periodEndDate: "2026-12-31" }, { scheduleId: "s2" });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    const after = h.db.all("rentSchedule").find((r) => r.id === "s2")!;
    expect((after.periodStartDate as Date).toISOString()).toBe(day("2026-11-01").toISOString());
  });

  it("allows the same move on a unit inside the role", async () => {
    seedRow("lin", "2026-11-01", "2026-11-30");
    const out = await call(updateRentSchedule as never, { periodStartDate: "2026-12-01", periodEndDate: "2026-12-31" }, { scheduleId: SCH });
    notRoleRefused(out);
  });
});
