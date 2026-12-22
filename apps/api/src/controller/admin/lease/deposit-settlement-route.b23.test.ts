import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE MOVE-OUT, THROUGH THE ROUTE - because nothing in this repository tested that route at all.
 *
 * The review of 18 November 2026 put it plainly: `grep -rl "processLeaseTermination" --include=*.test.ts`
 * returns nothing, so **deleting `settledAt: row.terminatedAt ?? row.moveOutDate` from the controller
 * left all 2,714 tests green.** The half of the change I had called the risky half was proved by
 * nothing at all.
 *
 * It is the same gap, in the same file, one path later: the Security Deposit refund got a route-level
 * test for exactly this reason, after a reviewer wrote *"the new test never goes through a route."*
 *
 * Four cases, all through `processLeaseTermination`:
 *   1. a move-out dated BEFORE the Books Start Date is refused, with the hint, and nothing is written;
 *   2. a termination date in the FUTURE is refused;
 *   3. with the books open, the entry is dated by the date the user typed;
 *   4. and once it has posted, the deductions behind it cannot be edited.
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
import { processLeaseTermination, updateLease } from "@/controller/admin/lease/LeaseController";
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
const OWNER = hex(0x0e1);
const CASH = hex(0xca58);
const D = (d: string) => new Date(`${d}T00:00:00.000Z`);

type Body = { success: boolean; data?: Record<string, unknown>; error?: unknown };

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

