import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * SECURITY #150 item 1 (7 December 2026): THE THIRD DOOR. After #26, LeaseController's create and update
 * checked only the lease's own `tenants[]`. An owner-occupier lease (`occupantType: "OWNER"` or the older
 * `occupancyType: "OWNER_OCCUPIED"`) names no tenant: `ensureTenantProfileForOwner` makes PRIMARY whatever
 * existing Tenant has the owner's email as its `contactEmail`. A manager can create PROPERTY_OWNER users,
 * so Hassan (Dayax only) could make an owner with Faarax's email (Faarax: Waberi Heights, not his), put him
 * on a vacant Dayax unit as an owner-occupier, and from then on Faarax passes every tenant check:
 *
 *   GET /manager/tenants/:faarax/documents              403
 *   POST /manager/units/:vacantDayaxUnit/leases (OWNER) 201   <- the door
 *   GET /manager/tenants/:faarax/documents              200
 *
 * Now the create / update stops with the tenant check's own 403 and writes nothing. Written to FAIL on
 * darify-platform origin/main 3a87d69c (and on sukaan-api main 0821ee0) and PASS after. The style is manager-lease-scope.i26.test.ts's: FakePrisma with
 * the schema, through the real handlers. Every name and number is invented.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/lib/digitalocean-spaces", () => ({ uploadFile: async () => ({ success: false }) }));
