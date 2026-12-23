import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 20, ruling G, through the handlers (ledger review F6; the harness is that of
 * receipt-number-typed.rc1.test.ts: the global prisma client is an in-memory FakePrisma).
 *
 * Dayax (building "b1") has a Property Management period from 10 August 2026. Unit "in7" holds an open
 * role; unit "out1" holds none. Every name and number is invented.
 *
 * What these cannot reach: the payment schema requires an invoice (ADR 0001), so a payment typed in
 * with no invoice cannot reach `createPayment`, and the hand-entered-rent guard has no handler test; it
 * is tested through its service (services/rent-payment-unit.b20.test.ts). Cases marked "not refused"
 * assert only that the role did not refuse (no 409 with the Property Management code): the rest of the
 * handler (books, numbering) is not what they test.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));

vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));
// The handlers also recompute a schedule's status after a write; without it on the mock, the update path
// answered 500 and every "not refused" case passed on a server error (ruling J review, J2).
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined, recomputeScheduleStatus: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { createInvoice, updateInvoice } from "@/business/pm/invoices/infrastructure/invoice-write-handlers";

const C = "000000000000000000000c01";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const PM = "000000000000000000000401";
const INV = "000000000000000000000101";
const DEP = "000000000000000000000102";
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

function invoice(id: string, unitId: string, extra: object = {}) {
  return {
    id, companyId: C, invoiceNumber: `INV-26-${id.slice(-4)}`, tenantId: TEN, unitId, buildingId: "b1", leaseId: "l1",
    totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
    dueDate: day("2026-11-05"), invoiceDate: day("2026-11-01"),
    periodStartDate: day("2026-11-01"), periodEndDate: day("2026-11-30"), isDeleted: false, ...extra,
  };
}

// Not a role refusal AND not a server error: a 500 must not pass for "the role let it through".
const notRoleRefused = (out: { status: number; body: { code?: string } }) => {
  expect(out.status).toBeLessThan(500);
  expect(out.status === 409 && out.body.code === CODE).toBe(false);
};

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", timezone: "Africa/Mogadishu" });
  h.db.seed("tenant", { id: TEN, companyId: C, firstName: "A", lastName: "B", isDeleted: false });
  h.db.seed("account", { id: ACC, companyId: C, name: "Cash", code: "CASH", type: "CASH", balance: 0, isDeleted: false, isActive: true });
  h.db.seed("paymentMethod", { id: PM, companyId: C, name: "Cash", isDeleted: false, isActive: true });
  h.db.seed("building", { id: "b1", companyId: C, name: "Dayax", isDeleted: false });
  for (const [id, unitNumber] of [["in7", "7"], ["out1", "1"]] as const) h.db.seed("unit", { id, companyId: C, buildingId: "b1", unitNumber, isDeleted: false });
  // A complete lease row (the schema's required fields: startDate, rentAmount, status): a running lease on a unit that never held a role, which the exception must not honour.
  h.db.seed("lease", { id: "l1", companyId: C, unitId: "out1", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, securityDeposit: 500 });
  h.db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "b1", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  h.db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "in7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
});

describe("brief 20 G: POST /invoices (the hand-made rent invoice)", () => {
  const body = (unitId: string, extra: object = {}) => ({
    tenantId: TEN, unitId, includeRent: true, rentAmount: 300, dueDate: "2026-11-05", periodStartDate: "2026-11-01", periodEndDate: "2026-11-30", ...extra,
  });

  it("refuses rent on a unit outside Property Management: 409 with the code, and no invoice written", async () => {
    const out = await call(createInvoice as never, body("out1"));
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(String(out.body.error)).toMatch(/^Unit 1 is not in Property Management for the days of this invoice/);
    expect(h.db.all("invoice")).toHaveLength(0);
    expect(h.db.all("unitLettingGuard")).toEqual([]);
  });

  it("a deposit-only invoice on the same unit is not refused by the role (not refused)", async () => {
    const out = await call(createInvoice as never, { tenantId: TEN, unitId: "out1", leaseId: "l1", includeRent: false, includeSecurityDeposit: true, dueDate: "2026-11-05", periodStartDate: "2026-11-01", periodEndDate: "2026-11-30" });
    notRoleRefused(out);
  });
});

