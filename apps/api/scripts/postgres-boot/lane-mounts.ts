/*
 * THE HARNESS'S MOUNTS, ONE LANE AT A TIME.
 *
 * serve-aggregate.ts serves the APPLICATION'S OWN routers at the APPLICATION'S OWN paths - that is
 * the whole value of the harness, and the reason a PASS from the comparator above it is a statement
 * about the application rather than about a reimplementation. What changes between workers is WHICH
 * routers, so the mounting is a lane here instead of an edit to the server.
 *
 *   m1c              - M1a/M1c's two admin routers, UNCHANGED. Adding lanes must not move M1c, and
 *                      this function is byte-for-byte the two `app.use` lines it has always had.
 *   m2-core-manager  - M2 worker `m2-core-manager`: the 27 read routes of manager/buildings,
 *                      manager/units, manager/owners, manager/units-of-measure,
 *                      property-owner/units, utility/units, utility/my-companies and
 *                      utility/occupied-units, at the paths src/index.ts, Manager.Routes.ts,
 *                      PropertyOwner.Routes.ts and utility/index.ts mount them.
 *   m2-leases        - M2 lane `m2-leases`: the 14 read routes of admin/leases, manager/leases and
 *                      tenant/leases - four application routers under two scopes, and the tenant
 *                      portal's four lease handlers under its own role check.
 *
 * WHAT IS HARNESS IN THE m2-core-manager LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, exactly as in M1c: the real middleware verifies a JWT and
 *      hydrates req.user from the database. serve-aggregate.ts sets req.user from headers instead.
 *      NOTHING ELSE about the request changes - and in particular `checkRole` and
 *      `requireManagerScope` are the APPLICATION'S OWN middleware, mounted here in the application's
 *      own order, because a manager's building scope is precisely what this lane exists to compare.
 *      `requireWritableCompany` is mounted too; it is a pass-through for every non-mutating method
 *      (middlewares/company-access.ts:12-15), so on a GET-only lane it is the real one doing the
 *      real nothing.
 *   2. Two routers are BUILT HERE rather than imported: PropertyOwner.Routes.ts and
 *      utility/index.ts register their handlers directly on their top-level router, alongside ~40
 *      other routes and every write route in those portals. Importing them whole would put several
 *      hundred GET registrations into the route table, and the comparator fails a run where any read
 *      route has no request plan - so the coverage claim would be unmeetable and the WRITE routes the
 *      owner excluded from M2 by name would be mounted. These two routers therefore register THE
 *      APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, with the
 *      application's own `checkRole`. No handler, validation or service is re-implemented; what is
 *      harness is the subset, and the subset is these eight groups.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";

// ---- m1c -------------------------------------------------------------------------------------
import { buildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";

// ---- m2-core-manager -------------------------------------------------------------------------
import {
  managerBuildingCoreRoutes,
  buildingMaintenanceRoutes,
} from "@/routes/admin/building/Building.Routes";
import unitCompanyRoutes from "@/routes/admin/unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import {
  assignmentRouter as unitAssignmentRoutes,
  feeSettingsRouter as unitFeeSettingsRoutes,
} from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import unitsOfMeasureRoutes from "@/routes/admin/inventory/UnitsOfMeasure.Routes";
import {
  getPropertyOwnerUnitById,
  listPropertyOwnerUnits,
} from "@/controller/property-owner/PropertyOwnerController";
import {
  getUnitBillingContext,
  getUnitPendingBills,
  listMyUtilityCompanies,
  listOccupiedUnitsForBilling,
} from "@/controller/utility/UtilityPortalController";
import { getUnitStatementReminderContextHandler } from "@/controller/utility/UnitStatementReminderController";

// ---- m2-leases -------------------------------------------------------------------------------
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import leaseRoutes from "@/routes/admin/lease/Lease.Routes";
import { leaseTenantsUnderLeaseRouter } from "@/routes/admin/lease/LeaseTenant.Routes";
import { rentScheduleUnderLeaseRouter } from "@/routes/admin/rent/RentSchedule.Routes";
import leaseDocumentsRoutes from "@/routes/admin/lease/LeaseDocuments.Routes";
import {
  getTenantLease,
  listTenantLeasePayments,
  listTenantLeases,
  listTenantLeaseSchedules,
} from "@/controller/tenant/TenantPortalController";

export const LANES = ["m1c", "m2-core-manager", "m2-leases"] as const;
export type Lane = (typeof LANES)[number];

export function mountLane(app: Express, lane: string): void {
  if (lane === "m1c") {
    // ---- M1a / M1c, unchanged -----------------------------------------------------------------
    app.use("/api/v1/admin/buildings", buildingCoreRoutes);
    app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
    return;
  }

  if (lane === "m2-core-manager") {
    // ---- the manager portal, in Manager.Routes.ts's own middleware order and mount order -----
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    // Manager.Routes.ts:71-74 - the specific /units/:unitId/* mounts come BEFORE /units.
    manager.use("/units/:unitId/leases", leaseUnderUnitRoutes);
    manager.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
    manager.use("/units/:unitId/assignment", unitAssignmentRoutes);
    manager.use("/units/:unitId/fee-settings", unitFeeSettingsRoutes);
    manager.use("/owners", ownerRoutes);
    manager.use("/units", unitCompanyRoutes);
    manager.use("/buildings", managerBuildingCoreRoutes);
    manager.use("/buildings/:buildingId/units", buildingUnitsRoutes);
    manager.use("/buildings/:buildingId/maintenance-requests", buildingMaintenanceRoutes);
    manager.use("/units-of-measure", unitsOfMeasureRoutes);
    app.use("/api/v1/manager", manager);

    // ---- the property-owner portal: the two unit reads, at PropertyOwner.Routes.ts's paths ----
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/units", listPropertyOwnerUnits);
    propertyOwner.get("/units/:unitId", getPropertyOwnerUnitById);
    app.use("/api/v1/property-owner", propertyOwner);

    // ---- the utility portal: the five reads of these groups, at utility/index.ts's paths ------
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/my-companies", listMyUtilityCompanies);
    utility.get("/occupied-units", listOccupiedUnitsForBilling);
    utility.get("/units/:unitId/pending-bills", getUnitPendingBills);
    utility.get("/units/:unitId/statement-reminder-context", getUnitStatementReminderContextHandler);
    utility.get("/units/:unitId/billing-context", getUnitBillingContext);
    app.use("/api/v1/utility", utility);
    return;
  }

  if (lane === "m2-leases") {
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

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
