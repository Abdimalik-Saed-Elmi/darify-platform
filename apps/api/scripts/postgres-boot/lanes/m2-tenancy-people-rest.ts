/*
 * THE HARNESS LANE `m2-tenancy-people-rest` (#121): everything of m2-tenancy-people that is not the module.
 *
 * #121 split the MIXED lane `m2-tenancy-people` of lane-mounts.ts (c7af2230) in two: `m2-tenancy-people-module` mounts the
 * buildings/core module's routers and nothing else, `m2-tenancy-people-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import companyUsersRoutes from "@/routes/admin/user/CompanyUsers.Routes";
import leaseUnderTenantRoutes from "@/routes/admin/lease/LeaseUnderTenant.Routes";
import unitAssignmentListRoutes from "@/routes/admin/owner/UnitAssignment.Routes";

/**
 * #203: the tenant reads of this lane are served by NestJS (src/areas/pm/tenants, through
 * src/routes/nest/binders/tenants.ts); their Express routers (Tenant.Routes.ts, TenantDocuments.Routes.ts) are deleted.
 */
export const ported = [
  "GET /api/v1/admin/tenants",
  "GET /api/v1/admin/tenants/:tenantId",
  "GET /api/v1/admin/tenants/:tenantId/documents",
  "GET /api/v1/manager/tenants",
  "GET /api/v1/manager/tenants/:tenantId",
  "GET /api/v1/manager/tenants/:tenantId/documents",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-tenancy-people` (tickets 46 and 61): all 24 of the ticket's read routes are mounted -
   * #121: this half mounts all but facilities, unit types and persons (m2-tenancy-people-module).
   *
   * admin: src/routes/admin/index.ts:100-108 then :158, :165-177 and :256 - (authenticate: harness),
   * requireWritableCompany, authorize(ADMIN), then the mounts in that file's own order, each with the
   * requirePmForWrites that file puts in front of it (a pass-through for a GET, mounted so the chain
   * is the application's). The routers are imported whole; each registers exactly this lane's GETs
   * and its own writes (the comparator issues GETs only and enumerates GETs).
   *
   * STATUS-LITERAL SITES, MOUNTED AS-IS (review of PR #24, adopted): Tenant.Routes.ts (admin GET
   * /tenants, GET /tenants/:tenantId) and UnitAssignment.Routes.ts (GET /unit-assignments, admin and
   * manager) answer the Occupancy question with `LeaseStatus.ACTIVE` (TenantController.ts:70, :435;
   * UnitAssignmentController.ts:270, :433) where Occupancy is ACTIVE + RENEWED. That literal IS today's
   * behaviour and Phase 1 ports faithfully; the predicate is ticket 43's. The fixture holds no RENEWED
   * lease, so a pass here says nothing about the predicate.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/users", companyUsersRoutes);
  admin.use("/unit-assignments", requirePmForWrites("/unit-assignments"), unitAssignmentListRoutes);
  admin.use("/tenants/:tenantId/leases", requirePmForWrites("/tenants/:tenantId/leases"), leaseUnderTenantRoutes);
  // #203: /tenants/:tenantId/documents and /tenants are served by NestJS; see `ported`.
  app.use("/api/v1/admin", admin);

  /*
   * manager: Manager.Routes.ts:59-62 then :68, :75, :79-80, :87-89 - the same routers, under the
   * manager scope, in that file's own order.
   *
   * MOUNTED UNDER THE OWNER'S RULING #25(a) (ticket 61): manager GET /users, /users/:userId,
   * /tenants, /tenants/:tenantId and /tenants/:tenantId/leases. THE OLD SYSTEM ITSELF ANSWERS 500
   * on them: Prisma 6.12's MongoDB connector fails any `OR` that combines `some` and `none` on one
   * relation ("The argument to $size must be an array, but was of type: missing", MongoDB 8.2.5),
   * and managerVisibleUsersWhere and managerTenantVisibleWhere / denyIfManagerTenantDenied
   * (utils/manager-scope.ts) are exactly that shape. PostgreSQL answers them. Ticket 46 left them
   * unmounted pending a product decision; the owner ruled (a) on issue #25: PostgreSQL keeps
   * working, and the 500-vs-200 is a DECLARED, REVIEWED difference
   * (scripts/m2/expected-differences-tenancy-people.json, needsReviewer). Evidence of which
   * principals 500: docs/docs/findings/M2-tenancy-people-1201/mongo-500-evidence/probe-application-filters.txt.
   */
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/users", companyUsersRoutes);
  manager.use("/unit-assignments", unitAssignmentListRoutes);
  manager.use("/tenants/:tenantId/leases", leaseUnderTenantRoutes);
  // #203: /tenants/:tenantId/documents and /tenants are served by NestJS; see `ported`.
  app.use("/api/v1/manager", manager);
}