/** An ACTIVE lease on an Owner's Unit, with a deposit of 1000 collected. Books open 1 October. */
async function world(booksStartDate: Date | null = D("2026-10-01")) {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  let seq = 0x900000;
  db.nextId = () => (++seq).toString(16).padStart(24, "0");
  db.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Admin", email: "admin@example.test", password: "x", isActive: true, isDeleted: false });
  db.seed("user", { id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Owner Invented", email: "owner@example.test", password: "x", isActive: true, isDeleted: false });
  db.seed("booksSettings", { companyId: C, booksStartDate, chartVersion: 0, lastManualJournalNumber: 0 });
  db.seed("account", { id: CASH, companyId: C, name: "Cash box", balance: 5000, isDeleted: false, isActive: true });
  db.seed("building", { id: BUILDING, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "1", floorNumber: 1, unitType: "Other", isDeleted: false });
  db.seed("rentalProfile", { companyId: C, unitId: UNIT, status: "OCCUPIED" });
  db.seed("ownership", { companyId: C, unitId: UNIT, ownerId: OWNER, startDate: D("2025-01-01"), endDate: null, isActive: true, isDeleted: false });
  db.seed("person", { id: PERSON, companyId: C, name: "Tenant Invented", origin: "BACKFILL_TENANT", isDeleted: false });
  db.seed("tenant", { id: TENANT, companyId: C, personId: PERSON, displayName: "Tenant Invented", isActive: true, isDeleted: false });
  db.seed("lease", {
    id: LEASE,
    companyId: C,
    unitId: UNIT,
    startDate: D("2026-01-01"),
    endDate: D("2026-12-31"),
    rentAmount: 400,
    securityDeposit: 1000,
    status: "ACTIVE",
    occupantType: "TENANT",
    isDeleted: false,
    isArchived: false,
    isHistorical: false,
    paymentFrequency: "MONTHLY",
    billingPeriodMonths: 1,
  });
  db.seed("leaseTenant", { companyId: C, leaseId: LEASE, tenantId: TENANT, role: "PRIMARY", isActive: true, isDeleted: false });
  /*
   * The deposit actually held, which `securityDepositHeld` reads from the Payments on the Lease and
   * their charge split - not from `Lease.securityDeposit`. Without this every case below is refused
   * by `settleSecurityDeposit` ("Deductions exceed the security deposit held (0.00)") before it ever
   * reaches the books, and a case that only asserts a 400 passes for the wrong reason. Mine did.
   */
  db.seed("financialPayment", {
    id: hex(0xdef),
    companyId: C,
    leaseId: LEASE,
    tenantId: TENANT,
    unitId: UNIT,
    invoiceId: null,
    receiptNumber: "RCP-DEP",
    amount: 1000,
    paidAt: D("2026-01-02"),
    accountId: CASH,
    status: "PAID",
    isDeleted: false,
    fromSecurityDeposit: false,
    allocatedRent: 0,
    allocatedDeposit: 1000,
  });
  await ensureChartOfAccounts(db.direct, C);
  return db;
}

const terminate = (body: Record<string, unknown>) =>
  call(processLeaseTermination, {
    params: { leaseId: LEASE },
    body: {
      terminationReason: "The tenancy ended",
      depositDeductionDamages: 300,
      depositDeductionCleaning: 150,
      refundStatus: "PENDING",
      ...body,
    },
  });

const settlementEntries = () => h.db.all("journalEntry").filter((e) => e.sourceType === "DEPOSIT_SETTLEMENT");
const damageRows = () => h.db.all("ownerLedgerTransaction").filter((r) => r.type === "DAMAGE_DEDUCTION");
const lease = () => h.db.all("lease").find((l) => l.id === LEASE)!;

beforeEach(async () => {
  await world();
});

describe("POST /admin/leases/:leaseId/terminate and the Books Start Date", () => {
  it("PLANTED: a move-out dated before the start is refused, and NOTHING is written", async () => {
    /*
     * This is the regression the date change created, and the reason the review said not to land it.
     * With the entry dated `new Date()` a back-dated move-out still posted. Dated by the typed date
     * it posted NOTHING - `postJournalEntry` returns SKIPPED, nobody reads it, and the catch-up
     * filters on the same date - while the Owner Ledger row credited the Owner 300 anyway.
     */
    const out = await terminate({ terminationDate: D("2026-09-10"), moveOutDate: D("2026-09-10") });
    expect(out.status, JSON.stringify(out.body)).toBe(400);
    // The REASON, not just the 400: the first version of this case passed while the route was
    // refusing for a different reason entirely (a fixture that held no deposit).
    expect(String(out.body.error), "refused for the books, not for something else").toMatch(/before the Books Start Date/);
    expect(settlementEntries(), "no entry").toHaveLength(0);
    expect(damageRows(), "and no Owner credited behind its back").toHaveLength(0);
    expect(lease().status, "the whole termination rolled back").toBe("ACTIVE");
  });

  it("PLANTED: and the refusal tells the person what to do, in the response body", async () => {
    const out = await terminate({ terminationDate: D("2026-09-10"), moveOutDate: D("2026-09-10") });
    const error = String(out.body.error);
    expect(error).toMatch(/before the Books Start Date/);
    expect(error, "the owner's rule of 18 November: a refusal may only name an action that exists").toMatch(
      /Change the move-out or termination date/,
    );
    expect(error).toMatch(/System Start Date on Accounting/);
  });

  it("PLANTED: a termination date in the future is refused", async () => {
    const future = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
    const out = await terminate({ terminationDate: future, moveOutDate: future });
    expect(out.status, JSON.stringify(out.body)).toBe(400);
    expect(String(out.body.error)).toMatch(/cannot be dated in the future/);
    expect(settlementEntries()).toHaveLength(0);
  });

  it("PLANTED: with the books open, the entry is dated by the date the user typed", async () => {
    const out = await terminate({ terminationDate: D("2026-10-20"), moveOutDate: D("2026-10-20") });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const [entry] = settlementEntries();
    expect(entry, "it posted").toBeTruthy();
    expect((entry.date as Date).toISOString().slice(0, 10), "not the day the button was pressed").toBe("2026-10-20");
    expect(damageRows(), "and the Owner is credited once").toHaveLength(1);
  });

  it("PLANTED: once it has posted, the deductions behind it cannot be edited", async () => {
    await terminate({ terminationDate: D("2026-10-20"), moveOutDate: D("2026-10-20") });
    /*
     * The entry is frozen with the figures it posted, but `changeBooksStartDate` reverses and
     * re-posts from LIVE data - so an edited deduction would credit the Owner a figure their own
     * ledger row does not carry. His rule: the basis is snapshotted onto the charge, and historical
     * runs are never recomputed from live data.
     */
    const out = await call(updateLease, { params: { leaseId: LEASE }, body: { depositDeductionDamages: 900 } });
    expect(out.status, JSON.stringify(out.body)).toBe(400);
    expect(String(out.body.error)).toMatch(/already in the books/);
    expect(lease().depositDeductionDamages, "and the figure did not move").toBe(300);
  });

  it("a failure inside the move-out is answered without its internal message, and nothing is written", async () => {
    h.db.failOn.add("ownerLedgerTransaction");
    const out = await terminate({ terminationDate: D("2026-10-20"), moveOutDate: D("2026-10-20") });
    expect(out).toEqual({ status: 500, body: { success: false, error: "Failed to terminate lease" } });
    expect(settlementEntries()).toHaveLength(0);
    expect(lease().status, "the whole termination rolled back").toBe("ACTIVE");
  });

  it("sending the same deductions again is not a change, so an ordinary edit still works", async () => {
    await terminate({ terminationDate: D("2026-10-20"), moveOutDate: D("2026-10-20") });
    const out = await call(updateLease, {
      params: { leaseId: LEASE },
      body: { depositDeductionDamages: 300, forwardingPhone: "+252610000000" },
    });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(lease().forwardingPhone).toBe("+252610000000");
  });
});
