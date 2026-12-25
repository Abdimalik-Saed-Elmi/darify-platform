import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Managers and Owner money. Owner Payouts, Owner Top-ups and deleting an Owner are for administrators. A manager is
 * shown the ledger of an Owner who has a Unit in one of his Buildings, and in it the entries of his Buildings;
 * auto-generate bills the leases of his Buildings; a Tenant's history and statement hold the records of his Buildings.
 *
 * Driven as four users: Hassan (Dayax), Idil (Dayax and Waberi Heights), Khadar (Xamar Residence, where the Owner and
 * the Tenant have nothing) and an administrator. Every name and number is invented.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, reads: [] as string[] }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      h.reads.push(String(prop));
      return (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop];
    },
  }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/services/rent-schedule.service", () => ({ syncRentScheduleFromInvoice: async () => undefined, recomputeScheduleStatus: async () => undefined, scheduleFollowsInvoice: async () => undefined }));

import { Prisma } from "@prisma/client";
import { FakePrisma } from "@/test-support/fake-prisma";
import { autoGenerateInvoices } from "@/business/pm/invoices/infrastructure/invoice-write-handlers";
import { getOwnerInvoiceDraft } from "@/business/pm/owner-invoices/infrastructure/owner-invoice-handlers";
import { cancelPayment, createBulkPayments, getPaymentById } from "@/business/pm/payments/infrastructure/payment-handlers";
import { deleteOwner, getOwnerById, listOwners, updateOwner } from "@/controller/admin/owner/OwnerController";
import { createOwnershipForUnit, updateOwnership } from "@/controller/admin/unit/OwnershipController";
import { createLeaseForUnit } from "@/controller/admin/lease/LeaseController";
import { bulkAssignUnitsToOwner, getUnitAssignment, upsertUnitAssignment } from "@/controller/admin/owner/UnitAssignmentController";
import { getOwnerSummary, listOwnerUnits } from "@/controller/admin/owner/OwnerProfileController";
import { deleteCompanyUser, toggleCompanyUserStatus, toggleCompanyUserTwoFactor, updateCompanyUser } from "@/controller/admin/user/CompanyUsers.Controller";
import { getOwnerLedger, listOwnerPayments, recordOwnerPayout, recordOwnerTopUp } from "@/controller/admin/owner/OwnerFinanceController";
import { adminReportTenantHistory, adminReportTenantStatement } from "@/controller/admin/report/AdminReportController";
import { autoGenerateInvoicesForCompany } from "@/services/financial/auto-invoice.service";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const C2 = hex(0xc1);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const XAMAR = hex(0xb3);
const ADMIN = hex(0xad);
const ACCOUNT = hex(0x601);
const METHOD = hex(0x602);
const NIMCO = hex(0xd1); // owns in Dayax and in Waberi Heights
const FADUMO = hex(0xd2); // owns in Waberi Heights
const LANDLESS = hex(0xd3); // an Owner with no Unit
const FORMER = hex(0xd4); // her Ownership in Dayax has ended
const FOREIGN_OWNER = hex(0xd5); // another Company's
const ZAHRA = hex(0xa1); // rents in Dayax and in Waberi Heights
const FAARAX = hex(0xa2); // rents in Xamar Residence
const dayax = { building: DAYAX, unit: hex(0x101), lease: hex(0x301), tenant: ZAHRA, old: hex(0x401), now: hex(0x411), oldPaid: hex(0x501), nowPaid: hex(0x511), old_: 1000, now_: 100, oldPay: 400, nowPay: 40 };
const waberi = { building: WABERI, unit: hex(0x102), lease: hex(0x302), tenant: ZAHRA, old: hex(0x402), now: hex(0x412), oldPaid: hex(0x502), nowPaid: hex(0x512), old_: 5000, now_: 500, oldPay: 2000, nowPay: 200 };
const xamar = { building: XAMAR, unit: hex(0x103), lease: hex(0x303), tenant: FAARAX, old: hex(0x403), now: hex(0x413), oldPaid: hex(0x503), nowPaid: hex(0x513), old_: 70, now_: 7, oldPay: 30, nowPay: 3 };
const PLACES = [dayax, waberi, xamar];
const INVOICE_ONLY = hex(0x521); // a Dayax Invoice, no Unit on the Payment
const CANCELLED = hex(0x522); // the same, cancelled
const CROSSED = hex(0x523); // a Waberi Invoice, a Dayax Unit: the Invoice says where it is
const PLACELESS = hex(0x524); // neither
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const BUILDING_REFUSAL = { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" };
const USERS = {
  hassan: { id: hex(0xae), name: "Hassan", role: "MANAGER", buildingIds: [DAYAX] },
  idil: { id: hex(0xaf), name: "Idil", role: "MANAGER", buildingIds: [DAYAX, WABERI] },
  khadar: { id: hex(0xb0), name: "Khadar", role: "MANAGER", buildingIds: [XAMAR] },
  admin: { id: ADMIN, name: "Ahmed", role: "ADMIN", buildingIds: undefined },
} as const;
type Who = keyof typeof USERS;
const MANAGERS = ["hassan", "idil", "khadar"] as const;

type Answer = { status: number; body: { success: boolean; data?: any; error?: unknown; code?: string; pagination?: any } };
type Input = { params?: Record<string, string>; query?: Record<string, string>; body?: Record<string, unknown> };
async function call(handler: unknown, who: Who, input: Input = {}): Promise<Answer> {
  const out: Answer = { status: 200, body: { success: false } };
  const res = {
    headersSent: false,
    status(c: number) {
      out.status = c;
      return res;
    },
    json(b: Answer["body"]) {
      out.body = b;
      return res;
    },
  };
  const u = USERS[who];
  const req = {
    params: input.params ?? {}, query: input.query ?? {}, body: input.body ?? {}, ip: "127.0.0.1", headers: {}, get: () => undefined,
    user: { ...u, email: `${who}@example.test`, companyId: C },
    ...(u.buildingIds ? { managerScope: { companyId: C, buildingIds: [...u.buildingIds] } } : {}),
  };
  h.reads = [];
  await (handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response);
  return out;
}

/** Every row of every table. */
const models = Prisma.dmmf.datamodel.models.map((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1));
const everyRow = () => JSON.stringify(models.map((m) => [m, h.db.all(m)]));

beforeEach(() => {
  const db = new FakePrisma({ schema: true });
  h.db = db;
  for (const [id, name] of [[C, "Invented Homes"], [C2, "Another Company"]]) db.seed("company", { id, name, currency: "USD", timezone: "Africa/Mogadishu", logo: null, isActive: true, isDeleted: false });
  const user = (id: string, name: string, role: string, companyId = C) => db.seed("user", { id, companyId, role, name, email: `${name.toLowerCase()}@example.test`, password: "x", phone: null, isActive: true, isDeleted: false });
  for (const u of Object.values(USERS)) user(u.id, u.name, u.role);
  for (const [id, name] of [[NIMCO, "Nimco"], [FADUMO, "Fadumo"], [LANDLESS, "Landless"], [FORMER, "Former"]]) user(id, name, "PROPERTY_OWNER");
  user(FOREIGN_OWNER, "Foreign", "PROPERTY_OWNER", C2);
  db.seed("companySettings", { companyId: C });
  db.seed("booksSettings", { companyId: C, booksStartDate: D("2025-01-01") });
  db.seed("account", { id: ACCOUNT, companyId: C, name: "EVC", type: "MOBILE_MONEY", balance: 1000, isActive: true, isDeleted: false });
  db.seed("paymentMethod", { id: METHOD, companyId: C, name: "Cash", isActive: true, isDeleted: false });
  for (const [id, name] of [[ZAHRA, "Zahra"], [FAARAX, "Faarax"]]) db.seed("tenant", { id, companyId: C, displayName: name, contactEmail: null, contactPhone: null, userId: null, isActive: true, isDeleted: false });
  const payment = (id: string, extra: Record<string, unknown>) =>
    db.seed("financialPayment", {
      id, companyId: C, invoiceId: null, unitId: null, leaseId: null, tenantId: ZAHRA, amount: 1, allocatedRent: 1, receiptNumber: `RCP-${id.slice(-3)}`, paymentMonth: "2025-10", paidAt: D("2025-10-10"),
      status: "PAID", accountId: ACCOUNT, paymentMethodId: METHOD, gatewayReference: null, notes: null, cancelledAt: null, isDeleted: false, ...extra,
    });
  PLACES.forEach((p, i) => {
    db.seed("building", { id: p.building, companyId: C, name: ["Dayax", "Waberi Heights", "Xamar Residence"][i], isActive: true, isDeleted: false });
    db.seed("unit", { id: p.unit, companyId: C, buildingId: p.building, unitNumber: `U${i + 1}`, floorNumber: 1, unitType: "Other", isDeleted: false });
    db.seed("rentalProfile", { companyId: C, unitId: p.unit, isDeleted: false });
    db.seed("lease", { id: p.lease, companyId: C, unitId: p.unit, contractNumber: `LS-${i + 1}`, startDate: D("2025-01-01"), endDate: null, rentAmount: 300, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isArchived: false, isHistorical: false, isDeleted: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
    db.seed("leaseTenant", { companyId: C, leaseId: p.lease, tenantId: p.tenant, role: "PRIMARY", isPrimary: true, isActive: true, isDeleted: false });
    // One Invoice and one Payment before the reports' range (2025-06 to 2025-07), one of each inside it.
    const invoice = (id: string, no: string, total: number, paid: number, month: string, buildingId: string | null) =>
      db.seed("invoice", {
        id, companyId: C, invoiceNumber: no, tenantId: p.tenant, unitId: p.unit, buildingId, leaseId: p.lease, totalAmount: total, rentAmount: total, securityDepositAmount: null, includesSecurityDeposit: false,
        isUtilityOnly: false, waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: paid, balance: total - paid, status: "PARTIAL", rentPeriod: "MONTHLY", rentPeriods: null, notes: null, allowWaafiPay: true,
        dueDate: D(`${month}-05`), invoiceDate: D(`${month}-01`), periodStartDate: D(`${month}-01`), periodEndDate: D(`${month}-28`), isDeleted: false,
      });
    invoice(p.old, `INV-OLD-${i + 1}`, p.old_, p.oldPay, "2025-03", p.building);
    invoice(p.now, `INV-NOW-${i + 1}`, p.now_, p.nowPay, "2025-06", null); // its Unit says where it is
    payment(p.oldPaid, { invoiceId: p.old, unitId: p.unit, tenantId: p.tenant, amount: p.oldPay, allocatedRent: p.oldPay, paidAt: D("2025-03-10") });
    payment(p.nowPaid, { invoiceId: p.now, unitId: null, tenantId: p.tenant, amount: p.nowPay, allocatedRent: p.nowPay, paidAt: D("2025-06-10") });
  });
  payment(INVOICE_ONLY, { invoiceId: dayax.old });
  payment(CANCELLED, { invoiceId: dayax.old, isDeleted: true, cancelledAt: D("2025-10-11") });
  payment(CROSSED, { invoiceId: waberi.old, unitId: dayax.unit });
  payment(PLACELESS, {});

  const own = (n: number, ownerId: string, unitId: string, extra: Record<string, unknown> = {}) =>
    db.seed("ownership", { id: hex(0xe00 + n), companyId: C, ownerId, unitId, startDate: D("2024-01-01"), endDate: null, isActive: true, isDeleted: false, occupancyType: "TENANT", ...extra });
  own(1, NIMCO, dayax.unit);
  own(2, NIMCO, waberi.unit);
  own(3, FADUMO, waberi.unit);
  own(4, FORMER, dayax.unit, { isActive: false, startDate: D("2023-01-01"), endDate: D("2023-12-31") });
  const entry = (n: number, ownerId: string, unitId: string | null, type: string, amount: number, runningBalance: number) =>
    db.seed("ownerLedgerTransaction", { id: hex(0xf00 + n), companyId: C, ownerId, unitId, type, amount, runningBalance, note: null, feeName: null, recordedById: null, isDeleted: false, createdAt: D(`2025-05-0${n}`) });
  entry(1, NIMCO, dayax.unit, "RENT_INCOME", 300, 300);
  entry(2, NIMCO, waberi.unit, "RENT_INCOME", 200, 500);
  entry(3, NIMCO, null, "OWNER_PAYOUT", 50, 450);
  entry(4, FADUMO, waberi.unit, "RENT_INCOME", 90, 90);
  entry(5, FORMER, dayax.unit, "RENT_INCOME", 10, 10);
});

describe("Owner Payouts, Owner Top-ups and deleting an Owner are for administrators", () => {
  const money = { amount: 20, accountId: ACCOUNT };
  // POST /deposit and /withdraw are served by the same two handlers.
  const ROUTES = [
    ["payout", recordOwnerPayout, "Only an admin can record an owner payout", NIMCO, money, 201],
    ["top-up", recordOwnerTopUp, "Only an admin can record an owner top-up", NIMCO, money, 201],
    ["delete", deleteOwner, "Only an admin can delete an owner", LANDLESS, {}, 200],
  ] as const;
  describe.each(ROUTES)("%s", (_n, handler, error, ownerId, body, ok) => {
    it.each(MANAGERS)("%s, a manager: 403 before anything is read, every table as it was", async (who) => {
      const before = everyRow();
      for (const id of [ownerId, FADUMO, FOREIGN_OWNER]) {
        expect(await call(handler, who, { params: { ownerId: id }, body })).toEqual({ status: 403, body: { success: false, error, code: "INSUFFICIENT_PERMISSIONS" } });
        expect(h.reads).toEqual([]);
      }
      // A body that does not parse gets the same answer.
      expect((await call(handler, who, { params: { ownerId }, body: { amount: "x" } })).status).toBe(403);
      expect(everyRow()).toBe(before);
    });
    it("an administrator: done; another Company's Owner is a 404", async () => {
      const before = everyRow();
      expect((await call(handler, "admin", { params: { ownerId: FOREIGN_OWNER }, body })).status).toBe(404);
      expect(everyRow()).toBe(before);
      const out = await call(handler, "admin", { params: { ownerId }, body });
      expect(out.status, JSON.stringify(out.body)).toBe(ok);
      expect(everyRow()).not.toBe(before);
    });
  });
});

describe("an Owner's login, through the Users pages", () => {
  const LOGIN_REFUSAL = { success: false, error: "Only an admin can change or delete an owner's login", code: "INSUFFICIENT_PERMISSIONS" };
  const ROUTES = [
    ["delete", deleteCompanyUser, {}],
    ["status", toggleCompanyUserStatus, { isActive: false }],
    ["two-factor", toggleCompanyUserTwoFactor, { enabled: false }],
    ["edit: password", updateCompanyUser, { password: "invented-password" }],
    ["edit: role", updateCompanyUser, { role: "MANAGER", assignments: [DAYAX] }],
  ] as const;
  describe.each(ROUTES)("%s", (_n, handler, body) => {
    it.each([["an Owner of his Building", NIMCO], ["an Owner with no Unit", LANDLESS]] as const)("a manager: 403 for %s, every table as it was", async (_o, userId) => {
      const before = everyRow();
      expect(await call(handler, "hassan", { params: { userId }, body })).toEqual({ status: 403, body: LOGIN_REFUSAL });
      expect(everyRow()).toBe(before);
    });
    it("an administrator: done, except that nobody sets an Owner's password", async () => {
      const out = await call(handler, "admin", { params: { userId: NIMCO }, body });
      expect(out.status, JSON.stringify(out.body)).toBe("password" in body ? 403 : 200);
      if ("password" in body) expect(out.body.code).toBe("PASSWORD_RESET_NOT_PERMITTED_FOR_ROLE");
    });
  });
  it("a manager may not deactivate another manager of his Building: staff logins are an admin's (403)", async () => {
    h.db.seed("staffAssignment", { companyId: C, userId: USERS.idil.id, buildingId: DAYAX, role: "MANAGER", isActive: true, isDeleted: false });
    const out = await call(toggleCompanyUserStatus, "hassan", { params: { userId: USERS.idil.id }, body: { isActive: false } });
    expect(out.status, JSON.stringify(out.body)).toBe(403);
    expect(out.body).toMatchObject({ error: "Only an admin can add, change or delete a staff login", code: "INSUFFICIENT_PERMISSIONS" });
  });
});

describe("an Owner's page and its edit form", () => {
  const PAGES = [["page", getOwnerById, {}], ["summary", getOwnerSummary, {}], ["units", listOwnerUnits, {}], ["edit", updateOwner, { name: "Renamed", isActive: true }]] as const;
  describe.each(PAGES)("%s", (_n, handler, body) => {
    it.each([
      ["khadar", "has nothing in his Building", NIMCO],
      ["hassan", "owns in another Building", FADUMO],
      ["hassan", "no longer owns in his Building", FORMER],
    ] as const)("%s: 403 for an Owner who %s", async (who, _o, ownerId) => {
      const before = everyRow();
      expect(await call(handler, who, { params: { ownerId }, body })).toEqual({ status: 403, body: BUILDING_REFUSAL });
      expect(everyRow()).toBe(before);
    });
    it.each([["hassan", NIMCO], ["idil", FADUMO], ["hassan", LANDLESS], ["admin", FADUMO], ["admin", FORMER]] as const)("%s: served for %s", async (who, ownerId) => {
      const out = await call(handler, who, { params: { ownerId }, body });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
    });
    it("an Owner with no Unit but with ledger entries is not a new one: 403", async () => {
      h.db.seed("ownerLedgerTransaction", { id: hex(0xf09), companyId: C, ownerId: LANDLESS, unitId: null, type: "OWNER_TOP_UP", amount: 5, runningBalance: 5, isDeleted: false, createdAt: D("2025-05-09") });
      expect((await call(handler, "hassan", { params: { ownerId: LANDLESS }, body })).status).toBe(403);
    });
  });
  it.each([["hassan", [dayax.unit]], ["idil", [dayax.unit, waberi.unit]], ["admin", [dayax.unit, waberi.unit]]] as const)("%s: the page lists the Units of his Buildings", async (who, units) => {
    const out = await call(getOwnerById, who, { params: { ownerId: NIMCO } });
    expect(out.body.data.ownerships.map((o: any) => o.unit.id).sort()).toEqual([...units].sort());
  });
  it("a manager cannot deactivate an Owner from the edit form; an administrator can", async () => {
    const ask = (who: Who) => call(updateOwner, who, { params: { ownerId: NIMCO }, body: { name: "Renamed", isActive: false } });
    const before = everyRow();
    expect((await ask("hassan")).status).toBe(403);
    expect(everyRow()).toBe(before);
    expect((await ask("admin")).status).toBe(200);
  });
});

describe("the Owners list", () => {
  it.each([
    ["khadar", ["Landless"], 0],
    ["hassan", ["Landless", "Nimco"], 1],
    ["idil", ["Fadumo", "Landless", "Nimco"], 2],
    ["admin", ["Fadumo", "Former", "Landless", "Nimco"], 2],
  ] as const)("%s: the Owners he reaches, and the counts of the same list", async (who, names, withUnits) => {
    const out = await call(listOwners, who);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data.map((o: any) => o.name).sort()).toEqual([...names]);
    expect(out.body.pagination.totalItems).toBe(names.length);
    expect((out.body as any).meta).toEqual({ active: names.length, withUnits });
  });
  it.each([["hassan", 1, [DAYAX]], ["idil", 2, [DAYAX, WABERI]], ["admin", 2, [DAYAX, WABERI]]] as const)("%s: an Owner's Units are counted, and named, in his Buildings", async (who, count, buildings) => {
    const out = await call(listOwners, who);
    const nimco = out.body.data.find((o: any) => o.name === "Nimco");
    expect(nimco._count.ownerships).toBe(count);
    expect(buildings).toContain(nimco.ownerships[0].unit.buildingId);
  });
  it("a Building of another manager in the query: 403; his own narrows the list", async () => {
    expect(await call(listOwners, "hassan", { query: { buildingId: WABERI } })).toEqual({ status: 403, body: BUILDING_REFUSAL });
    const out = await call(listOwners, "idil", { query: { buildingId: WABERI } });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data.map((o: any) => o.name).sort()).toEqual(["Fadumo", "Nimco"]);
  });
  it("an Owner with no Unit but with ledger entries is not a new one: left out of a manager's list", async () => {
    h.db.seed("ownerLedgerTransaction", { id: hex(0xf09), companyId: C, ownerId: LANDLESS, unitId: null, type: "OWNER_TOP_UP", amount: 5, runningBalance: 5, isDeleted: false, createdAt: D("2025-05-09") });
    const out = await call(listOwners, "hassan");
    expect(out.body.data.map((o: any) => o.name)).toEqual(["Nimco"]);
  });
});

describe("linking an existing Owner to a Unit of his Building", () => {
  const FREE = hex(0x104); // a Dayax Unit with no Owner
  const LINK_REFUSAL = { success: false, error: "Only an admin can link an owner of another building to a unit", code: "INSUFFICIENT_PERMISSIONS" };
  const LINKS = [
    ["POST /units/:unitId/ownerships", createOwnershipForUnit, (ownerId: string) => ({ params: { unitId: FREE }, body: { ownerId, startDate: "2025-11-01" } }), 201],
    ["PUT /units/:unitId/assignment", upsertUnitAssignment, (ownerId: string) => ({ params: { unitId: FREE }, body: { ownerId, startDate: "2025-11-01" } }), 200],
    ["POST /owners/:ownerId/ownerships/bulk", bulkAssignUnitsToOwner, (ownerId: string) => ({ params: { ownerId }, body: { unitIds: [FREE], startDate: "2025-11-01" } }), 200],
  ] as const;
  const seedFree = () => {
    h.db.seed("unit", { id: FREE, companyId: C, buildingId: DAYAX, unitNumber: "U4", floorNumber: 1, unitType: "Other", isDeleted: false });
    h.db.seed("rentalProfile", { companyId: C, unitId: FREE, isDeleted: false });
  };
  describe.each(LINKS)("%s", (_n, handler, input, ok) => {
    it.each([
      ["hassan", "owns in another Building", FADUMO],
      ["hassan", "no longer owns in his Building", FORMER],
      ["khadar", "owns only elsewhere", NIMCO],
    ] as const)("%s: 403 for an Owner who %s, every table as it was", async (who, _o, ownerId) => {
      seedFree();
      if (who === "khadar") h.db.seed("unit", { id: hex(0x105), companyId: C, buildingId: XAMAR, unitNumber: "U5", floorNumber: 1, unitType: "Other", isDeleted: false });
      const ask = input(ownerId);
      const req = who === "khadar" ? { ...ask, params: { ...ask.params, ...("unitId" in ask.params ? { unitId: hex(0x105) } : {}) }, body: { ...ask.body, ...("unitIds" in ask.body ? { unitIds: [hex(0x105)] } : {}) } } : ask;
      const before = everyRow();
      expect(await call(handler, who, req)).toEqual({ status: 403, body: LINK_REFUSAL });
      expect(everyRow()).toBe(before);
    });
    it.each([["hassan", NIMCO], ["hassan", LANDLESS], ["admin", FADUMO], ["admin", FORMER]] as const)("%s: links %s", async (who, ownerId) => {
      seedFree();
      const out = await call(handler, who, input(ownerId));
      expect(out.status, JSON.stringify(out.body)).toBe(ok);
      expect(h.db.all("ownership").some((o: any) => o.unitId === FREE && o.ownerId === ownerId && !o.isDeleted)).toBe(true);
    });
  });
  describe("reactivating an ended Ownership links its Owner again", () => {
    const ENDED = hex(0xe04); // Former's, in Dayax
    const reopen = { isActive: true, endDate: null };
    it.each(["hassan", "idil"] as const)("%s: 403 for a former Owner he does not reach, every table as it was", async (who) => {
      const before = everyRow();
      expect(await call(updateOwnership, who, { params: { ownershipId: ENDED }, body: reopen })).toEqual({ status: 403, body: LINK_REFUSAL });
      expect(everyRow()).toBe(before);
    });
    it("an administrator reopens it", async () => {
      const out = await call(updateOwnership, "admin", { params: { ownershipId: ENDED }, body: reopen });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect(h.db.all("ownership").find((o: any) => o.id === ENDED)).toMatchObject({ isActive: true, endDate: null });
    });
    it("a manager may still end, or date, a current Ownership of his Building", async () => {
      const out = await call(updateOwnership, "hassan", { params: { ownershipId: hex(0xe01) }, body: { endDate: "2026-12-31", isActive: true } });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
    });
  });
  it("a lease on a Unit with no Owner that names an Owner of another Building: 403, every table as it was", async () => {
    seedFree();
    const before = everyRow();
    const out = await call(createLeaseForUnit, "hassan", { params: { unitId: FREE }, body: { startDate: "2025-11-01", rentAmount: 300, ownerId: FADUMO, occupantType: "OWNER" } });
    expect(out).toEqual({ status: 403, body: LINK_REFUSAL });
    expect(everyRow()).toBe(before);
  });
});

describe("the draft of an Owner Invoice, which holds the Owner's balance", () => {
  const draft = (who: Who, ownerId: string, month: string) => call(getOwnerInvoiceDraft, who, { query: { ownerId, month } });
  it.each([
    ["khadar", "has nothing in his Building", NIMCO, "1990-01"],
    ["hassan", "owns in another Building", FADUMO, "1990-01"],
    ["hassan", "no longer owns in his Building", FORMER, "2025-06"],
  ] as const)("%s: 403 for an Owner who %s, for a month in which the Owner held no Unit", async (who, _n, ownerId, month) => {
    expect(await draft(who, ownerId, month)).toEqual({ status: 403, body: BUILDING_REFUSAL });
  });
  it("a month in which the Owner also held a Unit elsewhere is refused, as before", async () => {
    expect((await draft("hassan", NIMCO, "2025-06")).status).toBe(403);
  });
  it.each([
    ["hassan", NIMCO, "1990-01", 0],
    ["hassan", LANDLESS, "2025-06", 0],
    ["hassan", FORMER, "2023-06", 1], // Units of his Building that month: he may still bill her for it
    ["idil", NIMCO, "2025-06", 2],
    ["admin", FADUMO, "1990-01", 0],
    ["admin", NIMCO, "2025-06", 2],
  ] as const)("%s: served for %s, %s, with %i lines", async (who, ownerId, month, lines) => {
    const out = await draft(who, ownerId, month);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data.lines.length).toBe(lines);
  });
});

