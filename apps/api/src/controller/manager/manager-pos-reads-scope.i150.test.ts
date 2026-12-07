import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * SECURITY #150 item 3 (7 December 2026): the three POS reads had no manager scope, so Hassan (Dayax only)
 * saw other buildings' tenants' sales and Shop Account balances:
 *
 *   GET /manager/pos/sales           listPosSales     now: only sales made at a Unit in his Buildings
 *   GET /manager/pos/sales/:saleId   getPosSaleById   now: 403 "Building not in your assignments" when the
 *                                                     sale's Unit is outside them (after the 404 check)
 *   GET /manager/pos/ledger          listPosLedgers   now: only the Tenants he may see (the rule of every
 *                                                     tenant route, so it agrees with /pos/ledger/:tenantId)
 *
 * The POS handlers are shop code, which may not import pm (darify-platform's architecture gate): the sales
 * reads read the scope `requireManagerScope` left on the request (as stock does); the ledger list is
 * narrowed by the ids a ROUTE GUARD on the manager mount works out (requireManagerVisibleTenantIds), and
 * a manager request that arrives without them is refused rather than answered the whole Company.
 * The ledger list is therefore driven through the guard Manager.Routes.ts really registers (viaManagerMount,
 * as in manager-tenant-scope.i26.test.ts). Written to FAIL on darify-platform origin/main 3a87d69c (and on sukaan-api main 0821ee0) and PASS after.
 * Every name and number is invented.
 */

const h = vi.hoisted(() => {
  // Manager.Routes.ts imports the auth middleware, whose config refuses to load without a secret.
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { getPosSaleById, listPosLedgers, listPosSales } from "@/controller/admin/pos/PosController";
import managerRouter from "@/routes/manager/Manager.Routes";

function viaManagerMount(method: "get" | "post", path: string, handler: unknown) {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } };
  const stack = (managerRouter as unknown as { stack: Array<Layer & { regexp?: RegExp }> }).stack;
  const layers = stack.filter((l) => l.route?.path === path && l.route.methods[method]);
  if (layers.length !== 1) throw new Error(`Manager.Routes.ts registers ${layers.length} ${method.toUpperCase()} ${path} guard route(s), expected 1`);
  const posMount = stack.findIndex((l) => !l.route && !!l.regexp?.test("/pos/x") && !l.regexp.test("/not-pos/x"));
  if (posMount < 0) throw new Error("Manager.Routes.ts mounts no /pos router");
  if (stack.indexOf(layers[0]) > posMount) throw new Error(`${method.toUpperCase()} ${path} guard is registered after the /pos router, so it never runs`);
  const guards = layers[0].route!.stack.map((s) => s.handle);
  return async (req: Request, res: Response) => {
    for (const g of guards) {
      let passed = false;
      await g(req, res, () => {
        passed = true;
      });
      if (!passed) return;
    }
    return (handler as (req: Request, res: Response) => unknown)(req, res);
  };
}

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const FLAT_D = hex(0x101);
const FLAT_W = hex(0x201);
const LEASE_D = hex(0x301);
const LEASE_W = hex(0x302);
const ZAHRA = hex(0x0a1); // Dayax: Hassan's
const FAARAX = hex(0x0a2); // Waberi Heights: not Hassan's
const SALE_D = hex(0x501);
const SALE_W = hex(0x502);
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const BUILDING_REFUSAL = { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" };

type Body = { success: boolean; data?: any; error?: unknown; code?: string };

function call(handler: unknown, opts: { params?: Record<string, string>; query?: Record<string, string>; manager?: boolean } = {}) {
  let status = 200;
  let body = {} as Body;
  const res = {
    headersSent: false,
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
    query: opts.query ?? {},
    body: {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: opts.manager
      ? { id: HASSAN, email: "hassan@example.test", companyId: C, role: "MANAGER", name: "Hassan", buildingIds: [DAYAX] }
      : { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    ...(opts.manager ? { managerScope: { companyId: C, buildingIds: [DAYAX] } } : {}),
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: HASSAN, companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  fake.seed("unit", { id: FLAT_D, companyId: C, buildingId: DAYAX, unitNumber: "D1", floorNumber: 1, unitType: "Other", isDeleted: false });
  fake.seed("unit", { id: FLAT_W, companyId: C, buildingId: WABERI, unitNumber: "W1", floorNumber: 1, unitType: "Other", isDeleted: false });
  const lease = (id: string, unitId: string) =>
    fake.seed("lease", { id, companyId: C, unitId, startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  lease(LEASE_D, FLAT_D);
  lease(LEASE_W, FLAT_W);
  const tenant = (id: string, name: string) =>
    fake.seed("tenant", { id, companyId: C, displayName: name, contactEmail: null, contactPhone: null, isActive: true, isDeleted: false });
  tenant(ZAHRA, "Zahra Invented");
  tenant(FAARAX, "Faarax Invented");
  fake.seed("leaseTenant", { companyId: C, leaseId: LEASE_D, tenantId: ZAHRA, role: "PRIMARY", isPrimary: true, isActive: true, isDeleted: false });
  fake.seed("leaseTenant", { companyId: C, leaseId: LEASE_W, tenantId: FAARAX, role: "PRIMARY", isPrimary: true, isActive: true, isDeleted: false });
  const sale = (id: string, no: string, tenantId: string, unitId: string, owed: number) =>
    fake.seed("posSale", { id, companyId: C, saleNumber: no, tenantId, unitId, cashierId: ADMIN, grandTotal: 50, subtotal: 50, discountAmount: 0, amountPaid: 50 - owed, amountOwed: owed, paymentStatus: owed ? "CUSTOMER_ACCOUNT" : "PAID", status: "COMPLETED", soldAt: D("2026-11-01"), isDeleted: false });
  sale(SALE_D, "S-0001", ZAHRA, FLAT_D, 20);
  sale(SALE_W, "S-0002", FAARAX, FLAT_W, 30);
  return fake;
}

const saleIds = (b: Body) => (b.data.sales as Array<{ id: string }>).map((s) => s.id).sort();
const ledgerTenantIds = (b: Body) => (b.data as Array<{ tenantId?: string; tenant?: { id: string }; id?: string }>).map((r) => r.tenantId ?? r.tenant?.id ?? r.id).sort();

describe("SECURITY #150 item 3: a manager's POS reads are scoped to his buildings", () => {
  beforeEach(() => {
    world();
  });

  it("GET /pos/sales: Hassan sees only the Dayax sale; the admin sees both", async () => {
    const mgr = await call(listPosSales, { manager: true });
    expect(mgr.status).toBe(200);
    expect(saleIds(mgr.body)).toEqual([SALE_D]);
    expect(mgr.body.data.total).toBe(1);
    const admin = await call(listPosSales);
    expect(saleIds(admin.body)).toEqual([SALE_D, SALE_W].sort());
  });

  it("GET /pos/sales?tenantId=<Faarax> answers Hassan nothing, and a search does not widen the scope", async () => {
    const byTenant = await call(listPosSales, { query: { tenantId: FAARAX }, manager: true });
    expect(saleIds(byTenant.body)).toEqual([]);
    const search = await call(listPosSales, { query: { search: "S-000" }, manager: true });
    expect(saleIds(search.body)).toEqual([SALE_D]);
  });

  it("GET /pos/sales/:saleId: a Waberi sale is 403 with the building refusal; his own sale and the admin are answered; a missing sale is still 404", async () => {
    const out = await call(getPosSaleById, { params: { saleId: SALE_W }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(BUILDING_REFUSAL);
    expect((await call(getPosSaleById, { params: { saleId: SALE_D }, manager: true })).status).toBe(200);
    expect((await call(getPosSaleById, { params: { saleId: SALE_W } })).status).toBe(200);
    const ghost = hex(0xdead);
    const mgr404 = await call(getPosSaleById, { params: { saleId: ghost }, manager: true });
    const admin404 = await call(getPosSaleById, { params: { saleId: ghost } });
    expect(mgr404.status).toBe(404);
    expect(mgr404.body).toEqual(admin404.body);
  });

  it("GET /pos/ledger through the manager mount: only Zahra's Shop Account; the admin sees both", async () => {
    const mgr = await call(viaManagerMount("get", "/pos/ledger", listPosLedgers), { manager: true });
    expect(mgr.status).toBe(200);
    expect(ledgerTenantIds(mgr.body)).toEqual([ZAHRA]);
    const admin = await call(listPosLedgers);
    expect(admin.status).toBe(200);
    expect(ledgerTenantIds(admin.body)).toEqual([ZAHRA, FAARAX].sort());
  });

  it("GET /pos/ledger: a manager request that bypasses the guard is NOT answered the whole Company", async () => {
    const out = await call(listPosLedgers, { manager: true });
    expect(out.status).toBe(500);
    expect(JSON.stringify(out.body)).not.toContain(FAARAX);
  });
});
