import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

/**
 * SECURITY #26 (the owner's ruling of 6 December 2026: fix it now, a deliberate and recorded
 * behaviour change). A building manager could read - and write - the data of a tenant who lives in a
 * building he does not manage, through the eleven manager routes that name one tenant and never asked
 * `denyIfManagerTenantDenied` (census: docs/docs/findings/SECURITY-26-manager-tenant-documents/):
 *
 *   GET  /manager/tenants/:tenantId/documents              listTenantDocuments
 *   POST /manager/tenants/:tenantId/documents              uploadTenantDocument
 *   GET  /manager/financial/tenants/:tenantId/payment-context  getTenantPaymentContext
 *   GET  /manager/pos/tenant-units/:tenantId               getTenantUnitsForPos
 *   GET  /manager/pos/ledger/:tenantId                     getPosTenantLedger
 *   POST /manager/pos/ledger/:tenantId/payments            recordPosTenantPayment
 *   GET  /manager/reports/tenant-history?tenantId=         adminReportTenantHistory
 *   GET  /manager/reports/tenant-statement?tenantId=       adminReportTenantStatement
 *   POST /manager/pos/sales           (body tenantId)      createPosSale
 *   POST /manager/users               (body tenantId)      createCompanyUser  (a TENANT login)
 *   PUT  /manager/users/:userId       (body tenantId)      updateCompanyUser  (re-linking a login)
 *
 * Written to FAIL on origin/main (db37b02c: the manager is answered for Faarax, whose only lease is
 * in Waberi Heights) and PASS after. The style is manager-pm-scope.b17.test.ts's: FakePrisma with
 * the schema, through the real handlers; only the global client, the file store and the audit log are
 * fakes; the four POS routes are driven through the guards Manager.Routes.ts registers (see viaManagerMount).
 * Hassan manages Dayax only. Every name and number is invented.
 */

const h = vi.hoisted(() => {
  // Manager.Routes.ts imports the auth middleware, whose config refuses to load without a secret.
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
  return {
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  uploads: [] as string[],
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/lib/digitalocean-spaces", () => ({
  uploadFile: async (_file: unknown, tenantId: string) => {
    h.uploads.push(tenantId);
    return { success: true, document: { fileUrl: `https://files.example.test/${tenantId}/lease.pdf` } };
  },
}));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { listTenantDocuments, uploadTenantDocument } from "@/areas/pm/tenants/infrastructure/tenant-document-handlers";
import { getTenantPaymentContext } from "@/controller/admin/financial/PaymentController";
import { createPosSale, getPosTenantLedger, getTenantUnitsForPos, recordPosTenantPayment } from "@/controller/admin/pos/PosController";
import { createCompanyUser, updateCompanyUser } from "@/controller/admin/user/CompanyUsers.Controller";
import managerRouter from "@/routes/manager/Manager.Routes";

/**
 * The POS handlers are shop code, which may not import pm (src/architecture/code-area-map.ts), so their
 * refusal is a ROUTE GUARD on the manager mount (requireManagerTenantVisible, Manager.Routes.ts). A
 * manager's POS request is therefore driven through the guards Manager.Routes.ts REALLY registers on
 * that method and path - read out of the router, so a guard that is not mounted fails here - and then
 * the handler. The admin mount has no such guard, and the admin calls the handler as he always did.
 */
