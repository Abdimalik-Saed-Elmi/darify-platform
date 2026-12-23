import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * SECURITY #26, review round (6 December 2026): the BYPASS. The lease-tenant routes and the lease
 * documents routes never asked whether the lease is in the manager's buildings - so Hassan could put
 * Faarax (a tenant of Waberi Heights, not his) onto a lease in Dayax (his), after which Faarax passes
 * `denyIfManagerTenantDenied` on every one of the eleven tenant routes. Now:
 *
 *   GET    /manager/leases/:leaseId/lease-tenants      listLeaseTenantsForLease   lease's building
 *   POST   /manager/leases/:leaseId/lease-tenants      addLeaseTenant             lease's building AND the tenant
 *   PUT    /manager/lease-tenants/:leaseTenantId       updateLeaseTenant          lease's building
 *   DELETE /manager/lease-tenants/:leaseTenantId       deleteLeaseTenant          lease's building
 *   GET    /manager/leases/:leaseId/documents          listLeaseDocuments         lease's building
 *   POST   /manager/leases/:leaseId/documents          uploadLeaseDocument        lease's building
 *
 * The building refusal is LeaseController's own (getLease etc.): 403 "Building not in your
 * assignments". Written to FAIL on the branch before this round (d0d37996) and PASS after. The
 * style is manager-tenant-scope.i26.test.ts's. Every name and number is invented.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  uploads: [] as string[],
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/lib/digitalocean-spaces", () => ({
  uploadFile: async (_file: unknown, ownerId: string) => {
    h.uploads.push(ownerId);
    return { success: true, document: { fileUrl: `https://files.example.test/${ownerId}/lease.pdf` } };
  },
}));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { addLeaseTenant, deleteLeaseTenant, listLeaseTenantsForLease, updateLeaseTenant } from "@/controller/admin/lease/LeaseTenantController";
import { listLeaseDocuments, uploadLeaseDocument } from "@/controller/admin/lease/LeaseDocumentController";
import { listTenantDocuments } from "@/business/pm/tenants/infrastructure/tenant-document-handlers";
import { createLeaseForUnit, updateLease } from "@/controller/admin/lease/LeaseController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const FLAT_D = hex(0x101);
const FLAT_W = hex(0x201);
const FLAT_D2 = hex(0x102); // vacant, Dayax
const LEASE_D = hex(0x301);
const LEASE_W = hex(0x302);
const ZAHRA = hex(0x0a1); // Dayax: Hassan's
const FAARAX = hex(0x0a2); // Waberi Heights: not Hassan's
const NEWCOMER = hex(0x0a4); // no lease anywhere yet
const LT_ZAHRA = hex(0x401);
const LT_FAARAX = hex(0x402);
const LT_ZAHRA_CO = hex(0x403);
const LT_FAARAX_CO = hex(0x404);
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const BUILDING_REFUSAL = { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" };
const TENANT_REFUSAL = { success: false, error: "Tenant is not in your assigned buildings", code: "BUILDING_ACCESS_DENIED" };

type Body = { success: boolean; data?: any; error?: unknown; code?: string };

function call(
  handler: unknown,
  opts: { params?: Record<string, string>; body?: Record<string, unknown>; files?: unknown[]; manager?: boolean } = {},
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
    query: {},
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
  const lease = (id: string, unitId: string) =>
    fake.seed("lease", { id, companyId: C, unitId, startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  lease(LEASE_D, FLAT_D);
  lease(LEASE_W, FLAT_W);
  const tenant = (id: string, name: string) =>
    fake.seed("tenant", { id, companyId: C, displayName: name, contactEmail: null, contactPhone: null, isActive: true, isDeleted: false });
  tenant(ZAHRA, "Zahra Invented");
  tenant(FAARAX, "Faarax Invented");
  tenant(NEWCOMER, "Newcomer Invented");
  const lt = (id: string, leaseId: string, tenantId: string, role: string) =>
    fake.seed("leaseTenant", { id, companyId: C, leaseId, tenantId, role, isPrimary: role === "PRIMARY", isActive: true, isDeleted: false });
  lt(LT_ZAHRA, LEASE_D, ZAHRA, "PRIMARY");
  lt(LT_FAARAX, LEASE_W, FAARAX, "PRIMARY");
  lt(LT_ZAHRA_CO, LEASE_D, NEWCOMER, "CO_TENANT");
  lt(LT_FAARAX_CO, LEASE_W, NEWCOMER, "CO_TENANT");
  fake.seed("document", { companyId: C, tenantId: FAARAX, name: "Faarax passport", fileName: "passport.pdf", fileSize: 1000, fileType: "application/pdf", type: "PASSPORT", url: "https://files.example.test/faarax/passport.pdf", status: "PENDING", isRequired: false, uploadedById: ADMIN, uploadedAt: D("2026-09-01"), isDeleted: false });
  return fake;
}

const pdf = () => [{ fieldname: "file", originalname: "lease.pdf", size: 1234, mimetype: "application/pdf", buffer: Buffer.from("%PDF-1.4") }];
const liveRows = (leaseId: string) => h.db.all("leaseTenant").filter((r) => r.leaseId === leaseId && !r.isDeleted).length;

describe("SECURITY #26 review round: the lease routes are scoped to the manager's buildings", () => {
  beforeEach(() => {
    world();
  });

  it("THE BYPASS: Hassan cannot put Faarax onto his own Dayax lease, so Faarax's documents stay refused", async () => {
    const before = liveRows(LEASE_D);
    const add = await call(addLeaseTenant, { params: { leaseId: LEASE_D }, body: { tenantId: FAARAX, role: "CO_TENANT" }, manager: true });
    expect(add.status).toBe(403);
    expect(add.body).toEqual(TENANT_REFUSAL);
    expect(liveRows(LEASE_D)).toBe(before);
    const docs = await call(listTenantDocuments, { params: { tenantId: FAARAX }, manager: true });
    expect(docs.status).toBe(403);
  });

  it("add: a lease outside his buildings is refused before anything is written", async () => {
    const before = liveRows(LEASE_W);
    const out = await call(addLeaseTenant, { params: { leaseId: LEASE_W }, body: { tenantId: ZAHRA, role: "CO_TENANT" }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(BUILDING_REFUSAL);
    expect(liveRows(LEASE_W)).toBe(before);
  });

  it("add: the admin still adds Faarax to the Dayax lease (no manager scope, nothing refused)", async () => {
    const out = await call(addLeaseTenant, { params: { leaseId: LEASE_D }, body: { tenantId: FAARAX, role: "CO_TENANT" } });
    expect(out.body.code).not.toBe("BUILDING_ACCESS_DENIED");
    expect(out.status).not.toBe(403);
  });

  it("add: Hassan may still put a tenant with no lease anywhere onto his own lease (not refused)", async () => {
    h.db.state.collections.set("leaseTenant", h.db.all("leaseTenant").filter((r) => r.tenantId !== NEWCOMER));
    const out = await call(addLeaseTenant, { params: { leaseId: LEASE_D }, body: { tenantId: NEWCOMER, role: "CO_TENANT" }, manager: true });
    expect(out.body.code).not.toBe("BUILDING_ACCESS_DENIED");
    expect(out.status).not.toBe(403);
  });

  it("list lease-tenants: refused for the Waberi lease, answered for the Dayax lease, admin unaffected", async () => {
    const out = await call(listLeaseTenantsForLease, { params: { leaseId: LEASE_W }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(BUILDING_REFUSAL);
    expect((await call(listLeaseTenantsForLease, { params: { leaseId: LEASE_D }, manager: true })).status).toBe(200);
    expect((await call(listLeaseTenantsForLease, { params: { leaseId: LEASE_W } })).status).toBe(200);
  });

  it("update lease-tenant: refused on the Waberi lease and nothing changes; allowed on Dayax", async () => {
    const out = await call(updateLeaseTenant, { params: { leaseTenantId: LT_FAARAX_CO }, body: { role: "GUARANTOR" }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(BUILDING_REFUSAL);
    expect(h.db.all("leaseTenant").find((r) => r.id === LT_FAARAX_CO)!.role).toBe("CO_TENANT");
    const mine = await call(updateLeaseTenant, { params: { leaseTenantId: LT_ZAHRA_CO }, body: { role: "GUARANTOR" }, manager: true });
    expect(mine.body.code).not.toBe("BUILDING_ACCESS_DENIED");
    expect(mine.status).not.toBe(403);
  });

  it("delete lease-tenant: refused on the Waberi lease and the row stays; allowed on Dayax and for the admin", async () => {
    const out = await call(deleteLeaseTenant, { params: { leaseTenantId: LT_FAARAX_CO }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(BUILDING_REFUSAL);
    expect(h.db.all("leaseTenant").find((r) => r.id === LT_FAARAX_CO)!.isDeleted).toBe(false);
    const mine = await call(deleteLeaseTenant, { params: { leaseTenantId: LT_ZAHRA_CO }, manager: true });
    expect(mine.status).not.toBe(403);
    const admin = await call(deleteLeaseTenant, { params: { leaseTenantId: LT_FAARAX_CO } });
    expect(admin.status).not.toBe(403);
  });

  it("lease documents: list and upload refused for the Waberi lease (nothing stored); answered for Dayax and for the admin", async () => {
    const list = await call(listLeaseDocuments, { params: { leaseId: LEASE_W }, manager: true });
    expect(list.status).toBe(403);
    expect(list.body).toEqual(BUILDING_REFUSAL);
    const up = await call(uploadLeaseDocument, { params: { leaseId: LEASE_W }, body: { documentType: "LEASE" }, files: pdf(), manager: true });
    expect(up.status).toBe(403);
    expect(up.body).toEqual(BUILDING_REFUSAL);
    expect(h.uploads).toEqual([]);
    expect((await call(listLeaseDocuments, { params: { leaseId: LEASE_D }, manager: true })).status).toBe(200);
    expect((await call(listLeaseDocuments, { params: { leaseId: LEASE_W } })).status).toBe(200);
    const mineUp = await call(uploadLeaseDocument, { params: { leaseId: LEASE_D }, body: { documentType: "LEASE" }, files: pdf(), manager: true });
    expect(mineUp.status).not.toBe(403);
  });
  // ---- second review round (6 Dec 2026): the lease's own tenants[] was the same door ----
  it("THE SECOND DOOR: PUT /leases/:leaseId with tenants:[Faarax] on Hassan's own lease is refused, nothing written, Faarax stays refused", async () => {
    const before = JSON.stringify(h.db.all("leaseTenant"));
    const out = await call(updateLease, { params: { leaseId: LEASE_D }, body: { tenants: [{ tenantId: FAARAX, role: "PRIMARY" }] }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(JSON.stringify(h.db.all("leaseTenant"))).toBe(before);
    expect((await call(listTenantDocuments, { params: { tenantId: FAARAX }, manager: true })).status).toBe(403);
  });

  it("POST /units/:unitId/leases with tenants:[Faarax] on a VACANT Dayax unit is refused and creates no lease", async () => {
    h.db.seed("unit", { id: FLAT_D2, companyId: C, buildingId: DAYAX, unitNumber: "D2", floorNumber: 1, unitType: "Other", isDeleted: false });
    const leases = h.db.all("lease").length;
    const out = await call(createLeaseForUnit, {
      params: { unitId: FLAT_D2 },
      body: { startDate: "2026-12-01", endDate: "2027-11-30", rentAmount: 300, occupantType: "TENANT", occupancyType: "RENTAL", tenants: [{ tenantId: FAARAX, role: "PRIMARY" }] },
      manager: true,
    });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(h.db.all("lease").length).toBe(leases);
  });

  it("update / create: a tenant inside his buildings, an unknown id, and the admin are NOT refused by the tenant check", async () => {
    const mine = await call(updateLease, { params: { leaseId: LEASE_D }, body: { tenants: [{ tenantId: ZAHRA, role: "PRIMARY" }] }, manager: true });
    expect(mine.body).not.toEqual(TENANT_REFUSAL);
    const unknown = await call(updateLease, { params: { leaseId: LEASE_D }, body: { tenants: [{ tenantId: hex(0xfff), role: "PRIMARY" }] }, manager: true });
    expect(unknown.body).not.toEqual(TENANT_REFUSAL);
    const admin = await call(createLeaseForUnit, {
      params: { unitId: FLAT_D },
      body: { startDate: "2026-12-01", endDate: "2027-11-30", rentAmount: 300, occupantType: "TENANT", occupancyType: "RENTAL", tenants: [{ tenantId: FAARAX, role: "PRIMARY" }] },
    });
    expect(admin.body).not.toEqual(TENANT_REFUSAL);
  });
});
