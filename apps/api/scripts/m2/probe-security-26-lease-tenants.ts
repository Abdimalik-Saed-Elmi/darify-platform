/**
 * SECURITY #26, second review round (6 Dec 2026): the MongoDB-arm before/after of the lease's own
 * `tenants[]` door, through the APPLICATION'S OWN HANDLERS on a real mongod. It reads and WRITES the
 * database named by DATABASE_URL, so it refuses anything but 127.0.0.1 and a database whose name ends
 * in `_src` (a lane's throwaway copy of the shared fixture, made by a retake's `source` step).
 *
 *   DATABASE_URL="mongodb://127.0.0.1:27641/m2_p66_reports_manager_src?replicaSet=i26rm" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-security-26-lease-tenants.ts
 *
 * It picks, from the fixture: a MANAGER with assignments; a live lease in one of his buildings; a tenant
 * whose every live lease is OUTSIDE his buildings ("outside"); a unit of his with no live lease. Then:
 *   1. GET /manager/tenants/<outside>/documents           (expected 403 either way)
 *   2. PUT /manager/leases/<his lease> tenants:[outside]  (the door)
 *   3. GET /manager/tenants/<outside>/documents again     (403 -> 200 if the door is open)
 *   4. POST /manager/units/<his vacant unit>/leases tenants:[outside]
 */
import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { createLeaseForUnit, updateLease } from "@/controller/admin/lease/LeaseController";
import { listTenantDocuments } from "@/business/pm/tenants/infrastructure/tenant-document-handlers";

const url = process.env.DATABASE_URL ?? "";
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/[a-z0-9_]+_src\?/.test(url)) {
  console.error("refusing: DATABASE_URL must be a lane's _src copy on 127.0.0.1");
  process.exit(2);
}

function call(handler: unknown, user: { id: string; companyId: string; email: string }, buildingIds: string[], params: Record<string, string>, body: unknown = {}) {
  let status = 200;
  let payload: any = null;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
    headersSent: false,
  };
  const req = {
    params, body, query: {}, files: [], headers: {}, baseUrl: "/api/v1/manager", originalUrl: "", ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" }, get: () => undefined,
    user: { ...user, role: "MANAGER", name: "manager", buildingIds },
    managerScope: { companyId: user.companyId, buildingIds },
  };
  return Promise.resolve((handler as (q: Request, s: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: payload }));
}

async function main() {
  const managers = await prisma.user.findMany({ where: { role: "MANAGER", isDeleted: false }, select: { id: true, companyId: true, email: true } });
  for (const m of managers) {
    if (!m.companyId) continue;
    const buildingIds = (await prisma.staffAssignment.findMany({ where: { userId: m.id, isDeleted: false, isActive: true }, select: { buildingId: true } })).map((a) => a.buildingId);
    if (!buildingIds.length) continue;
    const myLease = await prisma.lease.findFirst({ where: { companyId: m.companyId, isDeleted: false, status: "ACTIVE", unit: { buildingId: { in: buildingIds } } }, select: { id: true } });
    const tenants = await prisma.tenant.findMany({ where: { companyId: m.companyId, isDeleted: false }, select: { id: true, leaseTenants: { where: { isDeleted: false }, select: { lease: { select: { isDeleted: true, unit: { select: { buildingId: true } } } } } } } });
    const outside = tenants.find((t) => t.leaseTenants.some((lt) => !lt.lease.isDeleted) && t.leaseTenants.every((lt) => lt.lease.isDeleted || !buildingIds.includes(lt.lease.unit.buildingId)));
    const units = await prisma.unit.findMany({ where: { companyId: m.companyId, isDeleted: false, buildingId: { in: buildingIds } }, select: { id: true, leases: { where: { isDeleted: false, status: { in: ["ACTIVE", "PENDING"] } }, select: { id: true } } } });
    const vacant = units.find((u) => u.leases.length === 0);
    if (!myLease || !outside) continue;
    const u = { id: m.id, companyId: m.companyId, email: m.email };
    const line = (step: string, r: { status: number; body: any }) => console.log(JSON.stringify({ step, status: r.status, body: JSON.stringify(r.body).slice(0, 140) }));
    console.log(JSON.stringify({ manager: m.email, buildings: buildingIds.length, lease: myLease.id, outsideTenant: outside.id, vacantUnit: vacant?.id ?? null }));
    line("1 GET documents of the outside tenant", await call(listTenantDocuments, u, buildingIds, { tenantId: outside.id }));
    line("2 PUT his lease tenants:[outside PRIMARY]", await call(updateLease, u, buildingIds, { leaseId: myLease.id }, { tenants: [{ tenantId: outside.id, role: "PRIMARY" }] }));
    const onLease = await prisma.leaseTenant.count({ where: { leaseId: myLease.id, tenantId: outside.id, isDeleted: false } });
    console.log(JSON.stringify({ step: "  outside tenant now on his lease (LeaseTenant rows)", count: onLease }));
    line("3 GET documents of the outside tenant again", await call(listTenantDocuments, u, buildingIds, { tenantId: outside.id }));
    if (vacant) {
      const before = await prisma.lease.count({ where: { unitId: vacant.id, isDeleted: false } });
      line("4 POST his vacant unit's leases tenants:[outside PRIMARY]", await call(createLeaseForUnit, u, buildingIds, { unitId: vacant.id }, { startDate: "2026-12-01", endDate: "2027-11-30", rentAmount: 300, occupantType: "TENANT", occupancyType: "RENTAL", tenants: [{ tenantId: outside.id, role: "PRIMARY" }] }));
      const after = await prisma.lease.count({ where: { unitId: vacant.id, isDeleted: false } });
      console.log(JSON.stringify({ step: "  leases on the vacant unit", before, after }));
    } else console.log(JSON.stringify({ step: "4 skipped: no vacant unit in his buildings" }));
    return;
  }
  console.log("no manager with a lease of his own and an outside tenant in this fixture");
}
main().then(() => prisma.$disconnect(), async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