describe("the Owner Ledger a manager is shown", () => {
  const ledger = (who: Who, ownerId: string, query: Record<string, string> = {}) => call(getOwnerLedger, who, { params: { ownerId }, query });
  const ids = (out: Answer) => out.body.data.transactions.map((t: { id: string }) => t.id);

  it.each([
    ["khadar", "has nothing in his Building", NIMCO],
    ["hassan", "owns in another Building", FADUMO],
    ["hassan", "no longer owns in his Building", FORMER],
  ] as const)("%s: 403 for an Owner who %s", async (who, _n, ownerId) => {
    const before = everyRow();
    expect(await ledger(who, ownerId)).toEqual({ status: 403, body: BUILDING_REFUSAL });
    expect(everyRow()).toBe(before);
  });

  it("a new Owner, with no Unit and no entry, has an empty ledger", async () => {
    const out = await ledger("hassan", LANDLESS);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect([ids(out), out.body.data.balance]).toEqual([[], 0]);
  });

  it.each(["hassan", "admin"] as const)("%s: another Company's Owner is a 404", async (who) => {
    expect((await ledger(who, FOREIGN_OWNER)).status).toBe(404);
  });

  it.each([
    ["hassan", [1], [dayax.unit], null],
    ["idil", [2, 1], [dayax.unit, waberi.unit], 450],
    ["admin", [3, 2, 1], [dayax.unit, waberi.unit], 450],
  ] as const)("%s: the entries and Ownerships of his Buildings; the balance when every Unit of the Owner is in them, and only an administrator's rows carry a running one", async (who, entries, units, balance) => {
    const out = await ledger(who, NIMCO);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(ids(out)).toEqual(entries.map((n) => hex(0xf00 + n)));
    expect(out.body.pagination.totalItems).toBe(entries.length);
    expect(out.body.data.ownerships.map((o: any) => o.unit.id).sort()).toEqual([...units].sort());
    expect(out.body.data.balance).toBe(balance);
    expect(out.body.data.transactions.map((t: any) => t.runningBalance)).toEqual(who === "admin" ? [450, 500, 300] : entries.map(() => undefined));
    expect(out.body.data.transactions.at(-1)).toMatchObject({ amount: 300, unit: { id: dayax.unit } });
  });

  it.each(["hassan", "idil", "admin"] as const)("%s: the same on the Unit's assignment page and in GET /financial/owner-payments", async (who) => {
    const unit = await call(getUnitAssignment, who, { params: { unitId: dayax.unit } });
    expect(unit.status, JSON.stringify(unit.body)).toBe(200);
    const list = await call(listOwnerPayments, who);
    const rows = [...unit.body.data.ledgerTransactions, ...list.body.data.flatMap((o: any) => o.recentTransactions)];
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(Object.hasOwn(row, "runningBalance")).toBe(who === "admin");
  });

  it.each([
    ["khadar", {}],
    ["hassan", { Nimco: [1] }],
    ["idil", { Nimco: [2, 1], Fadumo: [4] }],
    ["admin", { Nimco: [3, 2, 1], Fadumo: [4], Former: [5], Landless: [] }],
  ] as const)("%s: GET /financial/owner-payments lists the same Owners and the same entries", async (who, expected) => {
    const out = await call(listOwnerPayments, who);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(Object.fromEntries(out.body.data.map((o: any) => [o.name, o.recentTransactions.map((t: any) => t.id)]))).toEqual(
      Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, (v as readonly number[]).map((n) => hex(0xf00 + n))])),
    );
  });
});