describe("brief 20 G: PUT /invoices/:id", () => {
  it("refuses rent put onto a deposit-only invoice of a unit outside Property Management: 409 with the code, invoice unchanged", async () => {
    h.db.seed("invoice", invoice(DEP, "out1", { rentAmount: 0, totalAmount: 500, balance: 500, securityDepositAmount: 500, includesSecurityDeposit: true }));
    const out = await call(updateInvoice as never, { rentAmount: 300, includeRent: true }, { invoiceId: DEP });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(h.db.all("invoice").find((i) => i.id === DEP)!.rentAmount).toBe(0);
  });

  it("a note edit on a rent invoice of a unit outside the role is not refused by the role (not refused)", async () => {
    h.db.seed("invoice", invoice(INV, "out1"));
    const out = await call(updateInvoice as never, { notes: "Called the tenant" }, { invoiceId: INV });
    notRoleRefused(out);
  });

  // Ledger re-check F6: the unit arm and the period arm of the edit's trigger.
  it("refuses moving a rent invoice to a unit outside the role: 409 with the code, invoice unchanged", async () => {
    h.db.seed("invoice", invoice(INV, "in7"));
    const out = await call(updateInvoice as never, { unitId: "out1" }, { invoiceId: INV });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(h.db.all("invoice").find((i) => i.id === INV)!.unitId).toBe("in7");
  });

  it("refuses moving a rent invoice's last day past the unit's role, with no lease to lift it", async () => {
    // Unit 1's role runs from 10 August to 30 November (1 December exclusive); the invoice is 1 to 30 November
    // and carries no lease. With a lease that began inside the role, ruling J lifts this refusal instead, which
    // the "ruling J" cases below pin; the role alone is what is judged here.
    h.db.seed("rentalUnit", { id: "role1", companyId: C, unitId: "out1", effectiveFrom: day("2026-08-10"), effectiveTo: day("2026-12-01") });
    h.db.seed("invoice", invoice(INV, "out1", { leaseId: null }));
    const out = await call(updateInvoice as never, { periodEndDate: "2026-12-15" }, { invoiceId: INV });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect((h.db.all("invoice").find((i) => i.id === INV)!.periodEndDate as Date).toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });
});

/**
 * Ruling J, through the handlers: a hand-made invoice trusts a running lease. Unit "gone2" held a role
 * from 10 August to 1 October 2026 (exclusive), so its November days are outside the role; "lg" is its
 * ACTIVE lease, begun on 1 September, inside the role and still running. Cases marked "not refused"
 * assert only that the role did not refuse (as above).
 */
describe("ruling J: POST and PUT /invoices against a running lease", () => {
  beforeEach(() => {
    h.db.seed("unit", { id: "gone2", companyId: C, buildingId: "b1", unitNumber: "2", isDeleted: false });
    h.db.seed("rentalUnit", { id: "role2", companyId: C, unitId: "gone2", effectiveFrom: day("2026-08-10"), effectiveTo: day("2026-10-01") });
    h.db.seed("lease", { id: "lg", companyId: C, unitId: "gone2", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, securityDeposit: 500 });
    h.db.seed("lease", { id: "lshort", companyId: C, unitId: "gone2", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: day("2026-11-15"), rentAmount: 300, securityDeposit: 500 });
    h.db.seed("lease", { id: "llate", companyId: C, unitId: "gone2", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-10-15"), endDate: null, rentAmount: 300, securityDeposit: 500 });
  });
  const body = (unitId: string, extra: object = {}) => ({
    tenantId: TEN, unitId, includeRent: true, rentAmount: 300, dueDate: "2026-11-05", periodStartDate: "2026-11-01", periodEndDate: "2026-11-30", ...extra,
  });

  it("creates rent for November on the running lease although the unit left the role in October: 201 and one invoice written", async () => {
    const out = await call(createInvoice as never, body("gone2", { leaseId: "lg" }));
    notRoleRefused(out);
    expect(out.status).toBe(201);
    const rows = h.db.all("invoice");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ unitId: "gone2", leaseId: "lg", rentAmount: 300 });
  });

  it("refuses the same invoice with no lease named: 409 with the code, nothing written", async () => {
    const out = await call(createInvoice as never, body("gone2"));
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(h.db.all("invoice")).toHaveLength(0);
  });

  it("refuses it on a lease that began after the role ended", async () => {
    const out = await call(createInvoice as never, body("gone2", { leaseId: "llate" }));
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(h.db.all("invoice")).toHaveLength(0);
  });

  it("refuses a period running past the lease's own end", async () => {
    const out = await call(createInvoice as never, body("gone2", { leaseId: "lshort" }));
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect(h.db.all("invoice")).toHaveLength(0);
  });

  it("an edit that raises the rent on the running lease's invoice is accepted: 200 and the new rent stored", async () => {
    h.db.seed("invoice", invoice(INV, "gone2", { leaseId: "lg" }));
    const out = await call(updateInvoice as never, { rentAmount: 400, includeRent: true }, { invoiceId: INV });
    notRoleRefused(out);
    expect(out.status).toBe(200);
    expect(h.db.all("invoice").find((i) => i.id === INV)!.rentAmount).toBe(400);
  });

  it("an edit that moves the period past a lease's end is refused: 409 with the code, invoice unchanged", async () => {
    h.db.seed("invoice", invoice(INV, "gone2", { leaseId: "lshort", periodEndDate: day("2026-11-15") }));
    const out = await call(updateInvoice as never, { periodEndDate: "2026-11-30" }, { invoiceId: INV });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe(CODE);
    expect((h.db.all("invoice").find((i) => i.id === INV)!.periodEndDate as Date).toISOString()).toBe("2026-11-15T00:00:00.000Z");
  });

  it("an edit cannot move an invoice onto an unmanaged flat by naming a lease: another unit's lease is refused, invoice unchanged", async () => {
    // Naming the running lease of "gone2" while moving to "out1" (no role at all), or naming it on a unit it is not on.
    h.db.seed("invoice", invoice(INV, "gone2", { leaseId: "lg" }));
    const moved = await call(updateInvoice as never, { unitId: "out1" }, { invoiceId: INV });
    expect(moved.status).toBe(400);
    expect(moved.body.error).toBe("Lease not found");
    const named = await call(updateInvoice as never, { unitId: "out1", leaseId: "lg" }, { invoiceId: INV });
    expect(named.status).toBe(400);
    const row = h.db.all("invoice").find((i) => i.id === INV)!;
    expect(row.unitId).toBe("gone2");
  });
});
