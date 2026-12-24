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
import { getTenantLease, listTenantLeasePayments, listTenantLeases, listTenantLeaseSchedules } from "@/controller/tenant/TenantPortalController";

/** ADR-060: the ten lease reads of the admin and the manager mount, served by NestJS (src/routes/nest/binders/leases.ts). */
export const ported = [
  "GET /api/v1/admin/leases",
  "GET /api/v1/admin/leases/:leaseId",
  "GET /api/v1/admin/leases/:leaseId/lease-tenants",
  "GET /api/v1/admin/leases/:leaseId/schedules",
  "GET /api/v1/admin/leases/:leaseId/documents",
  "GET /api/v1/manager/leases",
  "GET /api/v1/manager/leases/:leaseId",
  "GET /api/v1/manager/leases/:leaseId/lease-tenants",
  "GET /api/v1/manager/leases/:leaseId/schedules",
  "GET /api/v1/manager/leases/:leaseId/documents",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-leases`: the 14 read routes of admin/leases, manager/leases and tenant/leases.
   * The admin and the manager ones are served by NestJS; see `ported`.
   */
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