vi.mock("@/controller/global/audit/AuditLogController", () => ({ createAuditLog: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { listTenantDocuments } from "@/business/pm/tenants/infrastructure/tenant-document-handlers";
import { createLeaseForUnit, updateLease } from "@/controller/admin/lease/LeaseController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const FLAT_D = hex(0x101); // Dayax, leased to Zahra
const FLAT_D2 = hex(0x102); // Dayax, vacant
const FLAT_W = hex(0x201); // Waberi Heights, leased to Faarax
const LEASE_D = hex(0x301);
const LEASE_W = hex(0x302);
const ZAHRA = hex(0x0a1); // Dayax: Hassan's
const FAARAX = hex(0x0a2); // Waberi Heights: not Hassan's
const LT_ZAHRA = hex(0x401);
const LT_FAARAX = hex(0x402);
const OWNER_AS_FAARAX = hex(0x0e1); // a PROPERTY_OWNER whose email is Faarax's contactEmail
const OWNER_AS_ZAHRA = hex(0x0e2); // a PROPERTY_OWNER whose email is Zahra's contactEmail
const OWNER_FRESH = hex(0x0e3); // a PROPERTY_OWNER whose email no Tenant has
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

const TENANT_REFUSAL = { success: false, error: "Tenant is not in your assigned buildings", code: "BUILDING_ACCESS_DENIED" };

type Body = { success: boolean; data?: any; error?: unknown; code?: string };

function call(handler: unknown, opts: { params?: Record<string, string>; body?: Record<string, unknown>; manager?: boolean } = {}) {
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
  const user = (id: string, role: string, name: string, email: string) =>
    fake.seed("user", { id, companyId: C, role, name, email, password: "x", isActive: true, isDeleted: false });
  user(ADMIN, "ADMIN", "Ahmed", "ahmed@example.test");
  user(HASSAN, "MANAGER", "Hassan", "hassan@example.test");
  user(OWNER_AS_FAARAX, "PROPERTY_OWNER", "Faarax Owner Invented", "faarax@example.test");
  user(OWNER_AS_ZAHRA, "PROPERTY_OWNER", "Zahra Owner Invented", "zahra@example.test");
  user(OWNER_FRESH, "PROPERTY_OWNER", "Fresh Owner Invented", "fresh-owner@example.test");
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  const unit = (id: string, buildingId: string, no: string) =>
    fake.seed("unit", { id, companyId: C, buildingId, unitNumber: no, floorNumber: 1, unitType: "Other", isDeleted: false });
  unit(FLAT_D, DAYAX, "D1");
  unit(FLAT_D2, DAYAX, "D2");
  unit(FLAT_W, WABERI, "W1");
  const lease = (id: string, unitId: string) =>
    fake.seed("lease", { id, companyId: C, unitId, startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, securityDeposit: 0, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  lease(LEASE_D, FLAT_D);
  lease(LEASE_W, FLAT_W);
  const tenant = (id: string, name: string, email: string) =>
    fake.seed("tenant", { id, companyId: C, displayName: name, contactEmail: email, contactPhone: null, isActive: true, isDeleted: false });
  tenant(ZAHRA, "Zahra Invented", "zahra@example.test");
  tenant(FAARAX, "Faarax Invented", "faarax@example.test");
  const lt = (id: string, leaseId: string, tenantId: string) =>
    fake.seed("leaseTenant", { id, companyId: C, leaseId, tenantId, role: "PRIMARY", isPrimary: true, isActive: true, isDeleted: false });
  lt(LT_ZAHRA, LEASE_D, ZAHRA);
  lt(LT_FAARAX, LEASE_W, FAARAX);
  fake.seed("document", { companyId: C, tenantId: FAARAX, name: "Faarax passport", fileName: "passport.pdf", fileSize: 1000, fileType: "application/pdf", type: "PASSPORT", url: "https://files.example.test/faarax/passport.pdf", status: "PENDING", isRequired: false, uploadedById: ADMIN, uploadedAt: D("2026-09-01"), isDeleted: false });
  return fake;
}

/** Every collection the create / update could write, as one string. */
const written = () => JSON.stringify(["lease", "leaseTenant", "ownership", "tenant", "rentSchedule", "unit"].map((c) => h.db.all(c)));
const ownerLease = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  startDate: "2026-12-01",
  endDate: "2027-11-30",
  rentAmount: 0,
  occupantType: "OWNER",
  ownerId,
  ...extra,
});
const faaraxDocs = async () => (await call(listTenantDocuments, { params: { tenantId: FAARAX }, manager: true })).status;

describe("SECURITY #150 item 1: an owner-occupier lease cannot pull a tenant from outside the manager's buildings", () => {
  beforeEach(() => {
    world();
  });

  it("THE BYPASS SEQUENCE: documents 403 -> owner-occupier lease on a vacant Dayax unit -> documents. Now 403, 403 (nothing written), 403", async () => {
    const before = written();
    const docsBefore = await faaraxDocs();
    const create = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_AS_FAARAX), manager: true });
    const docsAfter = await faaraxDocs();
    // Unpatched (darify 3a87d69c, live 0821ee0) this is [403, 201, 200].
    expect([docsBefore, create.status, docsAfter]).toEqual([403, 403, 403]);
    expect(create.body).toEqual(TENANT_REFUSAL);
    expect(written()).toBe(before);
  });

  it("the older form occupancyType: OWNER_OCCUPIED is refused the same way", async () => {
    const before = written();
    const out = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_AS_FAARAX, { occupantType: undefined, occupancyType: "OWNER_OCCUPIED" }), manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(written()).toBe(before);
    expect(await faaraxDocs()).toBe(403);
  });

  it("the Unit's active Ownership decides the owner, as the write does: a fresh ownerId in the body does not get past it", async () => {
    h.db.seed("ownership", { companyId: C, unitId: FLAT_D2, ownerId: OWNER_AS_FAARAX, startDate: D("2026-01-01"), isActive: true, isDeleted: false });
    const before = written();
    const out = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_FRESH), manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(written()).toBe(before);
  });

  it("UPDATE: turning Hassan's own Dayax lease owner-occupied for that owner is refused; Zahra stays PRIMARY, no Ownership is made", async () => {
    const before = written();
    const out = await call(updateLease, { params: { leaseId: LEASE_D }, body: { occupantType: "OWNER", ownerId: OWNER_AS_FAARAX }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(written()).toBe(before);
    expect(h.db.all("leaseTenant").find((r) => r.id === LT_ZAHRA)!.tenantId).toBe(ZAHRA);
    expect(await faaraxDocs()).toBe(403);
  });

  it("UPDATE: the Unit's active Ownership decides the owner here too - a fresh ownerId in the body does not get past it", async () => {
    h.db.seed("ownership", { companyId: C, unitId: FLAT_D, ownerId: OWNER_AS_FAARAX, startDate: D("2026-01-01"), isActive: true, isDeleted: false });
    const before = written();
    const out = await call(updateLease, { params: { leaseId: LEASE_D }, body: { occupantType: "OWNER", ownerId: OWNER_FRESH }, manager: true });
    expect(out.status).toBe(403);
    expect(out.body).toEqual(TENANT_REFUSAL);
    expect(written()).toBe(before);
  });

  // ---- not refused: in scope, fresh, unknown, administrator ----
  it("an owner whose email is an in-scope tenant's (Zahra) is not refused", async () => {
    const out = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_AS_ZAHRA), manager: true });
    expect(out.body).not.toEqual(TENANT_REFUSAL);
    expect(out.status).toBe(201);
  });

  it("an owner no Tenant matches gets a fresh profile, as before (201)", async () => {
    const tenants = h.db.all("tenant").length;
    const out = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_FRESH), manager: true });
    expect(out.status).toBe(201);
    expect(h.db.all("tenant").length).toBe(tenants + 1);
  });

  it("an unknown owner gets the lease's own 400, the same for the manager as for the administrator", async () => {
    const ghost = hex(0xdead);
    const mgr = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(ghost), manager: true });
    world();
    const admin = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(ghost) });
    expect(mgr.status).toBe(400);
    expect(mgr.body).toEqual(admin.body);
  });

  it("a TENANT lease in scope is unchanged (201)", async () => {
    const out = await call(createLeaseForUnit, {
      params: { unitId: FLAT_D2 },
      body: { startDate: "2026-12-01", endDate: "2027-11-30", rentAmount: 300, occupantType: "TENANT", tenants: [{ tenantId: ZAHRA, role: "PRIMARY" }] },
      manager: true,
    });
    expect(out.status).toBe(201);
  });

  it("the ADMINISTRATOR is unaffected: the same owner-occupier lease is created (201) and reuses Faarax's profile", async () => {
    const out = await call(createLeaseForUnit, { params: { unitId: FLAT_D2 }, body: ownerLease(OWNER_AS_FAARAX) });
    expect(out.status).toBe(201);
    expect(out.body.data.tenants.map((t: { tenantId: string }) => t.tenantId)).toEqual([FAARAX]);
  });
});