describe("auto-generate", () => {
  const billed = () => h.db.all("invoice").filter((i: any) => i.notes === "Auto-generated from lease rent").map((i: any) => i.buildingId).sort();
  it.each([
    ["hassan", [DAYAX]],
    ["idil", [DAYAX, WABERI]],
    ["khadar", [XAMAR]],
    ["admin", [DAYAX, WABERI, XAMAR]],
  ] as const)("%s: one Invoice for each lease of his Buildings", async (who, buildings) => {
    const out = await call(autoGenerateInvoices, who);
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(out.body.data.createdCount).toBe(buildings.length);
    expect(billed()).toEqual([...buildings]);
  });
  it("the scheduled job's call names no Building and bills the whole Company", async () => {
    expect((await autoGenerateInvoicesForCompany(C)).createdCount).toBe(3);
    expect(billed()).toEqual([DAYAX, WABERI, XAMAR]);
  });
});

describe("a Tenant's history and statement", () => {
  const range = { from: "2025-06-01", to: "2025-07-31" };
  const ask = (handler: unknown, who: Who, query: Record<string, string> = {}) => call(handler, who, { query: { tenantId: ZAHRA, ...range, ...query } });
  const history = (out: Answer) => {
    const d = out.body.data;
    return { invoiced: d.totalInvoiced, paid: d.totalPaid, balance: d.balance, leases: d.leases.map((l: any) => l.id).sort(), payments: d.recentPayments.map((p: any) => p.id).sort() };
  };
  const DAYAX_ONLY = { invoiced: 100, paid: 40, balance: 660, leases: [dayax.lease], payments: [dayax.nowPaid] };
  const BOTH = { invoiced: 600, paid: 240, balance: 3960, leases: [dayax.lease, waberi.lease], payments: [dayax.nowPaid, waberi.nowPaid] };

  it.each([["hassan", DAYAX_ONLY], ["idil", BOTH], ["admin", BOTH]] as const)("history, %s: rows and totals of his Buildings", async (who, expected) => {
    const out = await ask(adminReportTenantHistory, who);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(history(out)).toEqual(expected);
  });
  it("history for one Building: a manager's own narrows it, another Building is a 403", async () => {
    expect(history(await ask(adminReportTenantHistory, "idil", { buildingId: DAYAX }))).toEqual(DAYAX_ONLY);
    expect(await ask(adminReportTenantHistory, "hassan", { buildingId: WABERI })).toEqual({ status: 403, body: BUILDING_REFUSAL });
  });

  it.each([
    ["hassan", { openingBalance: 600, totalDebit: 100, totalCredit: 40, closingBalance: 660 }, ["INV-NOW-1", "RCP-511"]],
    ["idil", { openingBalance: 3600, totalDebit: 600, totalCredit: 240, closingBalance: 3960 }, ["INV-NOW-1", "INV-NOW-2", "RCP-511", "RCP-512"]],
    ["admin", { openingBalance: 3600, totalDebit: 600, totalCredit: 240, closingBalance: 3960 }, ["INV-NOW-1", "INV-NOW-2", "RCP-511", "RCP-512"]],
  ] as const)("statement, %s: rows, totals and opening balance of his Buildings", async (who, totals, references) => {
    const out = await ask(adminReportTenantStatement, who);
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.data).toMatchObject(totals);
    expect(out.body.data.rows.map((r: any) => r.reference).sort()).toEqual([...references]);
  });

  it.each([["history", adminReportTenantHistory], ["statement", adminReportTenantStatement]])("%s: a manager with none of the Tenant's Buildings is refused", async (_n, handler) => {
    const out = await ask(handler, "khadar");
    expect(out.status).toBe(403);
    expect(out.body.code).toBe("BUILDING_ACCESS_DENIED");
  });
});

