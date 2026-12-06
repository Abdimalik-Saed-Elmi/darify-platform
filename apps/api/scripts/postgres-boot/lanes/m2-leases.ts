/*
 * THE HARNESS LANE `m2-leases` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import leaseRoutes from "@/routes/admin/lease/Lease.Routes";
import { leaseTenantsUnderLeaseRouter } from "@/routes/admin/lease/LeaseTenant.Routes";
import { rentScheduleUnderLeaseRouter } from "@/routes/admin/rent/RentSchedule.Routes";
import leaseDocumentsRoutes from "@/routes/admin/lease/LeaseDocuments.Routes";
import { getTenantLease, listTenantLeasePayments, listTenantLeases, listTenantLeaseSchedules } from "@/controller/tenant/TenantPortalController";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-leases`: the 14 read routes of admin/leases, manager/leases and tenant/leases.
   *
   * admin: src/routes/admin/index.ts:100-104 then :167-172 - (authenticate: harness), then
   * requireWritableCompany, authorize(ADMIN), and the four lease mounts in that file's own order,
   * each behind its own requirePmForWrites (a pass-through for a GET, pm-write-gate.ts:116, mounted
   * so the chain is the application's). Only the four routers whose paths are in this lane are
   * mounted - /lease-tenants and /rent-schedules (the by-id routers) are not, because their GETs are
   * not this lane's. The routers are imported whole, so their WRITE registrations are mounted too;
   * the comparator issues GETs only and enumerates GETs.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/leases/:leaseId/lease-tenants", requirePmForWrites("/leases/:leaseId/lease-tenants"), leaseTenantsUnderLeaseRouter);
  admin.use("/leases/:leaseId/schedules", requirePmForWrites("/leases/:leaseId/schedules"), rentScheduleUnderLeaseRouter);
  admin.use("/leases/:leaseId/documents", requirePmForWrites("/leases/:leaseId/documents"), leaseDocumentsRoutes);
  admin.use("/leases", requirePmForWrites("/leases"), leaseRoutes);
  app.use("/api/v1/admin", admin);

  // manager: Manager.Routes.ts:57-60 then :81-85 - the same four routers, under the manager scope.
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/leases/:leaseId/lease-tenants", leaseTenantsUnderLeaseRouter);
  manager.use("/leases/:leaseId/schedules", rentScheduleUnderLeaseRouter);
  manager.use("/leases/:leaseId/documents", leaseDocumentsRoutes);
  manager.use("/leases", leaseRoutes);
  app.use("/api/v1/manager", manager);

  /*
   * tenant: TenantPortal.Routes.ts:27-35 - requireWritableCompany, checkRole([TENANT]), and the
   * four lease reads registered on the portal's top-level router alongside ~15 other routes. BUILT
   * HERE as m2-core-manager built the property-owner portal: the APPLICATION'S OWN HANDLER
   * FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, in its own registration order. What is
   * harness is the subset.
   */
  const tenant = Router();
  tenant.use(requireWritableCompany);
  tenant.use(checkRole([UserRole.TENANT]));
  tenant.get("/leases", listTenantLeases);
  tenant.get("/leases/:leaseId", getTenantLease);
  tenant.get("/leases/:leaseId/schedules", listTenantLeaseSchedules);
  tenant.get("/leases/:leaseId/payments", listTenantLeasePayments);
  app.use("/api/v1/tenant", tenant);
  return;
}