function viaManagerMount(method: "get" | "post", path: string, handler: unknown) {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } };
  const layers = ((managerRouter as unknown as { stack: Layer[] }).stack).filter((l) => l.route?.path === path && l.route.methods[method]);
  if (layers.length !== 1) throw new Error(`Manager.Routes.ts registers ${layers.length} ${method.toUpperCase()} ${path} guard route(s), expected 1`);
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
const posMounted = (method: "get" | "post", path: string, handler: unknown, manager: boolean) => (manager ? viaManagerMount(method, path, handler) : handler);
import { adminReportTenantHistory, adminReportTenantStatement } from "@/controller/admin/report/AdminReportController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const FLAT_D = hex(0x101);
const FLAT_W = hex(0x201);
const LEASE_D = hex(0x301);
const LEASE_W = hex(0x302);
const ZAHRA = hex(0x0a1); // tenant in Dayax: Hassan's
const FAARAX = hex(0x0a2); // tenant in Waberi Heights: NOT Hassan's
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const HODAN = hex(0x0a3); // a second tenant in Dayax, with a tenant-portal login
const PORTAL = hex(0xaf); // Hodan's tenant-portal login
const LEASE_H = hex(0x303);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const REFUSAL = { success: false, error: "Tenant is not in your assigned buildings", code: "BUILDING_ACCESS_DENIED" };

type Body = { success: boolean; data?: any; error?: unknown; code?: string; message?: string };

