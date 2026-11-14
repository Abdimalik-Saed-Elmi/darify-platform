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
import { createPayment } from "./PaymentController";

const C = "000000000000000000000c01";
const TEN = "000000000000000000000201";
const ACC = "000000000000000000000301";
const PM = "000000000000000000000401";
const INV = "000000000000000000000101";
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
  h.db.seed("company", { id: C, name: "Co", currency: "USD", email: "c@x", phone: "1", country: "SO", city: "M", businessType: "PROPERTY_MANAGEMENT", timezone: "Africa/Mogadishu" });
  h.db.seed("tenant", { id: TEN, companyId: C, firstName: "A", lastName: "B", isDeleted: false });
  h.db.seed("account", { id: ACC, companyId: C, name: "Cash", code: "CASH", type: "CASH", balance: 0, isDeleted: false, isActive: true });
  h.db.seed("paymentMethod", { id: PM, companyId: C, name: "Cash", isDeleted: false, isActive: true });
  h.db.seed("building", { id: "b1", companyId: C, name: "Dayax", isDeleted: false });
  for (const [id, unitNumber] of [["in7", "7"], ["out1", "1"]] as const) h.db.seed("unit", { id, companyId: C, buildingId: "b1", unitNumber, isDeleted: false });
  h.db.seed("lease", { id: "l1", companyId: C, unitId: "out1", isDeleted: false, isArchived: false, status: "ACTIVE", startDate: day("2026-09-01"), endDate: null, rentAmount: 300, securityDeposit: 500 });
  h.db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "b1", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  h.db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "in7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
});

const payBody = (unitId?: string) => ({
  invoiceId: INV, tenantId: TEN, accountId: ACC, paymentMethodId: PM, amount: 100, paymentMonth: "2026-11", paidAt: "2026-11-18T09:00:05Z",
  ...(unitId ? { unitId } : {}),
});
const savedPayments = () => h.db.all("financialPayment").filter((p) => p.amount === 100);

describe("brief 20 G: POST /payments", () => {
  it("refuses a typed unit that is not the invoice's own (400), as the bulk recording does, and saves nothing", async () => {
    h.db.seed("invoice", invoice(INV, "in7"));
    const out = await call(createPayment as never, payBody("out1"));
    expect(out.status).toBe(400);
    expect(out.body).toEqual({ success: false, error: "Unit does not match invoice" });
    expect(savedPayments()).toHaveLength(0);
  });

  it("rent on an invoice's own unit is not refused by the role, even paid long after (not refused)", async () => {
    h.db.seed("invoice", invoice(INV, "out1"));
    const out = await call(createPayment as never, payBody("out1"));
    notRoleRefused(out);
    expect(out.status).toBe(201);
    expect(savedPayments()).toHaveLength(1);
  });
});
