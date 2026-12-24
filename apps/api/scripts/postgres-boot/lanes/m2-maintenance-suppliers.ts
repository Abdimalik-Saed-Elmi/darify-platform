/*
 * THE HARNESS LANE `m2-maintenance-suppliers` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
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
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { listTenantMaintenanceRequests } from "@/controller/tenant/TenantPortalController";
import { getPropertyOwnerMaintenanceById, listPropertyOwnerMaintenanceRequests } from "@/controller/property-owner/PropertyOwnerController";

/*
 * #163: THE SIX MAINTENANCE-REQUEST READS OF THE ADMIN AND MANAGER MOUNTS THIS LANE COMPARES, NOW SERVED BY NESTJS
 * (src/business/pm/maintenance, through src/routes/nest/ported-routes.ts). Their Express router
 * (MaintenanceCompany.Routes.ts) is deleted; serve-aggregate.ts serves them behind this harness's header
 * authentication and the mounts' own guards (the pm write gate on the admin mount, a pass-through for a GET) and adds
 * these claims to the route table (ported-claims.ts). So the lane's table, and its comparator's request plan, are
 * what they were. The tenant and property-owner reads are not the module's and stay mounted below.
 */
export const ported = [
  "GET /api/v1/admin/maintenance-requests",
  "GET /api/v1/admin/maintenance-requests/:maintenanceId",
  "GET /api/v1/admin/maintenance-requests/:maintenanceId/costs",
  "GET /api/v1/manager/maintenance-requests",
  "GET /api/v1/manager/maintenance-requests/:maintenanceId",
  "GET /api/v1/manager/maintenance-requests/:maintenanceId/costs",
  // #189: the Suppliers read of each mount (Supplier.Routes.ts is deleted).
  "GET /api/v1/admin/suppliers",
  "GET /api/v1/manager/suppliers",
  // ADR-060: the Reservations reads (Reservation.Routes.ts is deleted).
  "GET /api/v1/admin/reservations",
  "GET /api/v1/admin/reservations/:reservationId",
  // ADR-060: the Supplier accounts reads (SupplierAccount.Routes.ts is deleted).
  "GET /api/v1/admin/supplier-accounts",
  "GET /api/v1/admin/supplier-accounts/:supplierId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-maintenance-suppliers` (ticket 51): the 16 read routes of maintenance-requests
   * (admin, manager, tenant, property-owner), supplier-accounts, suppliers (admin, manager),
   * reservations and the PM building attachments.
   *
   * admin: src/routes/admin/index.ts:100-104 - (authenticate: harness), requireWritableCompany,
   * authorize(ADMIN) - then the five mounts in that file's own order (:174 reservations, :178
   * maintenance-requests, :193 pm/buildings/:buildingId, :220 suppliers, :237 supplier-accounts), each
   * behind its own requirePmForWrites exactly where index.ts puts one (a pass-through for a GET). The
   * routers are imported whole, so their WRITE registrations are mounted too; the comparator issues
   * GETs only.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // ADR-060: /reservations is served by NestJS; see `ported`.
  // #163: /maintenance-requests is served by NestJS; see `ported`.
  // ADR-060: /pm/buildings/:buildingId is served by NestJS, every route of it (its four writes were its last here).
  // #189: /suppliers is served by NestJS; see `ported`.
  // ADR-060: /supplier-accounts is served by NestJS; see `ported`.
  app.use("/api/v1/admin", admin);

  // manager: Manager.Routes.ts:59-62 then :90 and :105 - the same two routers, under the manager scope.
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // #163: /maintenance-requests is served by NestJS; see `ported`.
  // #189: /suppliers is served by NestJS; see `ported`.
  app.use("/api/v1/manager", manager);

  // tenant: TenantPortal.Routes.ts:27-29 then :36 - the application's own handler at its own path.
  const tenant = Router();
  tenant.use(requireWritableCompany);
  tenant.use(checkRole([UserRole.TENANT]));
  tenant.get("/maintenance-requests", listTenantMaintenanceRequests);
  app.use("/api/v1/tenant", tenant);

  // property-owner: PropertyOwner.Routes.ts:24-26 then :32-33, in that file's order.
  const propertyOwner = Router();
  propertyOwner.use(requireWritableCompany);
  propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
  propertyOwner.get("/maintenance-requests", listPropertyOwnerMaintenanceRequests);
  propertyOwner.get("/maintenance-requests/:maintenanceId", getPropertyOwnerMaintenanceById);
  app.use("/api/v1/property-owner", propertyOwner);
  return;
}