/** One request through a handler. `manager: true` is Hassan, scoped as `requireManagerScope` scopes him. */
function call(
  handler: unknown,
  opts: { params?: Record<string, string>; query?: Record<string, string>; body?: Record<string, unknown>; files?: unknown[]; manager?: boolean } = {},
) {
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
    query: opts.query ?? {},
    body: opts.body ?? {},
    files: opts.files,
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
  h.uploads = [];
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: HASSAN, companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  fake.seed("unit", { id: FLAT_D, companyId: C, buildingId: DAYAX, unitNumber: "D1", floorNumber: 1, unitType: "Other", isDeleted: false });
  fake.seed("unit", { id: FLAT_W, companyId: C, buildingId: WABERI, unitNumber: "W1", floorNumber: 1, unitType: "Other", isDeleted: false });
  const tenant = (id: string, name: string, unitId: string, leaseId: string) => {
    fake.seed("tenant", { id, companyId: C, displayName: name, contactEmail: null, contactPhone: null, isActive: true, isDeleted: false });
    fake.seed("lease", { id: leaseId, companyId: C, unitId, startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
    fake.seed("leaseTenant", { companyId: C, leaseId, tenantId: id, isPrimary: true, isActive: true, isDeleted: false });
    fake.seed("document", { companyId: C, tenantId: id, name: `${name} passport`, fileName: "passport.pdf", fileSize: 1000, fileType: "application/pdf", type: "PASSPORT", url: `https://files.example.test/${id}/passport.pdf`, status: "PENDING", isRequired: false, uploadedById: ADMIN, uploadedAt: D("2026-09-01"), isDeleted: false });
  };
  tenant(ZAHRA, "Zahra Invented", FLAT_D, LEASE_D);
  tenant(FAARAX, "Faarax Invented", FLAT_W, LEASE_W);
  tenant(HODAN, "Hodan Invented", FLAT_D, LEASE_H);
  fake.seed("user", { id: PORTAL, companyId: C, role: "TENANT", name: "Hodan Invented", email: "hodan@example.test", password: "x", isActive: true, isDeleted: false });
  fake.state.collections.get("tenant")!.find((t) => t.id === HODAN)!.userId = PORTAL;
  return fake;
}

const pdf = () => [{ fieldname: "file", originalname: "lease.pdf", size: 1234, mimetype: "application/pdf", buffer: Buffer.from("%PDF-1.4") }];
const RANGE = { from: "2026-07-01", to: "2026-11-25" };

/** The eleven routes, each as one request about a given tenant. */
/**
 * `ok`: what an ALLOWED request answers, measured on this world, every one of them PAST the scope check:
 * 200; the POS payment's 400 (nothing is owed on the Shop Account) and the POS sale's 400 (the sale
 * rules want a payment status) are the shop rules answering; POST users' 500 is this FAKE's limit -
 * its `$transaction` does not show the global client the user the transaction just created, and
 * validateUserForTenantProfile reads outside it - so the allowed request reaches the handler's own
 * catch. What matters here is only that none of them is the refusal.
 */
const ROUTES: Array<{ name: string; ok: number; ask: (tenantId: string, manager: boolean) => ReturnType<typeof call> }> = [
  { name: "GET documents", ok: 200, ask: (t, manager) => call(listTenantDocuments, { params: { tenantId: t }, manager }) },
  { name: "POST documents", ok: 200, ask: (t, manager) => call(uploadTenantDocument, { params: { tenantId: t }, body: { documentType: "LEASE" }, files: pdf(), manager }) },
  { name: "GET financial payment-context", ok: 200, ask: (t, manager) => call(getTenantPaymentContext, { params: { tenantId: t }, manager }) },
  { name: "GET pos tenant-units", ok: 200, ask: (t, manager) => call(posMounted("get", "/pos/tenant-units/:tenantId", getTenantUnitsForPos, manager), { params: { tenantId: t }, manager }) },
  { name: "GET pos ledger", ok: 200, ask: (t, manager) => call(posMounted("get", "/pos/ledger/:tenantId", getPosTenantLedger, manager), { params: { tenantId: t }, manager }) },
  { name: "POST pos ledger payment", ok: 400, ask: (t, manager) => call(posMounted("post", "/pos/ledger/:tenantId/payments", recordPosTenantPayment, manager), { params: { tenantId: t }, body: { amount: 10 }, manager }) },
  { name: "POST pos sale", ok: 400, ask: (t, manager) => call(posMounted("post", "/pos/sales", createPosSale, manager), { body: { tenantId: t, unitId: t === ZAHRA ? FLAT_D : FLAT_W, lineItems: [] }, manager }) },
  { name: "POST users (a TENANT login linked to the tenant)", ok: 500, ask: (t, manager) => call(createCompanyUser, { body: { name: "New Login", email: `new-${t}@example.test`, password: "Secret-123456", role: "TENANT", tenantId: t }, manager }) },
  { name: "PUT users/:userId (re-link a TENANT login to the tenant)", ok: 200, ask: (t, manager) => call(updateCompanyUser, { params: { userId: PORTAL }, body: { tenantId: t }, manager }) },
  { name: "GET reports tenant-history", ok: 200, ask: (t, manager) => call(adminReportTenantHistory, { query: { tenantId: t, ...RANGE }, manager }) },
  { name: "GET reports tenant-statement", ok: 200, ask: (t, manager) => call(adminReportTenantStatement, { query: { tenantId: t, ...RANGE }, manager }) },
];

describe("SECURITY #26: a manager is refused a tenant outside his buildings", () => {
  beforeEach(() => {
    world();
  });

  it("the documents list: Hassan is refused Faarax (was 200 with Faarax's passport), still answered for Zahra, and the admin is unaffected", async () => {
    const out = await call(listTenantDocuments, { params: { tenantId: FAARAX }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(REFUSAL);

    const mine = await call(listTenantDocuments, { params: { tenantId: ZAHRA }, manager: true });
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((d: { name: string }) => d.name)).toEqual(["Zahra Invented passport"]);

    const admin = await call(listTenantDocuments, { params: { tenantId: FAARAX } });
    expect(admin.status).toBe(200);
    expect(admin.body.data.map((d: { name: string }) => d.name)).toEqual(["Faarax Invented passport"]);
  });

  it("the document upload: Hassan is refused Faarax BEFORE anything is stored or written; Zahra and the admin still upload", async () => {
    const before = h.db.all("document").length;
    const out = await call(uploadTenantDocument, { params: { tenantId: FAARAX }, body: { documentType: "LEASE" }, files: pdf(), manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(REFUSAL);
    expect(h.uploads).toEqual([]);
    expect(h.db.all("document").length).toBe(before);

    const mine = await call(uploadTenantDocument, { params: { tenantId: ZAHRA }, body: { documentType: "LEASE" }, files: pdf(), manager: true });
    expect(mine.status).toBe(200);
    expect(mine.body.data.tenantId).toBe(ZAHRA);

    const admin = await call(uploadTenantDocument, { params: { tenantId: FAARAX }, body: { documentType: "LEASE" }, files: pdf() });
    expect(admin.status).toBe(200);
    expect(admin.body.data.tenantId).toBe(FAARAX);
    expect(h.uploads).toEqual([ZAHRA, FAARAX]);
    expect(h.db.all("document").length).toBe(before + 2);
  });

  for (const r of ROUTES) {
    it(`${r.name}: Hassan gets exactly the siblings' 403 for Faarax`, async () => {
      const out = await r.ask(FAARAX, true);
      expect(out.status).toBe(403);
      expect(out.body).toEqual(REFUSAL);
    });
    it(`${r.name}: Hassan is answered for Zahra, and the admin for Faarax, as before`, async () => {
      const mine = await r.ask(ZAHRA, true);
      expect(mine.body.code).not.toBe("BUILDING_ACCESS_DENIED");
      expect(mine.status).toBe(r.ok);
      const admin = await r.ask(FAARAX, false);
      expect(admin.body.code).not.toBe("BUILDING_ACCESS_DENIED");
      expect(admin.status).toBe(r.ok);
    });
  }

  it("the POS payment: Hassan's refused payment for Faarax writes nothing", async () => {
    const before = h.db.all("posTenantPayment").length;
    const out = await call(viaManagerMount("post", "/pos/ledger/:tenantId/payments", recordPosTenantPayment), { params: { tenantId: FAARAX }, body: { amount: 10 }, manager: true });
    expect(out.status).toBe(403);
    expect(h.db.all("posTenantPayment").length).toBe(before);
  });

  it("the user writes: Hassan's refused login for Faarax creates no user, and his refused re-link leaves Hodan's login where it was", async () => {
    const users = h.db.all("user").length;
    const created = await call(createCompanyUser, { body: { name: "New Login", email: "new@example.test", password: "Secret-123456", role: "TENANT", tenantId: FAARAX }, manager: true });
    expect(created.status).toBe(403);
    expect(h.db.all("user").length).toBe(users);

    const relinked = await call(updateCompanyUser, { params: { userId: PORTAL }, body: { tenantId: FAARAX }, manager: true });
    expect(relinked.status).toBe(403);
    expect(h.db.all("tenant").find((t) => t.id === HODAN)!.userId).toBe(PORTAL);
    expect(h.db.all("tenant").find((t) => t.id === FAARAX)!.userId ?? null).toBeNull();
  });

  it("the POS sale: Hassan's refused sale to Faarax writes nothing", async () => {
    const sales = h.db.all("posSale").length;
    const out = await call(viaManagerMount("post", "/pos/sales", createPosSale), { body: { tenantId: FAARAX, unitId: FLAT_W, lineItems: [] }, manager: true });
    expect(out.status).toBe(403);
    expect(h.db.all("posSale").length).toBe(sales);
  });

  it("the POS guard leaves a tenant that does not exist to the handler: still its own 404 / 400, not the refusal", async () => {
    const ghost = hex(0xdead);
    const units = await call(viaManagerMount("get", "/pos/tenant-units/:tenantId", getTenantUnitsForPos), { params: { tenantId: ghost }, manager: true });
    expect(units.status).toBe(404);
    const sale = await call(viaManagerMount("post", "/pos/sales", createPosSale), { body: { tenantId: ghost, unitId: FLAT_D, lineItems: [] }, manager: true });
    expect(sale.status).toBe(400);
    expect(sale.body.error).toBe("Invalid tenant");
  });

  it("a tenant that does not exist is still the 404 it was, for the manager as for the admin", async () => {
    const ghost = hex(0xdead);
    expect((await call(listTenantDocuments, { params: { tenantId: ghost }, manager: true })).status).toBe(404);
    expect((await call(listTenantDocuments, { params: { tenantId: ghost } })).status).toBe(404);
  });
});
