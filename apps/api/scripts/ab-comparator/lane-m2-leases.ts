/*
 * M2 lane `m2-leases` - THE 14 READ ROUTES OF admin/leases, manager/leases AND tenant/leases.
 *
 *   /api/v1/admin/leases                               /api/v1/manager/leases
 *   /api/v1/admin/leases/:leaseId                      /api/v1/manager/leases/:leaseId
 *   /api/v1/admin/leases/:leaseId/documents            /api/v1/manager/leases/:leaseId/documents
 *   /api/v1/admin/leases/:leaseId/lease-tenants        /api/v1/manager/leases/:leaseId/lease-tenants
 *   /api/v1/admin/leases/:leaseId/schedules            /api/v1/manager/leases/:leaseId/schedules
 *   /api/v1/tenant/leases
 *   /api/v1/tenant/leases/:leaseId
 *   /api/v1/tenant/leases/:leaseId/payments
 *   /api/v1/tenant/leases/:leaseId/schedules
 *
 * THE PLAN IS BUILT FROM THE MongoDB SIDE'S OWN ROWS: every Lease the fixture holds is asked about
 * through EVERY principal, one request per lease per route - so a lease outside a manager's
 * buildings, or a lease that is not the tenant's own, is asked too, and the REFUSAL is an answer
 * both sides must agree on (the scope check is exactly what a database swap can move).
 *
 * THREE KINDS OF PRINCIPAL, all real rows of the fixture, all in MongoDB ids (run.ts resolves them):
 *   - the Company ADMIN;
 *   - every MANAGER with an active StaffAssignment, carrying the Buildings those assignments give him
 *     (the real `authenticate` reads them out of StaffAssignment; requireManagerScope then judges);
 *   - every TENANT login: a User whose role is TENANT and whom a non-deleted Tenant row names by
 *     `userId`. TenantPortalController's tenantProfileForUser finds the Tenant by (userId, companyId),
 *     so the principal is the User row and the Company - nothing else is on req.user for a tenant.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { LEASES_MONEY_POINTERS, LEASES_RULES } from "./rules-m2-leases";

const id = (v: unknown) => String(v);

export const m2Leases: Lane = {
  name: "m2-leases",
  // EXACTLY scripts/m2/model-set-leases.txt, in its order: every model loaded is counted on both sides.
  fixtureModels: [
    "Company",
    "User",
    "Building",
    "UnitType",
    "Unit",
    "StaffAssignment",
    "Tenant",
    "Lease",
    "LeaseTenant",
    "RentSchedule",
    "Account",
    "PaymentMethod",
    "Invoice",
    "FinancialPayment",
    "Document",
  ],
  rules: LEASES_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...LEASES_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const leases = await ctx.db.collection("Lease").find({}).sort({ _id: 1 }).toArray();
    const leaseTenants = await ctx.db.collection("LeaseTenant").find({}).sort({ _id: 1 }).toArray();
    if (!leases.length) throw new Error("m2-leases: the fixture holds no Lease, so every :leaseId route would be unreached");

    // ---- admin and managers: the shared Lease routers, mounted under two scopes ----------------
    const staff: Array<{ prefix: string; who: string; as: Principal }> = [];
    const admin = users.find((u) => u.role === "ADMIN" && !u.isDeleted);
    if (!admin) throw new Error("m2-leases: the fixture holds no ADMIN user, so the admin routes have no real principal");
    staff.push({ prefix: "/api/v1/admin/leases", who: `admin ${String(admin.email)}`, as: { userMongoId: id(admin._id), role: "ADMIN" } });
    for (const m of users.filter((u) => u.role === "MANAGER" && !u.isDeleted)) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      if (!mine.length) continue;
      staff.push({
        prefix: "/api/v1/manager/leases",
        who: `manager ${String(m.email)} (${mine.length} building(s))`,
        as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
      });
    }
    const firstLease = leases[0];
    const firstTenantOfFirstLease = leaseTenants.find((lt) => id(lt.leaseId) === id(firstLease._id));

    for (const { prefix, who, as } of staff) {
      const add = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: `${prefix}${route}`, name: `${who}: ${name}`, template: `${prefix}${template}`, reason, as });
      add("", "leases", "", "The lease list, default paging (limit 50), ordered by updatedAt desc, with each lease's unit, building and LeaseTenants; the manager form narrows by managerLeaseUnitWhere.");
      add("", "leases page 2 limit 10", "?page=2&limit=10", "The same list with database skip/take sitting on top of the order and the scope.");
      add("", "leases status ACTIVE", "?status=ACTIVE", "An enum filter the database translates.");
      add("", "leases of one unit", `?unitId={Unit:${id(firstLease.unitId)}}`, "The unitId query filter, with the id resolved per side: the query schema's id validation is exactly what a non-ObjectId id can trip.");
      if (firstTenantOfFirstLease)
        add("", "leases of one tenant", `?tenantId={Tenant:${id(firstTenantOfFirstLease.tenantId)}}`, "The tenantId filter: a `some` relation filter on LeaseTenant, with the id resolved per side.");
      for (const l of leases) {
        const lid = id(l._id);
        add("/:leaseId", `lease ${lid}`, `/{Lease:${lid}}`, "MONEY: the single-lease read - the lease's money Floats, scheduleSummary, outstandingBalance/rentOutstanding/depositOutstanding computed from open Invoices, the 20 most recent FinancialPayments, and documents.");
        add("/:leaseId/documents", `documents of ${lid}`, `/{Lease:${lid}}/documents`, "The lease's Document rows, ordered by uploadedAt desc.");
        add("/:leaseId/lease-tenants", `lease-tenants of ${lid}`, `/{Lease:${lid}}/lease-tenants`, "The lease's LeaseTenant rows with each Tenant and its User, ordered by createdAt.");
        add("/:leaseId/schedules", `schedules of ${lid}`, `/{Lease:${lid}}/schedules`, "MONEY: every RentSchedule period of the lease with its amounts, and the covering Invoice's balance, matched by calendar month in the Company's time zone.");
      }
    }

    // ---- tenants: TenantPortal.Routes.ts's own four lease reads ---------------------------------
    const tenantRowOf = (u: Record<string, unknown>) => tenants.find((t) => t.userId && id(t.userId) === id(u._id) && t.isDeleted !== true);
    const tenantLogins = users.filter((u) => u.role === "TENANT" && !u.isDeleted && tenantRowOf(u));
    if (!tenantLogins.length) throw new Error("m2-leases: the fixture holds no TENANT user named by a Tenant row, so the tenant routes have no real principal");
    for (const u of tenantLogins) {
      const as: Principal = { userMongoId: id(u._id), role: "TENANT" };
      const t = tenantRowOf(u)!;
      const own = leaseTenants.filter((lt) => id(lt.tenantId) === id(t._id)).length;
      const who = `tenant ${String(u.email)} (${own} lease(s) of his own)`;
      const add = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: `/api/v1/tenant/leases${route}`, name: `${who}: ${name}`, template: `/api/v1/tenant/leases${template}`, reason, as });
      add("", "my leases", "", "THE TENANT SCOPE: the leases a LeaseTenant row ties this Tenant to, ordered by startDate desc.");
      for (const l of leases) {
        const lid = id(l._id);
        add("/:leaseId", `lease ${lid}`, `/{Lease:${lid}}`, "Every lease, his own and not: his own answers 200 with the unit and the building address, any other answers 404 - both sides must agree on which.");
        add("/:leaseId/schedules", `schedules of ${lid}`, `/{Lease:${lid}}/schedules`, "MONEY: his lease's RentSchedule periods with the covering Invoice's balance; 404 for a lease not his.");
        add("/:leaseId/payments", `payments of ${lid}`, `/{Lease:${lid}}/payments`, "MONEY: his lease's FinancialPayments ordered by paidAt desc, with the PaymentMethod name and the Invoice number; 404 for a lease not his.");
      }
    }
    return out;
  },
};
