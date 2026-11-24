import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE REFUSAL HAS TO REACH THE PERSON - through the route, not only through the service.
 *
 * The review of 18 November 2026 found that the Security Deposit refund's new refusal came back from
 * `PUT /admin/leases/:leaseId` as **500 "Failed to update lease"**. The route's catch is a substring
 * allow-list; a `JournalRuleError` matched none of it and fell through to the generic 500. So the
 * carefully worded hint - the whole subject of the owner's rule of that day, "a refusal may only
 * name an action that exists" - was logged and thrown away.
 *
 * And the reviewer's own words on why nothing caught it: *"The new test never goes through a route."*
 * That is the lesson, so this file exists: the service test proves the rule, and this one proves the
 * person is told.
 *
 * Two cases, both route-level:
 *   1. a refund dated before the Books Start Date returns 400 WITH the message and the hint;
 *   2. moving `refundDate` after the refund has been paid is refused, because the Journal Entry and
 *      the Opening Balances both read that field and only one of them would move.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/global/audit/AuditLogController", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createAuditLog: async () => undefined,
}));
vi.mock("@/services/utility/utility-charge.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  billWaitingChargesIfLeaseEnded: async () => undefined,
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { updateLease } from "@/controller/admin/lease/LeaseController";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

registerBooksModulePorts();

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc1);
const ADMIN = hex(0xad);
const BUILDING = hex(0xb1);
const UNIT = hex(0x51);
const LEASE = hex(0x1ea5e);
const TENANT = hex(0x7e4a);
const PERSON = hex(0x9e5);
const CASH = hex(0xca58);
const D = (d: string) => new Date(`${d}T00:00:00.000Z`);

type Body = { success: boolean; data?: Record<string, unknown>; error?: unknown; code?: string; message?: string };

function call(handler: unknown, opts: { params?: Record<string, string>; body?: Record<string, unknown> } = {}) {
  let status = 200;
  let body = {} as Body;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      body = b;
      return res;
    },
  };
  const req = {
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: { id: ADMIN, email: "admin@example.test", companyId: C, role: "ADMIN", name: "Admin" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (q: Request, r: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(
    () => ({ status, body }),
  );
}

/** A terminated Lease with a deposit of 500 collected, waiting to be refunded. Books open 15 October. */
async function world(booksStartDate: Date | null = D("2026-10-15")) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  let seq = 0x900000;
  db.nextId = () => (++seq).toString(16).padStart(24, "0");
  db.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Admin", email: "admin@example.test", password: "x", isActive: true, isDeleted: false });
  db.seed("booksSettings", { companyId: C, booksStartDate, chartVersion: 0, lastManualJournalNumber: 0 });
  db.seed("account", { id: CASH, companyId: C, name: "Cash box", balance: 5000, isDeleted: false, isActive: true });
  db.seed("building", { id: BUILDING, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "1", floorNumber: 1, unitType: "Other", isDeleted: false });
  db.seed("rentalProfile", { companyId: C, unitId: UNIT, status: "AVAILABLE" });
  db.seed("person", { id: PERSON, companyId: C, name: "Tenant Invented", origin: "BACKFILL_TENANT", isDeleted: false });
  db.seed("tenant", { id: TENANT, companyId: C, personId: PERSON, displayName: "Tenant Invented", isActive: true, isDeleted: false });
  db.seed("lease", {
    id: LEASE,
    companyId: C,
    unitId: UNIT,
    startDate: D("2026-01-01"),
    endDate: D("2026-09-30"),
    moveOutDate: D("2026-09-30"),
    rentAmount: 400,
    securityDeposit: 500,
    status: "TERMINATED",
    terminationReason: "The tenancy ended",
    occupantType: "TENANT",
    isDeleted: false,
    isArchived: false,
    isHistorical: false,
    paymentFrequency: "MONTHLY",
    billingPeriodMonths: 1,
  });
  db.seed("leaseTenant", { companyId: C, leaseId: LEASE, tenantId: TENANT, role: "PRIMARY", isActive: true, isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
  return db;
}

const put = (body: Record<string, unknown>) => call(updateLease, { params: { leaseId: LEASE }, body });
const cash = () => (h.db.all("account").find((a) => a.id === CASH)?.balance as number) ?? 0;
const lease = () => h.db.all("lease").find((l) => l.id === LEASE)!;

beforeEach(async () => {
  await world();
});

describe("PUT /admin/leases/:leaseId and a Security Deposit refund the books refuse", () => {
  it("PLANTED: a refund dated before the Books Start Date is 400, not 500", async () => {
    const out = await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-02") });
    expect(out.status, JSON.stringify(out.body)).toBe(400);
    expect(String(out.body.error), "and not the generic text that hid it").not.toBe("Failed to update lease");
  });

  it("PLANTED: and the person is told what to do about it, in the response body", async () => {
    const out = await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-02") });
    const error = String(out.body.error);
    expect(error).toMatch(/before the Books Start Date/);
    expect(error, "the hint survived the route").toMatch(/Change the refund date/);
    expect(error).toMatch(/System Start Date on Accounting/);
  });

  it("the refusal leaves the money and the Lease alone", async () => {
    const before = cash();
    await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-02") });
    expect(cash()).toBe(before);
    expect(lease().refundStatus ?? null, "the Lease was not marked refunded").not.toBe("REFUNDED");
    expect(h.db.all("journalEntry").filter((e) => e.sourceType === "SECURITY_DEPOSIT_REFUND")).toHaveLength(0);
  });

  it("a refund on a date the books are open for goes through, and the cash leaves once", async () => {
    const out = await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-20") });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(cash()).toBe(4500);
    const entries = h.db.all("journalEntry").filter((e) => e.sourceType === "SECURITY_DEPOSIT_REFUND");
    expect(entries).toHaveLength(1);
    expect((entries[0].date as Date).toISOString().slice(0, 10), "dated by what the user typed").toBe("2026-10-20");
  });
});

describe("and once it is paid, its date is settled", () => {
  it("PLANTED: moving refundDate after the refund has been paid is refused", async () => {
    await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-20") });
    /*
     * The harm the reviewer found in one PUT: the entry keeps 20 October while
     * `opening-balances.service` would net the same 500 off Security Deposits Held as pre-start
     * money. The liability comes down twice.
     */
    const out = await put({ refundDate: D("2026-09-20") });
    expect(out.status, JSON.stringify(out.body)).toBe(400);
    expect(String(out.body.error)).toMatch(/cannot be changed/);
    expect((lease().refundDate as Date).toISOString().slice(0, 10), "the stored date did not move").toBe("2026-10-20");
  });

  it("sending the same date again is not a change, so an ordinary edit still works", async () => {
    await put({ refundStatus: "REFUNDED", refundAmount: 500, refundAccountId: CASH, refundDate: D("2026-10-20") });
    const out = await put({ refundDate: D("2026-10-20"), forwardingPhone: "+252610000000" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(lease().forwardingPhone).toBe("+252610000000");
  });
});