describe("one rule for the Building of a Payment", () => {
  const CASES = [
    ["his Invoice, no Unit", INVOICE_ONLY, { hassan: 200, idil: 200, khadar: 403, admin: 200 }],
    ["a Waberi Invoice, a Dayax Unit", CROSSED, { hassan: 403, idil: 200, khadar: 403, admin: 200 }],
    ["neither Invoice nor Unit", PLACELESS, { hassan: 403, idil: 403, khadar: 403, admin: 200 }],
  ] as const;
  const USERS_OF = Object.keys(USERS) as Who[];
  it.each([...CASES, ["cancelled, his Invoice, no Unit", CANCELLED, { hassan: 200, idil: 200, khadar: 403, admin: 200 }] as const])("viewing: %s", async (_n, paymentId, expected) => {
    for (const who of USERS_OF) {
      const out = await call(getPaymentById, who, { params: { paymentId } });
      expect(out.status, `${who} ${JSON.stringify(out.body)}`).toBe(expected[who]);
      if (out.status === 403) expect(out.body).toEqual(BUILDING_REFUSAL);
    }
  });
  it.each(CASES.flatMap(([n, id, expected]) => USERS_OF.map((who) => [n, who, id, expected[who]] as const)))("cancelling: %s, %s", async (_n, who, paymentId, status) => {
    const before = everyRow();
    const out = await call(cancelPayment, who, { params: { paymentId }, body: { reason: "Entered twice" } });
    expect(out.status, JSON.stringify(out.body)).toBe(status);
    if (status === 403) expect(everyRow()).toBe(before);
    else expect(everyRow()).not.toBe(before);
  });
});

describe("a mixed bulk payment request", () => {
  const pay = (p: typeof dayax) => ({ invoiceId: p.old, tenantId: p.tenant, amount: 10, paymentMethodId: METHOD, accountId: ACCOUNT, paymentMonth: "2025-03", paidAt: "2025-03-20T09:00:00.000Z" });
  it("one row of another Building fails the request, and nothing is written", async () => {
    const before = everyRow();
    const out = await call(createBulkPayments, "hassan", { body: { payments: [pay(dayax), pay(waberi)] } });
    expect(out.status).toBe(400);
    expect(out.body.data.failures.map((f: any) => f.index)).toEqual([1]);
    expect(everyRow()).toBe(before);
  });
  it.each(["idil", "admin"] as const)("%s: both rows are recorded", async (who) => {
    const n = h.db.all("financialPayment").length;
    const out = await call(createBulkPayments, who, { body: { payments: [pay(dayax), pay(waberi)] } });
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    expect(h.db.all("financialPayment").length).toBe(n + 2);
  });
});
