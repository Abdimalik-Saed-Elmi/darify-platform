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
 *
 *   m2-financial-admin - M2 worker `m2-financial-admin`: THE MONEY LANE. The 28 read routes of
 *                      admin/financial, at the two paths src/routes/admin/index.ts:224-225 mounts
 *                      them, IN THAT ORDER (`/financial/owner-payments` before `/financial`,
 *                      because express matches in registration order and the specific mount has to
 *                      come first).
 *
 * WHAT IS HARNESS IN THE m2-financial-admin LANE, and it is LESS than in either lane above:
 *
 *   1. `authenticate` is replaced, exactly as in M1c and m2-core-manager.
 *   2. NOTHING ELSE. `financialRoutes` is mounted WHOLE - the application's own router object, not
 *      a subset composed here - because every one of its 27 GET registrations is one of this
 *      group's own routes, so mounting it whole adds no foreign read route for the coverage claim
 *      to be unmeetable against. `ownerPaymentsRouter` carries exactly one GET
 *      (UnitAssignment.Routes.ts:12) and is the 28th. `requireWritableCompany` and
 *      `authorize(UserRole.ADMIN)` are the application's own middleware in the application's own
 *      order (admin/index.ts:100-104); both are pass-throughs on a GET, so on a GET-only lane they
 *      are the real ones doing the real nothing.
 *
 *      THE WRITES ARE REGISTERED AND NEVER REQUESTED, and that is said here rather than left to be
 *      noticed. `financialRoutes` holds 35 writes beside its 27 reads, and mounting the real router
 *      brings their REGISTRATIONS into the route table. The comparator issues GET only, by
 *      construction - `readRoutesOfAggregate` filters to GET and every request plan is a GET - so
 *      no write is ever put to either side. The alternative was composing a reads-only router here,
 *      which for this group would have meant re-registering 27 handlers by hand and thereby serving
 *      something the application does not serve: for THIS group, mounting the real router is the
 *      more faithful of the two, and for a money group faithfulness is the whole point.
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

// ---- m2-financial-admin ----------------------------------------------------------------------
import { authorize } from "@/middlewares/auth";
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import { ownerPaymentsRouter } from "@/routes/admin/owner/UnitAssignment.Routes";

export const LANES = ["m1c", "m2-core-manager", "m2-financial-admin"] as const;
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

  if (lane === "m2-financial-admin") {
    // THE MONEY LANE: the application's own two mounts, in admin/index.ts's own order, under
    // admin/index.ts's own two middlewares (:100-104; `authenticate` is the harness's).
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/financial/owner-payments", ownerPaymentsRouter); // admin/index.ts:224
    admin.use("/financial", financialRoutes); // admin/index.ts:225
    app.use("/api/v1/admin", admin);
    return;
  }

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
